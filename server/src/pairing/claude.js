import Anthropic from '@anthropic-ai/sdk';
import { buildPrompt, PAIRING_JSON_SCHEMA } from './prompt.js';

export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-5-5';

export function claudeProvider({
  apiKey,
  model = DEFAULT_CLAUDE_MODEL,
  client = new Anthropic({ apiKey }),
}) {
  return {
    name: 'claude',
    model,
    async generatePairing(wine) {
      // Errors (rate limit, no credit left…) are thrown so the job is retried.
      const response = await client.messages.create({
        model,
        max_tokens: 4000,
        output_config: {
          effort: 'low',
          format: { type: 'json_schema', schema: PAIRING_JSON_SCHEMA },
        },
        messages: [{ role: 'user', content: buildPrompt(wine) }],
      });

      if (response.stop_reason !== 'end_turn') {
        throw new Error(`Claude stopped early: ${response.stop_reason}`);
      }
      const text = response.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('');
      return JSON.parse(text);
    },
  };
}
