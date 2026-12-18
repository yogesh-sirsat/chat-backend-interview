-- Idempotent PostgreSQL schema for users, chats, and chat membership.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_users_username_non_empty CHECK (length(trim(username)) > 0),
  CONSTRAINT chk_users_display_name_non_empty CHECK (length(trim(display_name)) > 0)
);

CREATE TABLE IF NOT EXISTS chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL DEFAULT 'direct',
  name TEXT,
  -- Canonical sorted pair "<min_uuid>:<max_uuid>" for 1:1 chats to enforce uniqueness at DB level.
  direct_pair_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_chats_type CHECK (type IN ('direct', 'group')),
  CONSTRAINT chk_chats_direct_pair_key CHECK (
    (type = 'direct' AND direct_pair_key IS NOT NULL)
    OR (type = 'group' AND direct_pair_key IS NULL)
  )
);

ALTER TABLE chats ADD COLUMN IF NOT EXISTS name TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_chats_name_for_type'
      AND conrelid = 'chats'::regclass
  ) THEN
    ALTER TABLE chats
      ADD CONSTRAINT chk_chats_name_for_type CHECK (
        (type = 'direct' AND name IS NULL)
        OR (type = 'group' AND name IS NOT NULL AND length(trim(name)) > 0)
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS chat_members (
  chat_id UUID NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (chat_id, user_id),
  CONSTRAINT chk_chat_members_role CHECK (role IN ('admin', 'member'))
);

ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'member';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_chat_members_role'
      AND conrelid = 'chat_members'::regclass
  ) THEN
    ALTER TABLE chat_members
      ADD CONSTRAINT chk_chat_members_role CHECK (role IN ('admin', 'member'));
  END IF;
END $$;

-- Index FK user_id for fast user->chats queries and ON DELETE CASCADE on users.
-- (chat_id is already indexed as the leading column of the primary key.)
CREATE INDEX IF NOT EXISTS idx_chat_members_user_id ON chat_members (user_id);
