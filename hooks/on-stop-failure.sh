#!/usr/bin/env bash
# Fires when a turn ends due to an API error (rate limit, auth, billing, etc.).
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "StopFailure" ""
write_state "error" "" "API error" "$sid"
