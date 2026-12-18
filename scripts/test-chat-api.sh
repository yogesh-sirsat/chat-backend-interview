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

assert_status() {
  local expected="$1"
  local label="$2"
  shift 2
  local body_file
  body_file=$(mktemp)
  local status
  status=$(curl -sS -o "$body_file" -w "%{http_code}" "$@")
  local body
  body=$(cat "$body_file")
  rm -f "$body_file"
  if [ "$status" != "$expected" ]; then
    echo "FAIL [$label]: expected HTTP $expected, got $status -> $body" >&2
    exit 1
  fi
  echo "PASS [$label]: HTTP $status"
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

# 6. Edit message
echo "=== 6. Edit message ==="
curl -sS -X PATCH "$BASE/chat/$CHAT_ID/message/$MSG_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$ALICE\", \"content\": \"Hello Bob (edited)!\"}" | print_json

# 7. Soft-delete message
echo "=== 7. Delete message ==="
curl -sS -X DELETE "$BASE/chat/$CHAT_ID/message/$MSG_ID?userId=$ALICE" | print_json

# 8. Create a group chat
echo "=== 8. Create group chat ==="
GROUP_RES=$(curl -sS -X POST "$BASE/chat/group/create" \
  -H "Content-Type: application/json" \
  -d "{\"name\": \"Engineering\", \"userIds\": [\"$ALICE\", \"$BOB\"]}")
echo "$GROUP_RES" | print_json
GROUP_ID=$(printf '%s' "$GROUP_RES" | extract_id)

# 9. Rename group chat
echo "=== 9. Rename group chat ==="
curl -sS -X PATCH "$BASE/chat/$GROUP_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$ALICE\", \"name\": \"Platform Engineering\"}" | print_json

# 10. Create a 3rd user and add them to the group
echo "=== 10. Add member to group ==="
GUEST_USERNAME="guest_$(date +%s)_$$"
CHARLIE_RES=$(curl -sS -X POST "$BASE/users" \
  -H "Content-Type: application/json" \
  -d "{\"username\": \"$GUEST_USERNAME\", \"displayName\": \"Guest User\"}")
CHARLIE_ID=$(printf '%s' "$CHARLIE_RES" | extract_id)
curl -sS -X POST "$BASE/chat/$GROUP_ID/members" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$ALICE\", \"memberIds\": [\"$CHARLIE_ID\"]}" | print_json

# 11. Remove member from group
echo "=== 11. Remove member from group ==="
curl -sS -X DELETE "$BASE/chat/$GROUP_ID/members/$CHARLIE_ID?userId=$ALICE" | print_json

# 12. List a user's chats with member IDs
echo "=== 12. List Alice's chats ==="
curl -sS "$BASE/user/$ALICE/chats" | print_json

# === Negative / Authorization / Validation Checks ===
echo "=== 13-19. Negative tests ==="

assert_status 403 "non-member send message" \
  -X POST "$BASE/chat/$GROUP_ID/message/send" \
  -H "Content-Type: application/json" \
  -d "{\"senderId\": \"$CHARLIE_ID\", \"content\": \"Should fail\"}"

assert_status 403 "non-admin rename group" \
  -X PATCH "$BASE/chat/$GROUP_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$BOB\", \"name\": \"Unauthorized\"}"

assert_status 403 "non-admin add member" \
  -X POST "$BASE/chat/$GROUP_ID/members" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$BOB\", \"memberIds\": [\"$CHARLIE_ID\"]}"

assert_status 403 "non-sender edit message" \
  -X PATCH "$BASE/chat/$CHAT_ID/message/$MSG_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$BOB\", \"content\": \"Tampered\"}"

assert_status 400 "edit deleted message" \
  -X PATCH "$BASE/chat/$CHAT_ID/message/$MSG_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$ALICE\", \"content\": \"Too late\"}"

assert_status 400 "rename direct chat rejected" \
  -X PATCH "$BASE/chat/$CHAT_ID" \
  -H "Content-Type: application/json" \
  -d "{\"userId\": \"$ALICE\", \"name\": \"Not a group\"}"

assert_status 409 "duplicate username" \
  -X POST "$BASE/users" \
  -H "Content-Type: application/json" \
  -d "{\"username\": \"$GUEST_USERNAME\", \"displayName\": \"Duplicate\"}"

assert_status 404 "missing chat messages" \
  "$BASE/chat/00000000-0000-0000-0000-000000000000/messages"
