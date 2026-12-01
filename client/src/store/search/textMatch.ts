// Text matching helpers for the wine search.
// Everything is compared after normalisation: lower case, no accents,
// punctuation (hyphens, apostrophes…) turned into spaces.

export const normalize = (value: string | number | null | undefined) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const tokenize = (query: string | undefined) =>
  normalize(query).split(' ').filter(Boolean);

export type Haystack = {
  text: string;
  words: string[];
};

export const buildHaystack = (
  ...parts: (string | number | null | undefined)[]
): Haystack => {
  const text = parts.map(normalize).filter(Boolean).join(' ');
  return { text, words: text.split(' ').filter(Boolean) };
};

// Every token has to appear somewhere in the haystack.
export const strictMatch = (tokens: string[], haystack: Haystack) =>
  tokens.every((token) => haystack.text.includes(token));

// Optimal string alignment distance (Levenshtein + adjacent transpositions),
// stopped early once it exceeds `max`.
const distance = (a: string, b: string, max: number) => {
  if (Math.abs(a.length - b.length) > max) {
    return max + 1;
  }
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, current[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, prevPrev[j - 2] + 1);
      }
      current[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > max) {
      return max + 1;
    }
    prevPrev = prev;
    prev = current;
  }
  return prev[b.length];
};

const allowedTypos = (token: string) => {
  if (token.length < 4 || /^\d+$/.test(token)) {
    return 0;
  }
  return token.length < 8 ? 1 : 2;
};

const tokenFuzzyMatch = (token: string, words: string[]) => {
  const max = allowedTypos(token);
  if (max === 0) {
    return words.some((word) => word.startsWith(token));
  }
  return words.some(
    (word) =>
      distance(token, word, max) <= max ||
      // Typo in a word still being typed: compare with the word's start.
      (word.length > token.length &&
        distance(token, word.slice(0, token.length), max) <= max),
  );
};

// Tolerates a few typos per token. Used only when the strict match finds
// nothing.
export const fuzzyMatch = (tokens: string[], haystack: Haystack) =>
  tokens.every((token) => tokenFuzzyMatch(token, haystack.words));
