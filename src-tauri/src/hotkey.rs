use tauri::AppHandle;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

pub fn register(app: &AppHandle) -> tauri::Result<()> {
    let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyP);
    let _ = app.global_shortcut().unregister(shortcut);
    if let Err(err) = app.global_shortcut().register(shortcut) {
        eprintln!("Clawd: could not register Ctrl+Alt+P hotkey ({err}). Continuing without it.");
    }
    Ok(())
}