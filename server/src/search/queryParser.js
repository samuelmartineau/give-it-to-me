// Reads the obvious filters out of a free text search: "rouge pour un gigot
// 2015" means red wines of 2015, and "pour un gigot" is left for the text and
// semantic searches. Plain rules, no AI.
import { normalize } from './textMatch.js';

const PHRASES = [
  {
    words: ['blanc', 'de', 'blancs'],
    label: 'blanc de blancs',
    wineCategory: 'BLANC_DE_BLANCS',
  },
  {
    words: ['blanc', 'de', 'noirs'],
    label: 'blanc de noirs',
    wineCategory: 'BLANC_DE_NOIRS',
  },
  { words: ['rouge'], label: 'rouge', wineType: 'RED' },
  { words: ['rouges'], label: 'rouge', wineType: 'RED' },
  { words: ['blanc'], label: 'blanc', wineType: 'WHITE' },
  { words: ['blancs'], label: 'blanc', wineType: 'WHITE' },
  { words: ['champagne'], label: 'champagne', wineType: 'CHAMPAGNE' },
  { words: ['champagnes'], label: 'champagne', wineType: 'CHAMPAGNE' },
  { words: ['effervescent'], label: 'effervescent', wineCategory: 'SPARKLING' },
  {
    words: ['effervescents'],
    label: 'effervescent',
    wineCategory: 'SPARKLING',
  },
  { words: ['liquoreux'], label: 'liquoreux', wineCategory: 'LIQUOROUS' },
  { words: ['moelleux'], label: 'moelleux', wineCategory: 'SOFT' },
  { words: ['sec'], label: 'sec', wineCategory: 'DRY' },
  { words: ['secs'], label: 'sec', wineCategory: 'DRY' },
  { words: ['brut'], label: 'brut', wineCategory: 'BRUT' },
  { words: ['rose'], label: 'rosé', wineCategory: 'PINK' },
  { words: ['roses'], label: 'rosé', wineCategory: 'PINK' },
  { words: ['favori'], label: 'favoris', favorites: true },
  { words: ['favoris'], label: 'favoris', favorites: true },
];

const BEFORE = ['avant'];
const AFTER = ['apres'];
const SINCE = ['depuis', 'des'];

const STOP_WORDS = new Set(
  (
    'a au aux avec ce ces d de des du en et l la le les ma mes mon ' +
    'ou par pour qu que qui quoi sa ses son sur un une'
  ).split(' '),
);

const isYear = (value) => /^(19|20)\d\d$/.test(value);

/**
 * Returns:
 * - words: the query split on spaces, as typed;
 * - detected: filters read from the query, each with the positions of the
 *   words it was read from (the client removes them when a chip is closed);
 * - textTokens: normalised words left for the text search, without French
 *   stop words;
 * - freeText: what is left for the semantic search, as typed.
 */
export const parseQuery = (query) => {
  const words = String(query ?? '')
    .split(/\s+/)
    .filter(Boolean);
  const normalized = words.map((word) => normalize(word));
  const used = new Set();
  let detected = [];

  for (let i = 0; i < words.length; i++) {
    if (used.has(i)) continue;
    const phrase = PHRASES.find((candidate) =>
      candidate.words.every((word, offset) => normalized[i + offset] === word),
    );
    if (phrase) {
      const wordIndexes = phrase.words.map((_, offset) => i + offset);
      wordIndexes.forEach((index) => used.add(index));
      // eslint-disable-next-line no-unused-vars
      const { words: _words, ...filter } = phrase;
      detected.push({ key: `${phrase.label}-${i}`, wordIndexes, ...filter });
      continue;
    }

    const word = normalized[i];
    const next = normalized[i + 1];
    if (
      [...BEFORE, ...AFTER, ...SINCE].includes(word) &&
      next &&
      isYear(next)
    ) {
      const year = Number(next);
      const wordIndexes = [i, i + 1];
      wordIndexes.forEach((index) => used.add(index));
      if (BEFORE.includes(word)) {
        detected.push({
          key: `max-${i}`,
          label: `avant ${year}`,
          wordIndexes,
          maxYear: year - 1,
        });
      } else if (AFTER.includes(word)) {
        detected.push({
          key: `min-${i}`,
          label: `après ${year}`,
          wordIndexes,
          minYear: year + 1,
        });
      } else {
        detected.push({
          key: `min-${i}`,
          label: `depuis ${year}`,
          wordIndexes,
          minYear: year,
        });
      }
      i++;
      continue;
    }
    if (isYear(word)) {
      const year = Number(word);
      used.add(i);
      detected.push({
        key: `year-${i}`,
        label: String(year),
        wordIndexes: [i],
        minYear: year,
        maxYear: year,
      });
    }
  }

  // Two years typed ("2010 2015") mean a range, not two exact years.
  const exactYears = detected.filter(
    (filter) =>
      filter.minYear !== undefined && filter.minYear === filter.maxYear,
  );
  if (exactYears.length > 1) {
    const years = exactYears.map((filter) => filter.minYear);
    const minYear = Math.min(...years);
    const maxYear = Math.max(...years);
    detected = [
      ...detected.filter((filter) => !exactYears.includes(filter)),
      {
        key: 'year-range',
        label: `${minYear} – ${maxYear}`,
        wordIndexes: exactYears.flatMap((filter) => filter.wordIndexes),
        minYear,
        maxYear,
      },
    ];
  }

  const freeWords = words.filter((_, index) => !used.has(index));
  const textTokens = freeWords
    .flatMap((word) => normalize(word).split(' '))
    .filter((token) => token && !STOP_WORDS.has(token));

  return {
    words,
    detected,
    textTokens,
    freeText: textTokens.length ? freeWords.join(' ') : '',
  };
};
