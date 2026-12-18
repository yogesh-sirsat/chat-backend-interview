import { loadEnv } from '../config/env';
import { createPostgresPool } from '../config/postgres';

async function seed(): Promise<void> {
  const env = loadEnv();
  const pool = createPostgresPool(env);

  try {
    const result = await pool.query<{ id: string; username: string; display_name: string }>(
      `INSERT INTO users (username, display_name)
       VALUES
         ('alice', 'Alice'),
         ('bob', 'Bob'),
         ('charlie', 'Charlie')
       ON CONFLICT (username) DO UPDATE SET display_name = EXCLUDED.display_name
       RETURNING id, username, display_name`,
    );

    console.log('Seeded users:');
    for (const row of result.rows) {
      console.log(`- ${row.username} (${row.display_name}): ${row.id}`);
    }
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
