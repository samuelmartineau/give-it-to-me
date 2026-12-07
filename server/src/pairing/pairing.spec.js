import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import app from '../app.js';
import config from '../../../config/index.js';
import { getFreshDB } from '../../tests/utils.js';
import { wineServices } from '../wine/services.js';
import { wineFamilyServices } from '../wineFamily/services.js';
import { queueServices } from '../queue/queue.js';
import { geminiProvider } from './gemini.js';
import { loadServiceAccount, vertexProvider, vertexUrl } from './vertex.js';
import { createProvider } from './setup.js';
import {
  PAIRING_JOB,
  normalizePairing,
  pairingJobHandler,
  pairingServices,
} from './services.js';

const PAIRING = {
  summary: 'Un rouge charpenté pour les viandes.',
  dishes: ['Entrecôte bordelaise', 'Gigot d’agneau'],
  cheeses: ['Comté'],
  avoid: ['Poisson cru'],
  servingTemperature: '16-18 °C',
  drinkFrom: 2018,
  drinkUntil: 2030,
};

async function createWine(db) {
  const { createWineFamily } = wineFamilyServices(db);
  const wineFamily = await createWineFamily('Saint-Julien');
  return wineServices(db).addWine({
    name: 'Château test',
    year: 2015,
    wineFamily: wineFamily.id,
    blur: 'fake blur',
    thumbnailFileName: 'fake/path',
    pictureFileName: 'fake/path',
    wineType: 'RED',
    wineCategory: 'REGULAR',
    bottleType: 1,
    isInBoxes: false,
    count: 2,
    bottles: [],
  });
}

describe('Wine pairing', () => {
  let db;

  beforeEach(async () => {
    db = await getFreshDB();
  });

  it('stores the pairing and exposes it on the wine', async () => {
    const wine = await createWine(db);
    const provider = {
      name: 'fake',
      model: 'fake-1',
      generatePairing: jest.fn(async () => PAIRING),
    };
    const onSaved = jest.fn();

    await pairingJobHandler(db, provider, onSaved)({ wineId: wine.id });

    expect(provider.generatePairing).toHaveBeenCalledWith({
      name: 'Château test',
      appellation: 'Saint-Julien',
      year: 2015,
      type: 'rouge',
      category: undefined,
    });
    expect(onSaved).toHaveBeenCalledWith(wine.id);

    const gitmApp = express();
    app(gitmApp, db, jest.fn(), { FILE_DIRECTORY: './' });
    const { body } = await request(gitmApp).get(`/api/wine/${wine.id}`);
    expect(body.pairing).toEqual(PAIRING);
    expect(await pairingServices(db).getWineIdsWithoutPairing()).toEqual([]);
  });

  it('lists wines without pairing for the backfill', async () => {
    const wine = await createWine(db);
    expect(await pairingServices(db).getWineIdsWithoutPairing()).toEqual([
      wine.id,
    ]);
  });

  it('normalizes unexpected provider output', () => {
    expect(
      normalizePairing({ dishes: ['A', 3, ''], drinkFrom: '2020' }),
    ).toEqual({
      summary: '',
      dishes: ['A'],
      cheeses: [],
      avoid: [],
      servingTemperature: '',
      drinkFrom: 2020,
      drinkUntil: null,
    });
  });

  it('queues a pairing job when a wine is added through the API', async () => {
    const fileDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'gitm-'));
    await fs.mkdir(path.join(fileDirectory, config.UPLOADS_TMP_FOLDER));
    await fs.mkdir(path.join(fileDirectory, config.UPLOADS_PERM_FOLDER));
    for (const file of ['thumb.jpg', 'picture.jpg']) {
      await fs.writeFile(
        path.join(fileDirectory, config.UPLOADS_TMP_FOLDER, file),
        '',
      );
    }
    const { createWineFamily } = wineFamilyServices(db);
    const wineFamily = await createWineFamily('Chablis');
    const onWineAdded = jest.fn(async (wineId) =>
      queueServices(db).enqueue(PAIRING_JOB, { wineId }),
    );
    const gitmApp = express();
    app(
      gitmApp,
      db,
      jest.fn(),
      { FILE_DIRECTORY: fileDirectory },
      { onWineAdded },
    );

    const { status } = await request(gitmApp)
      .post('/api/wine')
      .send({
        wine: {
          name: 'Domaine test',
          year: 2020,
          wineFamily: wineFamily.id,
          blur: 'fake blur',
          thumbnailFileName: 'thumb.jpg',
          pictureFileName: 'picture.jpg',
          wineType: 'WHITE',
          wineCategory: 'REGULAR',
          bottleType: 1,
          isInBoxes: false,
          count: 1,
          bottles: [],
        },
      });

    expect(status).toEqual(200);
    expect(onWineAdded).toHaveBeenCalledTimes(1);
    // The route does not wait for the job to be queued.
    await onWineAdded.mock.results[0].value;
    const job = await queueServices(db).claimNextJob();
    expect(job.type).toEqual(PAIRING_JOB);
    expect(job.payload).toEqual({ wineId: onWineAdded.mock.calls[0][0] });
    await fs.rm(fileDirectory, { recursive: true, force: true });
  });
});

