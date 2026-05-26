#!/usr/bin/env bash
# Fires after a tool call fails (the tool ran but errored).
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
tool=$(echo "$event_json" | extract_json_field "tool_name")
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "PostToolUseFailure" "tool=$tool"
write_state "error" "$tool" "$tool failed" "$sid"
