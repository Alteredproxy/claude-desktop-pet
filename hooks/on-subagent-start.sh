#!/usr/bin/env bash
# Fires when a subagent is spawned.
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "SubagentStart" ""
write_state "working" "subagent" "subagent running" "$sid"
