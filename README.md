# Chat Backend

A clean, strict-TypeScript chat backend using **Node.js**, **Express**, **PostgreSQL** (users & chat membership), and **Firebase Firestore** (messages, read receipts, & last-seen tracking).

## Architecture

```
src/
├── config/         # Env validation (Zod), PostgreSQL Pool, Firebase Admin Firestore client
├── db/             # Migration (sql/schema.sql) and seed scripts
├── errors/         # Typed HTTP error hierarchy (400, 403, 404, 409)
├── middleware/     # Zod request validation, async wrapper, centralized error handler
├── repositories/   # Postgres (users, chats/members) & Firestore (messages, readBy, lastSeen)
├── services/       # Business logic & cross-store coordination
├── controllers/    # HTTP request/response handling
├── routes/         # Express route definitions
├── schemas/        # Zod schemas & DTO types
└── types/          # Domain interfaces
```

### Data Split & Constraints

- **PostgreSQL (`sql/schema.sql`)**
  - `users`: `id (UUID PK)`, `username (UNIQUE)`, `display_name`, `created_at` with non-empty `CHECK` constraints.
  - `chats`: `id (UUID PK)`, `type ('direct' | 'group')`, `direct_pair_key (UNIQUE)` (`"<min_uuid>:<max_uuid>"` for 1:1 chats). The unique constraint + `ON CONFLICT DO NOTHING` guarantees race-free 1:1 chat creation.
  - `chat_members`: composite `PRIMARY KEY (chat_id, user_id)` with `ON DELETE CASCADE` foreign keys and `idx_chat_members_user_id` for fast user-chat lookups.
- **Firebase Firestore**
  - `chats/{chatId}/messages/{messageId}`: `{ chatId, senderId, content, createdAt (serverTimestamp), readBy: { [userId]: Timestamp } }`.
  - `chats/{chatId}/lastSeen/{userId}`: `{ chatId, userId, lastSeenMessageId, lastSeenMessageCreatedAt, updatedAt (serverTimestamp) }`.

## Assumptions & Design Decisions

1. **No authentication layer**: The prompt specifies passing `userId` directly in paths/bodies. Membership is verified against PostgreSQL before sending messages, marking read, or updating last-seen. For `GET /chat/:chatId/messages`, membership is enforced when optional `?userId=<uuid>` or `x-user-id` header is provided; otherwise chat existence is still verified.
2. **User management helpers**: Because `chat_members.user_id` enforces a foreign key to `users.id`, lightweight `POST /users`, `GET /users/:userId`, and `npm run db:seed` utilities are included for testing.
3. **Pagination direction**: `GET /chat/:chatId/messages?limit=50` returns messages in **chronological order** (oldest → newest). By default it returns the most recent `limit` messages (use `?before=<nextBeforeCursor>` to scroll back to older messages, or `?after=<messageId>` to fetch newer messages forward).
4. **Idempotent read receipts & monotonic last-seen**: Marking a message as read preserves the original `readAt` timestamp on repeated calls. Updating `lastseen` ignores older messages if a newer message was already recorded for that user.

## Setup

### 1. Install dependencies & configure env

```bash
npm install
cp .env.example .env
```

### 2. Start PostgreSQL & Firestore Emulator (Docker)

```bash
docker compose up -d
npm run db:migrate
npm run db:seed
```

> Or point `DATABASE_URL` at an existing PostgreSQL instance and set `GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_SERVICE_ACCOUNT_JSON` for a live Firebase project.

### 3. Run & Verify

```bash
npm run dev         # Development server with watch
npm run typecheck   # Strict TypeScript check
npm run build       # Compile to dist/
npm test            # Run API test suite (in-memory repositories)
```

## API Reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Health check |
| `POST` | `/users` | Create a user (`{ username, displayName }`) |
| `GET` | `/users/:userId` | Get a user by ID |
| `POST` | `/chat/create` | Create a 1:1 chat or return existing (`{ userIds: [uuid, uuid] }`) |
| `POST` | `/chat/group/create` | Create a group chat (`{ name, userIds, creatorId? }`; creator/first user is `admin`) |
| `PATCH` | `/chat/:chatId` | Rename a group chat (admin only: `{ userId, name }`) |
| `POST` | `/chat/:chatId/members` | Add members to a group (admin only: `{ userId, memberIds }`) |
| `DELETE` | `/chat/:chatId/members/:memberId` | Remove a member (admin only) or leave self (`userId` in body, query, or `x-user-id`) |
| `POST` | `/chat/:chatId/message/send` | Send message (`{ senderId, content }`) with server timestamp |
| `PATCH` | `/chat/:chatId/message/:messageId` | Edit own message (`{ userId, content }`) with `editedAt` timestamp |
| `DELETE` | `/chat/:chatId/message/:messageId` | Soft-delete own message (`userId` in body, query, or `x-user-id`) with `deletedAt` |
| `GET` | `/chat/:chatId/messages?limit=50` | Fetch chronological messages (`limit`, `before`, `after`, optional `userId`) |
| `POST` | `/chat/:chatId/message/:messageId/read` | Mark message as read (`{ userId }`) |
| `POST` | `/chat/:chatId/lastseen` | Update user's last-seen message (`{ userId, messageId }`) |
| `GET` | `/user/:userId/chats` | List user's chats with `memberIds` |
