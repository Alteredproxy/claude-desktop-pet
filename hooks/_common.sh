#!/usr/bin/env bash
# Shared helper for all clawd hooks. Sourced, not executed.
# Skips writes entirely if Clawd isn't running (per user preference).

STATE_FILE="$HOME/.claude/clawd/state.json"
DEBUG_LOG="$HOME/.claude/clawd/hooks.log"

# Diagnostic logger — records every hook invocation with timestamp + hook name.
# Used to debug whether Notification hook is firing on permission prompts.
log_hook() {
  local hook_name="$1"
  local extra="${2:-}"
  echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] $hook_name $extra" >> "$DEBUG_LOG"
}

# Returns 0 if Clawd is running, 1 if not.
clawd_running() {
  # tasklist is fastest on Windows; check for clawd.exe
  if command -v tasklist >/dev/null 2>&1; then
    tasklist //FI "IMAGENAME eq clawd.exe" 2>/dev/null | grep -qi "clawd.exe"
    return $?
  fi
  # Fallback: try powershell
  if command -v powershell >/dev/null 2>&1; then
    powershell -NoProfile -Command "if (Get-Process clawd -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }" >/dev/null 2>&1
    return $?
  fi
  # If we can't detect, write anyway (safe default)
  return 0
}

iso_now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# JSON-escape a string (basic — handles quotes and backslashes).
json_escape() {
  printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g'
}

# Args: state [tool] [message] [session_id]
write_state() {
  # Skip entirely if Clawd isn't running
  if ! clawd_running; then
    return 0
  fi

  local state="$1"
  local tool="${2:-}"
  local msg="${3:-}"
  local sid="${4:-}"

  to_json_field() {
    if [ -z "$1" ] || [ "$1" = "null" ]; then
      echo "null"
    else
      printf '"%s"' "$(json_escape "$1")"
    fi
  }

  local json
  json=$(cat <<EOF
{"state":"$state","tool":$(to_json_field "$tool"),"message":$(to_json_field "$msg"),"session_id":$(to_json_field "$sid"),"updated_at":"$(iso_now)","thinking_preview":null}
EOF
)

  mkdir -p "$(dirname "$STATE_FILE")"
  local tmp
  tmp="$(mktemp "${STATE_FILE}.XXXX")"
  printf '%s' "$json" > "$tmp"
  mv -f "$tmp" "$STATE_FILE"
}

# Extract a JSON field from stdin (no jq dependency).
# Args: field_name
extract_json_field() {
  local field="$1"
  python -c "import json,sys; d=json.load(sys.stdin); v=d.get('$field',''); print(v if v is not None else '')" 2>/dev/null
}