#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod hotkey;
mod state_watcher;
mod tray;
mod window_cmds;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(|app, _shortcut, event| {
            if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                let _ = crate::window_cmds::summon_to_cursor(app.clone());
            }
        }).build())
        .setup(|app| {
            window_cmds::ensure_clawd_dir()?;
            window_cmds::restore_main_window(app.handle())?;
            state_watcher::start(app.handle().clone())?;
            tray::create(app.handle())?;
            hotkey::register(app.handle())?;
            // Default to click-through; the watcher flips it off when the
            // cursor enters one of the registered interactive zones.
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_ignore_cursor_events(true);
            }
            window_cmds::start_click_through_watcher(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            window_cmds::set_position,
            window_cmds::get_config,
            window_cmds::save_config,
            window_cmds::set_ignore_cursor_events,
            window_cmds::summon_to_cursor,
            window_cmds::focus_claude_code,
            window_cmds::show_settings_window,
            window_cmds::hide_main_window,
            window_cmds::quit_app,
            window_cmds::apply_runtime_settings,
            window_cmds::get_primary_work_area,
            window_cmds::show_context_menu,
            window_cmds::set_menu_expanded,
            window_cmds::set_main_window_size,
            window_cmds::set_interactive_zones,
            state_watcher::current_state
        ])
        .run(tauri::generate_context!())
        .expect("error while running Clawd");
}

fn main() {
    run();
}

pub fn open_settings(app: &tauri::AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("settings") {
        window.show()?;
        window.set_focus()?;
        return Ok(());
    }

    WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))
        .title("Clawd Settings")
        .inner_size(420.0, 380.0)
        .decorations(true)
        .resizable(false)
        .always_on_top(false)
        .skip_taskbar(false)
        .build()?;

    Ok(())
}

#[allow(dead_code)]
pub fn open_context_menu(app: &tauri::AppHandle, x: i32, y: i32) -> tauri::Result<()> {
    // Close existing menu if any
    if let Some(existing) = app.get_webview_window("menu") {
        let _ = existing.close();
    }

    let menu_w = 170.0;
    let menu_h = 180.0;

    // Inline the entire menu HTML as a data: URL. This sidesteps any frontend
    // bundling issue — the page is literally embedded in the Rust binary.
    let html = r##"<!doctype html><html><head><meta charset="UTF-8"><title>Clawd Menu</title><style>
html,body{margin:0;height:100%;background:#fff;color:#1a1a1a;font-family:'Segoe UI',Arial,sans-serif;font-size:13px;user-select:none;-webkit-user-select:none}
.m{padding:6px;border:1px solid rgba(0,0,0,.2);border-radius:10px;background:#fff;box-shadow:0 12px 32px rgba(0,0,0,.18);display:flex;flex-direction:column;gap:2px;height:100%;box-sizing:border-box}
.m button{display:block;width:100%;padding:9px 12px;border:0;border-radius:6px;background:transparent;color:#1a1a1a;text-align:left;font:inherit;cursor:pointer}
.m button:hover{background:#fbe7df}
.sep{height:1px;background:rgba(0,0,0,.12);margin:6px 4px}
</style></head><body>
<nav class="m">
<button data-action="summon" type="button">Bring here</button>
<button data-action="settings" type="button">Settings…</button>
<div class="sep"></div>
<button data-action="hide" type="button">Hide</button>
<button data-action="quit" type="button">Quit</button>
</nav>
<script>
(function(){
  const inv=window.__TAURI__.core.invoke;
  const gw=window.__TAURI__.window.getCurrentWindow;
  async function close(){try{await gw().close()}catch(e){}}
  document.querySelectorAll('[data-action]').forEach(b=>{
    b.addEventListener('click',async()=>{
      const a=b.dataset.action;
      try{
        if(a==='summon')await inv('summon_to_cursor');
        else if(a==='settings')await inv('show_settings_window');
        else if(a==='hide')await inv('hide_main_window');
        else if(a==='quit'){await inv('quit_app');return}
      }catch(e){console.warn(a,e)}
      close();
    });
  });
  window.addEventListener('blur',close);
  window.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
})();
</script></body></html>"##;

    let data_url = format!("data:text/html;charset=utf-8;base64,{}",
        base64_encode(html));

    WebviewWindowBuilder::new(app, "menu", WebviewUrl::External(data_url.parse().unwrap()))
        .title("Clawd Menu")
        .inner_size(menu_w, menu_h)
        .position(x as f64, y as f64)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .transparent(false)
        .shadow(true)
        .focused(true)
        .build()?;

    Ok(())
}

// Lightweight base64 encoder (kept around in case we need it again).
#[allow(dead_code)]
fn base64_encode(input: &str) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bytes = input.as_bytes();
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    let mut i = 0;
    while i < bytes.len() {
        let b0 = bytes[i];
        let b1 = if i + 1 < bytes.len() { bytes[i + 1] } else { 0 };
        let b2 = if i + 2 < bytes.len() { bytes[i + 2] } else { 0 };
        let triple = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(ALPHABET[((triple >> 18) & 0x3F) as usize] as char);
        out.push(ALPHABET[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if i + 1 < bytes.len() { ALPHABET[((triple >> 6) & 0x3F) as usize] as char } else { '=' });
        out.push(if i + 2 < bytes.len() { ALPHABET[(triple & 0x3F) as usize] as char } else { '=' });
        i += 3;
    }
    out
}