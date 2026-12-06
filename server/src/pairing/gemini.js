import { buildPrompt } from './prompt.js';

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

export function geminiProvider({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
}) {
  return {
    name: 'gemini',
    model,
    async generatePairing(wine) {
      const response = await fetchImpl(`${API_URL}/${model}:generateContent`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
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
