import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { getFreshDB } from '../../tests/utils.js';
import { queueServices, startWorker } from './queue.js';

describe('SQLite job queue', () => {
  let db;

  beforeEach(async () => {
    db = await getFreshDB();
  });

  it('does not enqueue the same pending job twice', async () => {
    const { enqueue } = queueServices(db);
    const first = await enqueue('test', { wineId: 1 });
    const second = await enqueue('test', { wineId: 1 });
    const other = await enqueue('test', { wineId: 2 });

    expect(second).toEqual(first);
    expect(other).not.toEqual(first);
  });

  it('claims pending jobs in order and marks them running', async () => {
    const { enqueue, claimNextJob } = queueServices(db);
    await enqueue('test', { n: 1 });
    await enqueue('test', { n: 2 });

    const job = await claimNextJob();
    expect(job.payload).toEqual({ n: 1 });
    expect(job.status).toEqual('RUNNING');
    expect(job.attempts).toEqual(1);

    const next = await claimNextJob();
    expect(next.payload).toEqual({ n: 2 });
    expect(await claimNextJob()).toBeUndefined();
  });

  it('retries a failed job later, then gives up after max attempts', async () => {
    const { enqueue, claimNextJob, failJob } = queueServices(db);
    const id = await enqueue('test', {});

    const job = await claimNextJob();
    await failJob(job, new Error('boom'), 2);
    let row = await db.getAsync('SELECT * FROM jobs WHERE id = $id', {
      $id: id,
    });
    expect(row.status).toEqual('PENDING');
    expect(row.lastError).toEqual('boom');
    // Scheduled in the future, so not claimable yet.
    expect(await claimNextJob()).toBeUndefined();

    await db.runAsync("UPDATE jobs SET runAt = datetime('now', '-1 minute')");
    const retry = await claimNextJob();
    expect(retry.attempts).toEqual(2);
    await failJob(retry, new Error('boom again'), 2);
    row = await db.getAsync('SELECT * FROM jobs WHERE id = $id', { $id: id });
    expect(row.status).toEqual('FAILED');
  });

  it('runs handlers through the worker', async () => {
    const { enqueue } = queueServices(db);
    const handler = jest.fn(async () => {});
    await enqueue('test', { wineId: 42 });

    const worker = startWorker(db, { test: handler });
    worker.stop();
    await worker.ready;

    expect(await worker.processOne()).toBe(true);
    expect(handler).toHaveBeenCalledWith({ wineId: 42 });
    const row = await db.getAsync('SELECT status FROM jobs');
    expect(row.status).toEqual('DONE');
    expect(await worker.processOne()).toBe(false);
  });

  it('puts jobs left running back in the queue on start', async () => {
    const { enqueue, claimNextJob } = queueServices(db);
    await enqueue('test', {});
    await claimNextJob();

    const worker = startWorker(db, {});
    worker.stop();
    await worker.ready;

    const row = await db.getAsync('SELECT status FROM jobs');
    expect(row.status).toEqual('PENDING');
  });
});
