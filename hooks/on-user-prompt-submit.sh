#!/usr/bin/env bash
# Fires when the user submits a new prompt. Authoritative "user is active" signal
# — clears any stale state left by interrupts or permission denials (which Claude
# Code does not emit hook events for).
source "$(dirname "$0")/_common.sh"
event_json=$(cat)
sid=$(echo "$event_json" | extract_json_field "session_id")
log_hook "UserPromptSubmit" ""
write_state "thinking" "" "" "$sid"
