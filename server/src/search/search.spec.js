import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import app from '../app.js';
import config from '../../../config/index.js';
import { getFreshDB } from '../../tests/utils.js';
import { wineServices } from '../wine/services.js';
import { wineFamilyServices } from '../wineFamily/services.js';
import { queueServices } from '../queue/queue.js';
import { pairingServices } from '../pairing/services.js';
import {
  createEmbeddingProvider,
  vertexEmbeddingProvider,
  vertexEmbeddingUrl,
} from './providers.js';
import {
  EMBEDDING_JOB,
  buildEmbeddingText,
  createSearcher,
  createVectorIndex,
  embeddingJobHandler,
  searchServices,
} from './services.js';
import { setupSearch } from './setup.js';

// A fake model: one dimension per keyword, so similarity is predictable.
const KEYWORDS = ['agneau', 'poisson', 'fromage', 'bulles'];
const fakeProvider = () => ({
  name: 'fake',
  model: 'fake-model',
  minScore: 0.5,
  delayMs: 0,
  embed: jest.fn(async (text) => {
    const lower = text.toLowerCase();
    const values = KEYWORDS.map((word) => (lower.includes(word) ? 1 : 0));
    values.push(0.01);
    const norm = Math.sqrt(values.reduce((acc, v) => acc + v * v, 0));
    return Float32Array.from(values.map((v) => v / norm));
  }),
});

