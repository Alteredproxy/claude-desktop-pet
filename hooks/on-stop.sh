#!/usr/bin/env bash
# Fires when Claude finishes its turn. Pet shows "done" then auto-returns to idle.
# We carry the LAST tool name from the prior state.json into the done event
# so the pill can show something more useful than just "Done".
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "Stop"

# Pull the most recent tool name from the existing state.json (best-effort).
last_tool=""
if [ -f "$STATE_FILE" ]; then
  last_tool=$(python -c "import json; d=json.load(open(r'$STATE_FILE')); print(d.get('tool') or '')" 2>/dev/null)
fi
msg="turn complete"
[ -n "$last_tool" ] && msg="last tool: $last_tool"
write_state "done" "$last_tool" "$msg" "$sid"
