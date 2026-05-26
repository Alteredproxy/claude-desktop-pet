#!/usr/bin/env bash
# Fires when a Claude Code session ends. Returns Clawd to idle — actual sleep
# is driven by the pet's own inactivity timer based on USER interaction with
# the pet, not Claude session lifecycle (users often have multiple sessions).
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
reason=$(echo "$event_json" | extract_json_field "reason")
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "SessionEnd" "reason=$reason"
write_state "idle" "" "" "$sid"
