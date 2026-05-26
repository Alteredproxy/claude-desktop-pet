#!/usr/bin/env bash
# Fires at the start of a new Claude Code session.
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
write_state "thinking" "" "session started" "$sid"
