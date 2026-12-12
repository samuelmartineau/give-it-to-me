import { normalize } from './textMatch.js';

// Words that stand for a whole family of foods, and what the family holds.
// The pairings name precise dishes ("Pavé de sandre au beurre blanc"), so a
// search for "poisson" has to know that a sandre is a fish. The semantic
// search cannot be relied on for that: it is off without Vertex credentials,
// and the « À éviter » lists say "poisson" far more often than the dishes.
const FAMILIES = [
  {
    // "poisson", "poissons"
    triggers: [['poiss']],
    members: [
      'poisson',
      'saumon',
      'truite',
      'sandre',
      'bar',
      'loup',
      'sole',
      'thon',
      'cabillaud',
      'morue',
      'lotte',
      'dorade',
      'daurade',
      'turbot',
      'merlu',
      'colin',
      'maquereau',
      'sardine',
      'rouget',
      'brochet',
      'perche',
      'raie',
      'haddock',
      'anchois',
      'espadon',
      'fletan',
      'barbue',
      'bouillabaisse',
      'brandade',
      'saint pierre',
    ],
  },
  {
    // "fruits de mer", "crustacés", "coquillages"
    triggers: [['fruit', 'mer'], ['crusta'], ['coquil']],
    members: [
      'fruits de mer',
      'crustace',
      'coquillage',
      'saint jacques',
      'huitre',
      'homard',
      'langouste',
      'langoustine',
      'crevette',
      'gambas',
      'moule',
      'crabe',
      'tourteau',
      'araignee',
      'bulot',
      'palourde',
      'bigorneau',
      'calamar',
      'encornet',
      'seiche',
      'poulpe',
      'oursin',
    ],
  },
];

// A member is found as whole words, plural included ("huîtres", "moules").
const containsMember = (text, member) =>
  new RegExp(`(^| )${member}(s|x)?( |$)`).test(text);

// Two words are taken as the same when they share their first 5 letters, to
// tolerate plurals and small variations.
const sameWord = (word, token) =>
  word.startsWith(token.slice(0, 5)) || token.startsWith(word.slice(0, 5));

/**
 * Returns a function that tells whether a pairing item (a dish or a cheese)
 * answers the query: it shares a word with it, or it belongs to a family the
 * query names ("poisson" for a "Pavé de sandre").
 */
export const pairingItemMatcher = (textTokens) => {
  const tokens = textTokens.filter((token) => token.length >= 4);
  const families = FAMILIES.filter(({ triggers }) =>
    triggers.some((trigger) =>
      trigger.every((prefix) =>
        textTokens.some((token) => token.startsWith(prefix)),
      ),
    ),
  );
  return (item) => {
    const text = normalize(item);
    const words = text.split(' ').filter((word) => word.length >= 4);
    return (
      words.some((word) => tokens.some((token) => sameWord(word, token))) ||
      families.some(({ members }) =>
        members.some((member) => containsMember(text, member)),
      )
    );
  };
};

/**
 * The first dish or cheese of a pairing that answers the query, or undefined.
 * What the wine should be avoided with never counts.
 */
export const findPairingItem = (pairing, textTokens) => {
  if (!pairing || !textTokens.length) return undefined;
  const matches = pairingItemMatcher(textTokens);
  return [...(pairing.dishes ?? []), ...(pairing.cheeses ?? [])].find(
    (item) => typeof item === 'string' && matches(item),
  );
};
