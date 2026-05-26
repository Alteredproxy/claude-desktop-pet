#!/usr/bin/env bash
# Fires after a tool finishes. Pet returns to "thinking" while Claude processes.
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
write_state "thinking" "" "" "$sid"
