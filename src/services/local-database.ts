type SqlParameter = string | number | null;

export interface LocalSqliteConnection {
  execAsync(sql: string): Promise<void>;
  getAllAsync<T>(sql: string, ...params: SqlParameter[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, ...params: SqlParameter[]): Promise<T | null>;
  runAsync(sql: string, ...params: SqlParameter[]): Promise<unknown>;
  closeAsync(): Promise<void>;
}

const migrations = [
  `CREATE TABLE workout_templates (
    sequence INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    content TEXT NOT NULL
  );
  CREATE TABLE template_creation_receipts (
    operation_id TEXT PRIMARY KEY NOT NULL,
    template_id TEXT NOT NULL,
    content TEXT NOT NULL
  );
  CREATE INDEX template_creation_receipts_template ON template_creation_receipts (template_id);`,
  `ALTER TABLE template_creation_receipts RENAME TO template_save_receipts;`,
  `CREATE TABLE local_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0)
  );`,
  `CREATE TABLE deleted_workout_templates (id TEXT PRIMARY KEY NOT NULL);
  INSERT INTO deleted_workout_templates (id)
  SELECT DISTINCT receipt.template_id FROM template_save_receipts AS receipt
  WHERE NOT EXISTS (SELECT 1 FROM workout_templates WHERE id = receipt.template_id);
  DELETE FROM template_save_receipts
  WHERE template_id IN (SELECT id FROM deleted_workout_templates);`,
  `CREATE TABLE workout_sessions (
    id TEXT PRIMARY KEY NOT NULL,
    start_operation_id TEXT NOT NULL UNIQUE,
    template_id TEXT NOT NULL,
    started_at TEXT NOT NULL,
    start_snapshot TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'stopped'))
  );
  CREATE UNIQUE INDEX one_active_workout_session ON workout_sessions (status) WHERE status = 'active';`,
  `ALTER TABLE workout_sessions ADD COLUMN current_snapshot TEXT;
  CREATE TABLE session_set_receipts (
    operation_id TEXT PRIMARY KEY NOT NULL,
    session_id TEXT NOT NULL REFERENCES workout_sessions (id),
    session_exercise_id TEXT NOT NULL,
    set_snapshot TEXT NOT NULL
  );`,
  `CREATE TABLE exercise_maximums (
    catalog_id TEXT PRIMARY KEY NOT NULL,
    pounds REAL NOT NULL CHECK (pounds > 0)
  );
  CREATE TABLE exercise_maximum_save_receipts (
    operation_id TEXT PRIMARY KEY NOT NULL,
    catalog_id TEXT NOT NULL,
    pounds REAL NOT NULL CHECK (pounds > 0)
  );`,
  `ALTER TABLE exercise_maximum_save_receipts RENAME TO previous_exercise_maximum_save_receipts;
  CREATE TABLE exercise_maximum_save_receipts (
    operation_id TEXT PRIMARY KEY NOT NULL,
    catalog_id TEXT NOT NULL,
    pounds REAL CHECK (pounds > 0)
  );
  INSERT INTO exercise_maximum_save_receipts (operation_id, catalog_id, pounds)
  SELECT operation_id, catalog_id, pounds FROM previous_exercise_maximum_save_receipts;
  DROP TABLE previous_exercise_maximum_save_receipts;`,
];

export function createLocalDatabase(openConnection: () => Promise<LocalSqliteConnection>) {
  let connection: LocalSqliteConnection | undefined;
  let pending = Promise.resolve();

  async function discard(db: LocalSqliteConnection) {
    connection = undefined;
    // Preserve the original failure if closing an unusable connection also fails.
    await db.closeAsync().catch(() => {});
  }

  async function transaction<T>(db: LocalSqliteConnection, run: () => Promise<T>): Promise<T> {
    try {
      await db.execAsync('BEGIN IMMEDIATE');
      const result = await run();
      await db.execAsync('COMMIT');
      return result;
    } catch (error) {
      try {
        await db.execAsync('ROLLBACK');
      } catch {
        if (connection === db) await discard(db);
      }
      throw error;
    }
  }

  async function initialize() {
    const db = await openConnection();
    try {
      await db.execAsync('PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;');
      await transaction(db, async () => {
        const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
        if (!version || version.user_version > migrations.length) {
          throw new Error('This database requires a newer version of the app.');
        }
        for (const [index, sql] of migrations.entries()) {
          if (index < version.user_version) continue;
          await db.execAsync(sql);
          await db.execAsync(`PRAGMA user_version = ${index + 1}`);
        }
      });
      return db;
    } catch (error) {
      await discard(db);
      throw error;
    }
  }

  // Keep all access to this private connection in order so reads never join a pending write.
  function read<T>(run: (db: LocalSqliteConnection) => Promise<T>): Promise<T> {
    const result = pending.then(async () => {
      connection ??= await initialize();
      return run(connection);
    });
    pending = result.then(() => {}, () => {});
    return result;
  }

  return {
    read,
    write<T>(run: (db: LocalSqliteConnection) => Promise<T>): Promise<T> {
      return read(db => transaction(db, () => run(db)));
    },
  };
}
