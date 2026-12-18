#!/usr/bin/env bash
set -euo pipefail

BASE="http://localhost:3000"
ALICE="63737c50-5ca7-40e5-a26e-35a5480066a7"
BOB="b2b664af-ee80-4ac7-8301-553736658b0f"

print_json() {
  if command -v jq >/dev/null 2>&1; then
    jq .
  else
    cat
    echo
  fi
}

extract_id() {
  sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -n 1
}

# 1. Create (or get existing) 1:1 chat
echo "=== 1. Create chat ==="
CHAT_RES=$(curl -sS -X POST "$BASE/chat/create" \
  -H "Content-Type: application/json" \
  -d "{\"userIds\": [\"$ALICE\", \"$BOB\"]}")
echo "$CHAT_RES" | print_json
CHAT_ID=$(printf '%s' "$CHAT_RES" | extract_id)

# 2. Send a message
echo "=== 2. Send message ==="
MSG_RES=$(curl -sS -X POST "$BASE/chat/$CHAT_ID/message/send" \
  -H "Content-Type: application/json" \
  -d "{\"senderId\": \"$ALICE\", \"content\": \"Hello Bob!\"}")
echo "$MSG_RES" | print_json
MSG_ID=$(printf '%s' "$MSG_RES" | extract_id)

# 3. Fetch messages (chronological order + pagination)
echo "=== 3. Fetch messages ==="
curl -sS "$BASE/chat/$CHAT_ID/messages?limit=50" | print_json

# 4. Mark message as read
echo "=== 4. Mark message as read ==="
curl -sS -X POST "$BASE/chat/$CHAT_ID/message/$MSG_ID/read" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$BOB\"}" | print_json

# 5. Update last-seen message
echo "=== 5. Update last-seen ==="
curl -sS -X POST "$BASE/chat/$CHAT_ID/lastseen" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$BOB\", \"messageId\": \"$MSG_ID\"}" | print_json

# 6. List a user's chats with member IDs
echo "=== 6. List Alice's chats ==="
curl -sS "$BASE/user/$ALICE/chats" | print_json
