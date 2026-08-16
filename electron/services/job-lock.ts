// Cross-machine job serialization via MySQL GET_LOCK (copied from TapIn
// School). The teacher app uses it for one thing: the schema bootstrap, so a
// kiosk booting at the same time can't race the users.role ALTER.
import { db } from '../db/connection';

let jobChain: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` only while this machine holds the MySQL named lock `name`.
 * Returns the job's result, or null when the lock was not acquired (another
 * machine holds it, or the DB is offline).
 */
export function withJobLock<T>(
  name: string,
  fn: () => Promise<T>,
  timeout = 0,
): Promise<T | null> {
  if (!db.isOnline()) return Promise.resolve(null);
  const run = jobChain.then(() => acquireAndRun(name, fn, timeout));
  jobChain = run.catch(() => undefined);
  return run;
}

async function acquireAndRun<T>(
  name: string,
  fn: () => Promise<T>,
  timeout: number,
): Promise<T | null> {
  return db.withConnection(async (conn) => {
    const [rows] = await conn.query(
      'SELECT GET_LOCK(?, ?) AS got',
      [name, timeout],
    );
    const got = (rows as { got: number }[])[0]?.got;
    if (got !== 1) return null;
    try {
      return await fn();
    } finally {
      await conn.query('SELECT RELEASE_LOCK(?) AS rel', [name]).catch(() => undefined);
    }
  });
}
