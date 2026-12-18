import { Pool } from 'pg';
import type { Env } from './env';

export function createPostgresPool(env: Pick<Env, 'DATABASE_URL' | 'PG_POOL_MAX'>): Pool {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on('error', (err) => {
    console.error('Unexpected idle PostgreSQL client error:', err);
  });

  return pool;
}
