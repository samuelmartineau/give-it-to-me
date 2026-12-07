const API_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    dishes: { type: 'ARRAY', items: { type: 'STRING' } },
    cheeses: { type: 'ARRAY', items: { type: 'STRING' } },
    avoid: { type: 'ARRAY', items: { type: 'STRING' } },
    servingTemperature: { type: 'STRING' },
    drinkFrom: { type: 'INTEGER' },
    drinkUntil: { type: 'INTEGER' },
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

/**
 * Gemini through the AI Studio endpoint (API key) by default. Vertex AI passes
 * its own url and authentication headers, the request body is the same.
 */
export function geminiProvider({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
  name = 'gemini',
  url = `${API_URL}/${model}:generateContent`,
  getAuthHeaders = async () => ({ 'x-goog-api-key': apiKey }),
}) {
  return {
    name,
    model,
    async generatePairing(wine) {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(await getAuthHeaders()),
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: buildPrompt(wine) }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      });

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Gemini API ${response.status}: ${body.slice(0, 500)}`);
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((part) => part.text || '')
        .join('');
      if (!text) {
        throw new Error(
          `Gemini API returned no content: ${JSON.stringify(data).slice(0, 500)}`,
        );
      }
      return JSON.parse(text);
    },
  };
}
