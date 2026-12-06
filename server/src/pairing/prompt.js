// Prompt and output shape shared by every pairing provider.

export const PAIRING_JSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    dishes: { type: 'array', items: { type: 'string' } },
    cheeses: { type: 'array', items: { type: 'string' } },
    avoid: { type: 'array', items: { type: 'string' } },
    servingTemperature: { type: 'string' },
    drinkFrom: { type: 'integer' },
    drinkUntil: { type: 'integer' },
  },
  required: [
    'summary',
    'dishes',
    'cheeses',
    'avoid',
    'servingTemperature',
    'drinkFrom',
    'drinkUntil',
  ],
  additionalProperties: false,
};

export function buildPrompt(wine) {
  const lines = [
    `Nom : ${wine.name}`,
    wine.appellation && `Appellation : ${wine.appellation}`,
    `Couleur : ${wine.type}`,
    wine.category && `Catégorie : ${wine.category}`,
    `Millésime : ${wine.year}`,
  ].filter(Boolean);

  return `Tu es sommelier. Pour le vin ci-dessous, propose des accords mets-vin en français.
${lines.join('\n')}

Réponds avec :
- summary : une phrase sur le style du vin et ce qu'il accompagne le mieux ;
- dishes : 3 à 5 plats précis (cuisine française de préférence) ;
- cheeses : 2 ou 3 fromages ;
- avoid : 1 à 3 aliments ou plats à éviter ;
- servingTemperature : la température de service, par exemple « 16-18 °C » ;
- drinkFrom et drinkUntil : la fenêtre de dégustation idéale, en années.`;
}
