#!/usr/bin/env bash
# Fires when a subagent finishes (e.g., Explore, Plan, etc.).
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
write_state "done" "" "subagent finished" "$sid"
