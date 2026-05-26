#!/usr/bin/env bash
# Fires before any tool runs. Writes "working" with the tool name.
# If a permission prompt appears, PostToolUse won't fire until the user approves;
# the pet's JS-side timer detects the stall (>2s) and switches to "waiting".
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
tool=$(echo "$event_json" | extract_json_field "tool_name")
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "PreToolUse" "tool=$tool"
[ -z "$tool" ] && tool="tool"
write_state "working" "$tool" "running $tool" "$sid"
