import fs from 'node:fs/promises';
import path from 'node:path';
import { loadEnv } from '../config/env';
import { createPostgresPool } from '../config/postgres';

async function migrate(): Promise<void> {
  const env = loadEnv();
  const pool = createPostgresPool(env);

  try {
    const schemaPath = path.resolve(__dirname, '../../sql/schema.sql');
    const sql = await fs.readFile(schemaPath, 'utf8');
    await pool.query(sql);
    console.log('Database schema applied successfully.');
  } finally {
    await pool.end();
  }
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
