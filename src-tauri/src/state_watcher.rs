use notify::{Config, Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::mpsc, thread, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter};

const VALID_STATES: [&str; 7] = ["idle", "thinking", "working", "waiting", "done", "error", "sleeping"];

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ClawdState {
    pub state: String,
    pub tool: Option<String>,
    pub message: Option<String>,
    pub session_id: Option<String>,
    pub updated_at: String,
    pub thinking_preview: Option<String>,
}

fn state_path() -> PathBuf {
    dirs::home_dir()
        .map(|h| h.join(".claude").join("clawd").join("state.json"))
        .unwrap_or_else(|| PathBuf::from(".claude/clawd/state.json"))
}

fn default_state() -> ClawdState {
    ClawdState {
        state: "idle".into(),
        tool: None,
        message: None,
        session_id: None,
        updated_at: "2026-05-15T00:00:00Z".into(),
        thinking_preview: None,
    }
}

fn ensure_state_file() -> std::io::Result<()> {
    let path = state_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    if !path.exists() {
        let json = serde_json::to_string_pretty(&default_state()).unwrap();
        fs::write(path, json)?;
    }
    Ok(())
}

pub fn read_state() -> Option<ClawdState> {
    let text = match fs::read_to_string(state_path()) {
        Ok(text) => text,
        Err(err) => {
            eprintln!("Clawd could not read state.json: {err}");
            return None;
        }
    };
    // Strip UTF-8 BOM if present — PowerShell's Set-Content -Encoding utf8
    // writes one by default, and so do some text editors on Windows.
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let parsed: ClawdState = match serde_json::from_str(text) {
        Ok(parsed) => parsed,
        Err(err) => {
            eprintln!("Clawd ignored malformed state.json: {err}");
            return None;
        }
    };
    if !VALID_STATES.contains(&parsed.state.as_str()) {
        eprintln!("Clawd ignored unknown state: {}", parsed.state);
        return None;
    }
    Some(parsed)
}

pub fn start(app: AppHandle) -> tauri::Result<()> {
    ensure_state_file().map_err(|err| tauri::Error::Anyhow(anyhow::anyhow!(err)))?;
    if let Some(state) = read_state() {
        let _ = app.emit("clawd:state-changed", state);
    }

    // fs-watcher thread (fast path)
    let app_for_watcher = app.clone();
    thread::spawn(move || {
        let path = state_path();
        let parent = path.parent().map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let mut watcher = match RecommendedWatcher::new(tx, Config::default().with_poll_interval(Duration::from_secs(1))) {
            Ok(watcher) => watcher,
            Err(err) => {
                eprintln!("Clawd watcher failed to start: {err}");
                return;
            }
        };
        if let Err(err) = watcher.watch(&parent, RecursiveMode::NonRecursive) {
            eprintln!("Clawd watcher failed to watch state dir: {err}");
            return;
        }

        let mut last_emit = Instant::now() - Duration::from_secs(1);
        while let Ok(event) = rx.recv() {
            if event.is_err() {
                continue;
            }
            thread::sleep(Duration::from_millis(50));
            if last_emit.elapsed() < Duration::from_millis(50) {
                continue;
            }
            if let Some(state) = read_state() {
                let _ = app_for_watcher.emit("clawd:state-changed", state);
                last_emit = Instant::now();
            }
        }
    });

    // Polling fallback thread — 500ms cadence. Catches writes the fs-watcher misses on Windows.
    thread::spawn(move || {
        let mut last_seen_at = String::new();
        loop {
            thread::sleep(Duration::from_millis(500));
            if let Some(state) = read_state() {
                if state.updated_at != last_seen_at {
                    last_seen_at = state.updated_at.clone();
                    let _ = app.emit("clawd:state-changed", state);
                }
            }
        }
    });

    Ok(())
}
#[tauri::command]
pub fn current_state() -> ClawdState {
    read_state().unwrap_or_else(default_state)
}