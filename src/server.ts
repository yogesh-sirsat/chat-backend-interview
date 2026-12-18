import { createApp } from './app';
import { loadEnv } from './config/env';
import { createFirestoreClient } from './config/firestore';
import { createPostgresPool } from './config/postgres';
import { PostgresChatRepository } from './repositories/chat.repository';
import { FirestoreChatRepository } from './repositories/firestore-chat.repository';
import { PostgresUserRepository } from './repositories/user.repository';

async function main(): Promise<void> {
  const env = loadEnv();
  const pool = createPostgresPool(env);
  const firestore = createFirestoreClient(env);

  // Verify PostgreSQL connectivity on startup so misconfiguration fails fast.
  await pool.query('SELECT 1');

  const app = createApp({
    userRepository: new PostgresUserRepository(pool),
    chatRepository: new PostgresChatRepository(pool),
    messageRepository: new FirestoreChatRepository(firestore),
  });

  const server = app.listen(env.PORT, () => {
    console.log(`Chat backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
