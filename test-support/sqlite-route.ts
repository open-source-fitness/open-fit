/// <reference types="node" />

import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanup } from 'expo-router/testing-library';
import { createLocalDatabase } from '../src/services/local-database';
import { createSqliteWorkoutService } from '../src/services/sqlite-workout-service';

// Jest replaces the native bridge. SQL still runs against a real, disposable database file.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

export function setupSqliteRouteHarness() {
  let directory: string;
  const connections: InstanceType<typeof DatabaseSync>[] = [];
  let beforeWrite: ((sql: string) => Promise<void>) | undefined;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'openfit-sqlite-'));
    beforeWrite = undefined;
  });

  afterEach(async () => {
    await cleanup();
    jest.restoreAllMocks();
    closeConnections();
    rmSync(directory, { recursive: true, force: true });
  });

  function closeConnections() {
    for (const connection of connections.splice(0)) connection.close();
  }

  function openFixture(name: string) {
    return new DatabaseSync(join(directory, name));
  }

  async function openDatabase(name: string, loseSaveResponse?: () => boolean, beforeRead?: (sql: string) => void) {
    const db = openFixture(name);
    connections.push(db);
    return {
      async execAsync(sql: string) {
        db.exec(sql);
        if (sql === 'COMMIT' && loseSaveResponse?.()) throw new Error('Save response lost after commit');
      },
      async getAllAsync<T>(sql: string, ...params: (string | number | null)[]) {
        beforeRead?.(sql);
        return db.prepare(sql).all(...params) as T[];
      },
      async getFirstAsync<T>(sql: string, ...params: (string | number | null)[]) {
        beforeRead?.(sql);
        return (db.prepare(sql).get(...params) as T | undefined) ?? null;
      },
      async runAsync(sql: string, ...params: (string | number | null)[]) {
        if (beforeWrite) await beforeWrite(sql);
        db.prepare(sql).run(...params);
      },
      async closeAsync() { db.close(); connections.splice(connections.indexOf(db), 1); },
    };
  }

  function service(loseSaveResponse?: () => boolean, beforeRead?: (sql: string) => void) {
    const database = createLocalDatabase(() => openDatabase('training.db', loseSaveResponse, beforeRead));
    return createSqliteWorkoutService(database, randomUUID);
  }

  function setBeforeWrite(callback?: (sql: string) => Promise<void>) {
    beforeWrite = callback;
  }

  return { closeConnections, openDatabase, openFixture, service, setBeforeWrite };
}
