use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf, sync::Mutex, thread, time::Duration};
use tauri::{AppHandle, LogicalPosition, Manager, PhysicalPosition};
use windows::Win32::{
    Foundation::{BOOL, HWND, LPARAM, RECT, TRUE, FALSE},
    UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetCursorPos, GetForegroundWindow, GetWindowTextLengthW,
        GetWindowTextW, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE,
        SystemParametersInfoW, SPI_GETWORKAREA, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS,
    },
};

/// Interactive zones: list of axis-aligned rectangles in PHYSICAL screen
/// coordinates that should receive cursor events. Anything outside all of
/// these is click-through. Sent from JS whenever the layout changes
/// (Clawd moves, menu opens, settings opens, idle-wander step).
#[derive(Clone, Debug, Deserialize, Serialize, Default)]
pub struct InteractiveZone {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

static INTERACTIVE_ZONES: Mutex<Vec<InteractiveZone>> = Mutex::new(Vec::new());

#[tauri::command]
pub fn set_interactive_zones(zones: Vec<InteractiveZone>) {
    if let Ok(mut guard) = INTERACTIVE_ZONES.lock() {
        *guard = zones;
    }
}

fn cursor_in_zones() -> bool {
    let zones = match INTERACTIVE_ZONES.lock() {
        Ok(z) => z.clone(),
        Err(_) => return false,
    };
    if zones.is_empty() {
        return false;
    }
    let mut point = windows::Win32::Foundation::POINT { x: 0, y: 0 };
    unsafe {
        let _ = GetCursorPos(&mut point);
    }
    for z in zones {
        if point.x >= z.x
            && point.x < z.x + z.width
            && point.y >= z.y
            && point.y < z.y + z.height
        {
            return true;
        }
    }
    false
}

/// Spawned at app start. Polls the global cursor every ~30ms and toggles
/// the main window's click-through state so empty pet-window pixels pass
/// clicks through to whatever's underneath.
pub fn start_click_through_watcher(app: AppHandle) {
    thread::spawn(move || {
        let mut last_ignore: Option<bool> = None;
        loop {
            thread::sleep(Duration::from_millis(30));
            let in_zone = cursor_in_zones();
            let want_ignore = !in_zone;
            if last_ignore != Some(want_ignore) {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_ignore_cursor_events(want_ignore);
                }
                last_ignore = Some(want_ignore);
            }
        }
    });
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ConfigFile {
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub scale: f64,
    pub speech_bubble: bool,
    pub idle_wander: bool,
    pub sleep_timeout_minutes: u64,
    #[serde(default = "default_always_on_top")]
    pub always_on_top: bool,
    pub personality_seed: Option<u64>,
    pub personality_preset: Option<String>,
    pub pet_name: Option<String>,
}

fn default_always_on_top() -> bool { true }

impl Default for ConfigFile {
    fn default() -> Self {
        Self {
            x: None,
            y: None,
            scale: 1.0,
            speech_bubble: true,
            idle_wander: false, // Off by default per user request
            sleep_timeout_minutes: 5,
            always_on_top: true,
            personality_seed: None,
            personality_preset: None,
            pet_name: None,
        }
    }
}

pub fn clawd_dir() -> PathBuf {
    dirs::home_dir()
        .map(|h| h.join(".claude").join("clawd"))
        .unwrap_or_else(|| PathBuf::from(".claude/clawd"))
}

pub fn config_path() -> PathBuf {
    clawd_dir().join("config.json")
}

pub fn ensure_clawd_dir() -> tauri::Result<()> {
    fs::create_dir_all(clawd_dir()).map_err(|err| tauri::Error::Anyhow(anyhow::anyhow!(err)))
}

fn read_config() -> ConfigFile {
    let path = config_path();
    if !path.exists() {
        return ConfigFile::default();
    }
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn write_config(config: &ConfigFile) -> tauri::Result<()> {
    ensure_clawd_dir()?;
    let text = serde_json::to_string_pretty(config).map_err(|err| tauri::Error::Anyhow(anyhow::anyhow!(err)))?;
    fs::write(config_path(), text).map_err(|err| tauri::Error::Anyhow(anyhow::anyhow!(err)))
}

pub fn restore_main_window(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let _ = window.set_ignore_cursor_events(false);
    let config = read_config();
    if let (Some(x), Some(y)) = (config.x, config.y) {
        window.set_position(PhysicalPosition::new(x, y))?;
    } else if let Some(monitor) = window.primary_monitor()? {
        let size = monitor.size();
        let scale = monitor.scale_factor();
        // Window is 460×400 logical; place Clawd's visible area in the bottom-right corner.
        // Clawd sits at left:25 top:220 in the window, ends ~115 wide, ~290 tall.
        // We want Clawd visually ~40px from screen edges.
        let x = (size.width as f64 / scale - 175.0).max(0.0);
        let y = (size.height as f64 / scale - 330.0).max(0.0);
        window.set_position(LogicalPosition::new(x, y))?;
    }
    Ok(())
}

#[tauri::command]
pub fn get_config() -> ConfigFile {
    read_config()
}

#[tauri::command]
pub fn save_config(config: ConfigFile) -> tauri::Result<()> {
    write_config(&config)
}

#[tauri::command]
pub fn set_position(x: i32, y: i32) -> tauri::Result<()> {
    let mut config = read_config();
    config.x = Some(x);
    config.y = Some(y);
    write_config(&config)
}

#[tauri::command]
pub fn set_ignore_cursor_events(app: AppHandle, ignore: bool) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.set_ignore_cursor_events(ignore)?;
    }
    Ok(())
}

