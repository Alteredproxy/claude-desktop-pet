#!/usr/bin/env bash
# Fires when Claude Code shows a permission dialog (authoritative signal — replaces
# the JS stall detector). Observational only: emits no decision, so Claude Code
# still asks the user normally.
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
tool=$(echo "$event_json" | extract_json_field "tool_name")
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "PermissionRequest" "tool=$tool"
[ -z "$tool" ] && tool="tool"
write_state "waiting" "$tool" "needs approval for $tool" "$sid"