async function createWine(db, name, familyName = 'Pauillac') {
  const { createWineFamily } = wineFamilyServices(db);
  const wineFamily = await createWineFamily(familyName);
  return wineServices(db).addWine({
    name,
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

describe('Semantic search', () => {
  let db;

  beforeEach(async () => {
    db = await getFreshDB();
  });

  it('describes a wine with its pairing', () => {
    const text = buildEmbeddingText({
      name: 'Château test',
      appellation: 'Pauillac',
      wineType: 'RED',
      wineCategory: 'REGULAR',
      year: 2015,
      pairing: JSON.stringify({
        summary: 'Un rouge charpenté.',
        dishes: ['Gigot d’agneau', 'Entrecôte'],
        cheeses: ['Comté'],
      }),
    });
    expect(text).toEqual(
      'Château test, Pauillac, vin rouge, 2015\nUn rouge charpenté.\nAccords : Gigot d’agneau, Entrecôte\nFromages : Comté',
    );
    expect(
      buildEmbeddingText({
        name: 'Bulles',
        wineType: 'CHAMPAGNE',
        wineCategory: 'BRUT',
        year: 2018,
      }),
    ).toEqual('Bulles, vin champagne, brut, 2018');
  });

  it('embeds a wine once, then again only when its text changes', async () => {
    const wine = await createWine(db, 'Château agneau');
    const provider = fakeProvider();
    const index = createVectorIndex();
    const handler = embeddingJobHandler(db, provider, index);

    await handler({ wineId: wine.id });
    await handler({ wineId: wine.id });
    expect(provider.embed).toHaveBeenCalledTimes(1);
    expect(index.size).toEqual(1);

    await pairingServices(db).savePairing(
      wine.id,
      { summary: 'Pour le fromage', dishes: [], cheeses: ['Comté'] },
      { name: 'fake' },
    );
    expect(await searchServices(db).getWineIdsToEmbed('fake-model')).toEqual([
      wine.id,
    ]);
    await handler({ wineId: wine.id });
    // The wine, then its one cheese.
    expect(provider.embed).toHaveBeenCalledTimes(3);
    expect(await searchServices(db).getWineIdsToEmbed('fake-model')).toEqual(
      [],
    );

    const [stored] = await searchServices(db).getEmbeddings('fake-model');
    expect(stored.wineId).toEqual(wine.id);
    expect(stored.vector).toBeInstanceOf(Float32Array);
    expect(stored.vector.length).toEqual(KEYWORDS.length + 1);
    // Another model means everything has to be embedded again.
    expect(await searchServices(db).getWineIdsToEmbed('other')).toEqual([
      wine.id,
    ]);
  });

  it('leaves out a wine when the query is closer to what it should be avoided with', async () => {
    const provider = fakeProvider();
    const index = createVectorIndex();
    const embed = (text) => provider.embed(text);
    // A red for lamb, to avoid with fish.
    index.set(1, await embed('agneau poisson'), {
      goesWith: await embed('agneau'),
      avoid: await embed('poisson'),
    });
    // A white for fish.
    index.set(2, await embed('poisson'));
    // A white for grilled fish, to avoid with fish and cheese: what it goes
    // with is closer to "poisson" than what it should be avoided with.
    index.set(3, await embed('agneau poisson'), {
      goesWith: await embed('poisson'),
      avoid: await embed('poisson fromage'),
    });
    const search = createSearcher(provider, index, { window: Infinity });
    expect((await search('poisson')).map((r) => r.wineId).sort()).toEqual([
      2, 3,
    ]);
    expect((await search('agneau')).map((r) => r.wineId).sort()).toEqual([
      1, 3,
    ]);
  });

  it('ranks a wine by its best pairing item, and keeps only the clear matches', async () => {
    const provider = fakeProvider();
    const index = createVectorIndex();
    const embed = (text) => provider.embed(text);
    // The whole wine is only loosely about fish, its pairing says so clearly.
    index.set(1, await embed('agneau fromage poisson'), {
      goesWith: await embed('poisson'),
    });
    index.set(2, await embed('agneau poisson'));
    const search = createSearcher(provider, index);
    const results = await search('poisson');
    expect(results.map((r) => r.wineId)).toEqual([1]);
    expect(results[0].score).toBeCloseTo(1, 3);
    const all = await createSearcher(provider, index, { window: Infinity })(
      'poisson',
    );
    expect(all.map((r) => r.wineId)).toEqual([1, 2]);
  });

  it('embeds each pairing item, and drops them when the pairing loses them', async () => {
    const wine = await createWine(db, 'Château test');
    const provider = fakeProvider();
    const index = createVectorIndex();
    const handler = embeddingJobHandler(db, provider, index);
    await pairingServices(db).savePairing(
      wine.id,
      {
        summary: '',
        dishes: ['Gigot d’agneau'],
        cheeses: ['Comté'],
        avoid: ['Poisson cru', 'Fromage de chèvre'],
      },
      { name: 'fake' },
    );
    await handler({ wineId: wine.id });
    expect(provider.embed.mock.calls.map(([text]) => text)).toEqual([
      'Château test, Pauillac, vin rouge, 2015\nAccords : Gigot d’agneau\nFromages : Comté',
      'Se marie avec : Gigot d’agneau',
      'Se marie avec : Comté',
      'À éviter avec : Poisson cru',
      'À éviter avec : Fromage de chèvre',
    ]);
    let [stored] = await searchServices(db).getEmbeddings('fake-model');
    // The items of a kind, one after the other.
    expect(stored.goesWith.length).toEqual(stored.vector.length * 2);
    expect(stored.avoid.length).toEqual(stored.vector.length * 2);

    await pairingServices(db).savePairing(
      wine.id,
      { summary: '', dishes: ['Gigot d’agneau'], cheeses: [], avoid: [] },
      { name: 'fake' },
    );
    await handler({ wineId: wine.id });
    [stored] = await searchServices(db).getEmbeddings('fake-model');
    expect(stored.goesWith.length).toEqual(stored.vector.length);
    expect(stored.avoid).toBeNull();
  });

  it('ranks wines by meaning and drops unrelated ones', async () => {
    const provider = fakeProvider();
    const index = createVectorIndex();
    index.set(1, await provider.embed('agneau'));
    index.set(2, await provider.embed('agneau fromage'));
    index.set(3, await provider.embed('poisson'));
    const search = createSearcher(provider, index, { window: Infinity });

    const results = await search('un vin pour un gigot d’agneau');
    expect(results.map((result) => result.wineId)).toEqual([1, 2]);
    expect(results[0].score).toBeGreaterThan(results[1].score);

    // The query vector is cached.
    const calls = provider.embed.mock.calls.length;
    await search('Un vin pour un gigot d’agneau ');
    expect(provider.embed.mock.calls.length).toEqual(calls);
  });

  it('queues stale wines on startup and processes them', async () => {
    const wine = await createWine(db, 'Château poisson');
    const provider = fakeProvider();
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const { worker, search } = await setupSearch(db, {}, { provider });
      await worker.ready;
      expect(await worker.processOne()).toEqual(true);
      worker.stop();
      const results = await search('poisson');
      expect(results.map((result) => result.wineId)).toEqual([wine.id]);
    } finally {
      jest.useRealTimers();
    }
  });

  describe('search engine', () => {
    let ids;
    const PAIRINGS = {
      'Château Lynch-Bages': ['Gigot d’agneau', 'Entrecôte'],
      'Clos Blanc': ['Poulet rôti'],
      'Sancerre Les Monts': ['Huîtres', 'Pavé de sandre au beurre blanc'],
      'Côte-Rôtie Brune': ['Civet de lièvre'],
    };
    const TYPES = { 'Clos Blanc': 'RED', 'Sancerre Les Monts': 'WHITE' };
    const YEARS = { 'Côte-Rôtie Brune': 2012, 'Sancerre Les Monts': 2020 };

    beforeEach(async () => {
      ids = {};
      for (const name of Object.keys(PAIRINGS)) {
        const wine = await createWine(db, name, `AOC ${name}`);
        await db.runAsync(
          'UPDATE wines SET wineType = $type, year = $year WHERE id = $id',
          {
            $id: wine.id,
            $type: TYPES[name] || 'RED',
            $year: YEARS[name] || 2015,
          },
        );
        await pairingServices(db).savePairing(
          wine.id,
          { summary: '', dishes: PAIRINGS[name], cheeses: [] },
          { name: 'fake' },
        );
        ids[name] = wine.id;
      }
    });

    const get = (server, query) =>
      request(server)
        .get(`${config.API_BASE_URL}${config.ROUTES.SEARCH}`)
        .query(query);

    const serverWith = (search) => {
      const server = express();
      app(server, db, () => {}, { FILE_DIRECTORY: '/tmp' }, { search });
      return server;
    };

    it('lists every wine without a query, within the panel filters', async () => {
      const server = serverWith(null);
      let res = await get(server, {});
      expect(res.status).toEqual(200);
      expect(res.body).toEqual({
        wineIds: Object.values(ids),
        approximate: false,
        related: [],
        detected: [],
        semantic: 'off',
      });
      res = await get(server, { wineTypes: 'WHITE' });
      expect(res.body.wineIds).toEqual([ids['Sancerre Les Monts']]);
      res = await get(server, { minYear: '2013', maxYear: '2016' });
      expect(res.body.wineIds).toEqual([
        ids['Château Lynch-Bages'],
        ids['Clos Blanc'],
      ]);
    });

    it('reads filters from the query and still matches names literally', async () => {
      const server = serverWith(null);
      let res = await get(server, { q: 'blanc 2020' });
      expect(res.body.wineIds).toEqual([ids['Sancerre Les Monts']]);
      expect(res.body.detected).toEqual([
        { key: 'blanc-0', label: 'blanc', wordIndexes: [0] },
        { key: 'year-1', label: '2020', wordIndexes: [1] },
      ]);
      // The red Clos Blanc is found by its name.
      res = await get(server, { q: 'clos blanc' });
      expect(res.body.wineIds).toEqual([ids['Clos Blanc']]);
      res = await get(server, { q: 'avant 2014 rouge' });
      expect(res.body.wineIds).toEqual([ids['Côte-Rôtie Brune']]);
      res = await get(server, { q: 'lynhc' });
      expect(res.body).toMatchObject({
        wineIds: [ids['Château Lynch-Bages']],
        approximate: true,
      });
    });

    it('adds the semantic results the text did not find, with a reason', async () => {
      const semantic = jest.fn(async () => [
        { wineId: ids['Sancerre Les Monts'], score: 0.9 },
        { wineId: ids['Château Lynch-Bages'], score: 0.88 },
        { wineId: ids['Clos Blanc'], score: 0.81 },
      ]);
      const res = await get(serverWith(semantic), {
        q: 'rouge pour un gigot',
      });
      expect(semantic).toHaveBeenCalledWith('rouge pour un gigot');
      expect(res.body.wineIds).toEqual([]);
      expect(res.body.semantic).toEqual('on');
      // The white Sancerre is left out by "rouge".
      expect(res.body.related).toEqual([
        {
          wineId: ids['Château Lynch-Bages'],
          score: 0.88,
          reason: 'Accord : Gigot d’agneau',
        },
        { wineId: ids['Clos Blanc'], score: 0.81, reason: null },
      ]);
    });

    it('finds the wines whose pairing names the food, without semantic search', async () => {
      const server = serverWith(null);
      let res = await get(server, { q: 'sandre' });
      expect(res.body).toMatchObject({
        wineIds: [],
        semantic: 'off',
        related: [
          {
            wineId: ids['Sancerre Les Monts'],
            score: null,
            reason: 'Accord : Pavé de sandre au beurre blanc',
          },
        ],
      });
      // "poisson" knows a sandre is a fish, "fruits de mer" that oysters
      // are seafood.
      res = await get(server, { q: 'poisson' });
      expect(res.body.related).toEqual([
        {
          wineId: ids['Sancerre Les Monts'],
          score: null,
          reason: 'Accord : Pavé de sandre au beurre blanc',
        },
      ]);
      res = await get(server, { q: 'un vin pour des fruits de mer' });
      expect(res.body.related).toEqual([
        {
          wineId: ids['Sancerre Les Monts'],
          score: null,
          reason: 'Accord : Huîtres',
        },
      ]);
      // Filters read from the query still apply.
      res = await get(server, { q: 'rouge poisson' });
      expect(res.body.related).toEqual([]);
    });

    it('never proposes a wine for what it should be avoided with', async () => {
      await pairingServices(db).savePairing(
        ids['Clos Blanc'],
        {
          summary: '',
          dishes: ['Poulet rôti'],
          cheeses: [],
          avoid: ['Poissons'],
        },
        { name: 'fake' },
      );
      const res = await get(serverWith(null), { q: 'poisson' });
      expect(res.body.related.map(({ wineId }) => wineId)).toEqual([
        ids['Sancerre Les Monts'],
      ]);
    });

    it('lists the wines the pairing names before the other semantic ones', async () => {
      const semantic = jest.fn(async () => [
        { wineId: ids['Clos Blanc'], score: 0.7 },
        { wineId: ids['Sancerre Les Monts'], score: 0.65 },
      ]);
      const res = await get(serverWith(semantic), { q: 'poisson' });
      expect(res.body.related).toEqual([
        {
          wineId: ids['Sancerre Les Monts'],
          score: 0.65,
          reason: 'Accord : Pavé de sandre au beurre blanc',
        },
        { wineId: ids['Clos Blanc'], score: 0.7, reason: null },
      ]);
    });

    it('skips the semantic search for a query made of filters only', async () => {
      const semantic = jest.fn(async () => []);
      const res = await get(serverWith(semantic), { q: 'rouge 2015' });
      expect(semantic).not.toHaveBeenCalled();
      expect(res.body.wineIds).toEqual([
        ids['Château Lynch-Bages'],
        ids['Clos Blanc'],
      ]);
    });

    it('keeps the text results when the semantic search fails', async () => {
      const res = await get(
        serverWith(async () => {
          throw new Error('model not ready');
        }),
        { q: 'lynch' },
      );
      expect(res.status).toEqual(200);
      expect(res.body).toMatchObject({
        wineIds: [ids['Château Lynch-Bages']],
        semantic: 'error',
        related: [],
      });
    });
  });

  it('lets each worker claim only its own job types', async () => {
    const { enqueue, claimNextJob } = queueServices(db);
    await enqueue('wine.pairing', { wineId: 1 });
    await enqueue(EMBEDDING_JOB, { wineId: 1 });
    const job = await claimNextJob([EMBEDDING_JOB]);
    expect(job.type).toEqual(EMBEDDING_JOB);
    expect(await claimNextJob([EMBEDDING_JOB])).toBeUndefined();
    expect((await claimNextJob()).type).toEqual('wine.pairing');
  });

  it('embeds through Vertex with the service account', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      json: async () => ({ predictions: [{ embeddings: { values: [3, 4] } }] }),
    }));
    const provider = vertexEmbeddingProvider({
      keyFile: '/etc/sa.json',
      fetchImpl,
      loadAccount: async () => ({
        projectId: 'my-project',
        client: { getAccessToken: async () => ({ token: 'tok' }) },
      }),
    });
    const vector = await provider.embed('gigot', 'query');
    expect(Array.from(vector)).toEqual([
      expect.closeTo(0.6),
      expect.closeTo(0.8),
    ]);
    await provider.embed('Château test');

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toEqual(
      'https://europe-west1-aiplatform.googleapis.com/v1/projects/my-project/locations/europe-west1/publishers/google/models/gemini-embedding-001:predict',
    );
    expect(options.headers.Authorization).toEqual('Bearer tok');
    expect(JSON.parse(options.body)).toEqual({
      instances: [{ content: 'gigot', task_type: 'RETRIEVAL_QUERY' }],
      parameters: { outputDimensionality: 768, autoTruncate: true },
    });
    expect(
      JSON.parse(fetchImpl.mock.calls[1][1].body).instances[0].task_type,
    ).toEqual('RETRIEVAL_DOCUMENT');
  });

  it('reports Vertex errors', async () => {
    const provider = vertexEmbeddingProvider({
      keyFile: '/etc/sa.json',
      fetchImpl: async () => ({
        ok: false,
        status: 403,
        text: async () => 'Permission denied',
      }),
      loadAccount: async () => ({
        projectId: 'p',
        client: { getAccessToken: async () => ({ token: 't' }) },
      }),
    });
    await expect(provider.embed('x')).rejects.toThrow(
      'Vertex embeddings 403: Permission denied',
    );
  });

  it('is on only with Vertex credentials', () => {
    expect(createEmbeddingProvider({})).toBeNull();
    expect(
      createEmbeddingProvider({
        GITM_VERTEX_CREDENTIALS: '/etc/sa.json',
        GITM_SEMANTIC_SEARCH: 'off',
      }),
    ).toBeNull();
    const provider = createEmbeddingProvider({
      GITM_VERTEX_CREDENTIALS: '/etc/sa.json',
      GITM_SEARCH_MIN_SCORE: '0.7',
    });
    expect(provider.name).toEqual('vertex');
    expect(provider.minScore).toEqual(0.7);
    expect(
      vertexEmbeddingUrl({ project: 'p', location: 'global', model: 'm' }),
    ).toEqual(
      'https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/google/models/m:predict',
    );
  });
});