#[tauri::command]
pub fn summon_to_cursor(app: AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let work = get_primary_work_area();
    unsafe {
        let mut point = windows::Win32::Foundation::POINT { x: 0, y: 0 };
        let _ = GetCursorPos(&mut point);
        // Window is 460x400 logical px now. Conservative clamp accounts for HiDPI.
        let win_w = 600;
        let win_h = 540;
        let margin = 8;
        let (mut x, mut y) = (point.x + 60, point.y + 20);
        if let Some((wx, wy, ww, wh)) = work {
            let max_x = wx + ww - win_w - margin;
            let max_y = wy + wh - win_h - margin;
            let min_x = wx + margin;
            let min_y = wy + margin;
            x = x.clamp(min_x, max_x.max(min_x));
            y = y.clamp(min_y, max_y.max(min_y));
        }
        window.set_position(PhysicalPosition::new(x, y))?;
        window.show()?;
        // Ensure window is interactive — summon shouldn't leave it click-through.
        let _ = window.set_ignore_cursor_events(false);
        let _ = window.set_focus();
        let mut config = read_config();
        config.x = Some(x);
        config.y = Some(y);
        write_config(&config)?;
    }
    Ok(())
}

#[tauri::command]
pub fn focus_claude_code() -> bool {
    find_and_focus_claude_window()
}

#[tauri::command]
pub fn show_settings_window(app: AppHandle) -> tauri::Result<()> {
    crate::open_settings(&app)
}

/// Toggle the main window's size between "pet only" and "pet + inline menu visible".
/// When `expanded=true`, window grows to accommodate the menu beside Clawd.
#[tauri::command]
pub fn set_menu_expanded(app: AppHandle, expanded: bool) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        let (w, h) = if expanded { (330.0, 220.0) } else { (140.0, 180.0) };
        let _ = window.set_size(tauri::LogicalSize::new(w, h));
    }
    Ok(())
}

/// Resize the main window to arbitrary logical dimensions. Used by inline
/// settings to grow/shrink the window when settings open/close.
#[tauri::command]
pub fn set_main_window_size(app: AppHandle, width: f64, height: f64) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_size(tauri::LogicalSize::new(width, height));
    }
    Ok(())
}

#[tauri::command]
pub fn show_context_menu(app: AppHandle) -> tauri::Result<()> {
    // Anchor the menu to Clawd's window — to the right of him.
    // Fall back to cursor position if main window not available.
    let (mut x, mut y) = unsafe {
        let mut point = windows::Win32::Foundation::POINT { x: 0, y: 0 };
        let _ = GetCursorPos(&mut point);
        (point.x + 4, point.y + 4)
    };
    if let Some(window) = app.get_webview_window("main") {
        if let Ok(pos) = window.outer_position() {
            if let Ok(size) = window.outer_size() {
                // Place menu just to the right of Clawd's window, vertically aligned to top.
                x = pos.x + size.width as i32 + 4;
                y = pos.y + 10;
            }
        }
    }
    // Clamp to work area so menu doesn't open off-screen
    if let Some((wx, wy, ww, wh)) = get_primary_work_area() {
        let menu_w = 180;
        let menu_h = 200;
        x = x.clamp(wx + 4, wx + ww - menu_w - 4);
        y = y.clamp(wy + 4, wy + wh - menu_h - 4);
    }
    crate::open_context_menu(&app, x, y)
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide()?;
    }
    Ok(())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub fn apply_runtime_settings(app: AppHandle) -> tauri::Result<()> {
    let config = read_config();
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_always_on_top(config.always_on_top);
    }
    Ok(())
}

/// Returns the primary monitor's work area (visible region, excludes taskbar).
/// Used by the wander logic to avoid walking under the taskbar or off-screen.
#[tauri::command]
pub fn get_primary_work_area() -> Option<(i32, i32, i32, i32)> {
    let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    unsafe {
        let ok = SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some(&mut rect as *mut _ as *mut _),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        );
        if ok.is_err() { return None; }
    }
    Some((rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top))
}

pub fn find_and_focus_claude_window() -> bool {
    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        if !IsWindowVisible(hwnd).as_bool() {
            return TRUE;
        }
        let len = GetWindowTextLengthW(hwnd);
        let mut title = vec![0u16; (len + 1) as usize];
        let read = GetWindowTextW(hwnd, &mut title);
        let title = String::from_utf16_lossy(&title[..read as usize]).to_lowercase();
        let mut class_buf = vec![0u16; 256];
        let class_len = GetClassNameW(hwnd, &mut class_buf);
        let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]).to_lowercase();
        let matches = title.contains("claude code")
            || class_name.contains("cascadia_hosting_window_class")
            || class_name.contains("consolewindowclass")
            || title.contains("visual studio code");
        if matches {
            let target = lparam.0 as *mut HWND;
            *target = hwnd;
            return FALSE;
        }
        TRUE
    }

    unsafe {
        let foreground = GetForegroundWindow();
        if !foreground.is_invalid() {
            let mut len_title = vec![0u16; 512];
            let read = GetWindowTextW(foreground, &mut len_title);
            let title = String::from_utf16_lossy(&len_title[..read as usize]).to_lowercase();
            if title.contains("claude code") {
                let _ = ShowWindow(foreground, SW_RESTORE);
                return SetForegroundWindow(foreground).as_bool();
            }
        }

        let mut found: HWND = HWND::default();
        let _ = EnumWindows(Some(enum_proc), LPARAM(&mut found as *mut HWND as isize));
        if !found.is_invalid() {
            let _ = ShowWindow(found, SW_RESTORE);
            return SetForegroundWindow(found).as_bool();
        }
        false
    }
}