describe('Gemini provider', () => {
  it('sends a structured request and parses the JSON answer', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          { content: { parts: [{ text: JSON.stringify(PAIRING) }] } },
        ],
      }),
    }));
    const provider = geminiProvider({
      apiKey: 'key',
      model: 'test-model',
      fetchImpl,
    });

    const result = await provider.generatePairing({
      name: 'Château test',
      appellation: 'Saint-Julien',
      type: 'rouge',
      year: 2015,
    });

    expect(result).toEqual(PAIRING);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toContain('/models/test-model:generateContent');
    expect(options.headers['x-goog-api-key']).toEqual('key');
    const body = JSON.parse(options.body);
    expect(body.generationConfig.responseMimeType).toEqual('application/json');
    expect(body.contents[0].parts[0].text).toContain('Saint-Julien');
  });

  it('throws on an API error so the job is retried', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: false,
      status: 429,
      text: async () => 'quota exceeded',
    }));
    const provider = geminiProvider({ apiKey: 'key', fetchImpl });
    await expect(provider.generatePairing({ name: 'x' })).rejects.toThrow(
      'Gemini API 429',
    );
  });
});

describe('Vertex AI provider', () => {
  it('calls the project endpoint with a service account token', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          { content: { parts: [{ text: JSON.stringify(PAIRING) }] } },
        ],
      }),
    }));
    const loadAccount = jest.fn(async () => ({
      projectId: 'my-project',
      client: { getAccessToken: async () => ({ token: 'sa-token' }) },
    }));
    const provider = vertexProvider({
      keyFile: '/etc/gitm/sa.json',
      location: 'europe-west1',
      model: 'test-model',
      fetchImpl,
      loadAccount,
    });

    expect(provider.name).toEqual('vertex');
    expect(await provider.generatePairing({ name: 'x' })).toEqual(PAIRING);
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toEqual(
      'https://europe-west1-aiplatform.googleapis.com/v1/projects/my-project/locations/europe-west1/publishers/google/models/test-model:generateContent',
    );
    expect(options.headers.Authorization).toEqual('Bearer sa-token');
    expect(options.headers['x-goog-api-key']).toBeUndefined();
    expect(loadAccount).toHaveBeenCalledWith('/etc/gitm/sa.json');

    await provider.generatePairing({ name: 'y' });
    expect(loadAccount).toHaveBeenCalledTimes(1);
  });

  it('rejects a key file that is not a service account', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitm-'));
    const keyFile = path.join(dir, 'key.json');
    await fs.writeFile(keyFile, JSON.stringify({ type: 'authorized_user' }));
    await expect(loadServiceAccount(keyFile)).rejects.toThrow(
      'not a service account',
    );
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('uses the global host by default', () => {
    expect(vertexUrl({ project: 'p', location: 'global', model: 'm' })).toEqual(
      'https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/google/models/m:generateContent',
    );
  });
});

describe('Provider selection', () => {
  it('prefers Vertex, falls back to the Gemini key, and is empty without config', () => {
    expect(
      createProvider({
        GITM_VERTEX_CREDENTIALS: '/tmp/sa.json',
        GITM_VERTEX_PROJECT: 'p',
        GITM_GEMINI_API_KEY: 'g',
      }).name,
    ).toEqual('vertex');
    expect(createProvider({ GITM_GEMINI_API_KEY: 'g' }).name).toEqual('gemini');
    expect(createProvider({})).toBeNull();
  });
});
