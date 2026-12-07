import fs from 'fs/promises';
import { JWT } from 'google-auth-library';
import { DEFAULT_GEMINI_MODEL, geminiProvider } from './gemini.js';

export const DEFAULT_VERTEX_LOCATION = 'global';

export function vertexUrl({ project, location, model }) {
  const host =
    location === 'global'
      ? 'aiplatform.googleapis.com'
      : `${location}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${project}/locations/${location}/publishers/google/models/${model}:generateContent`;
}

// Loads a service account JSON key file. Only service accounts are accepted.
export async function loadServiceAccount(keyFile) {
  const keys = JSON.parse(await fs.readFile(keyFile, 'utf8'));
  if (keys.type !== 'service_account') {
    throw new Error(`${keyFile} is not a service account key file`);
  }
  return {
    projectId: keys.project_id,
    client: new JWT({
      email: keys.client_email,
      key: keys.private_key,
      scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    }),
  };
}

/**
 * Gemini through Vertex AI (Google Cloud), authenticated with a service
 * account JSON key file instead of an API key. The project defaults to the
 * one of the service account.
 */
export function vertexProvider({
  keyFile,
  project,
  location = DEFAULT_VERTEX_LOCATION,
  model = DEFAULT_GEMINI_MODEL,
  fetchImpl = fetch,
  loadAccount = loadServiceAccount,
}) {
  let account = null;
  const getAccount = async () => {
    account ??= await loadAccount(keyFile);
    return account;
  };

  const provider = geminiProvider({ name: 'vertex', model, fetchImpl });
  return {
    ...provider,
    async generatePairing(wine) {
      const { client, projectId } = await getAccount();
      return geminiProvider({
        name: 'vertex',
        model,
        fetchImpl,
        url: vertexUrl({ project: project || projectId, location, model }),
        // The JWT client caches the access token and refreshes it when needed.
        getAuthHeaders: async () => {
          const { token } = await client.getAccessToken();
          return { Authorization: `Bearer ${token}` };
        },
      }).generatePairing(wine);
    },
  };
}
