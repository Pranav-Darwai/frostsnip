use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::{ImageFormat, RgbaImage};
use serde::Serialize;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    ipc::Response,
    Manager, RunEvent, WindowEvent,
};
use xcap::Monitor;

static QUITTING: AtomicBool = AtomicBool::new(false);

const TRAY_ID: &str = "frostsnip";
const AUTOSTART_ARG: &str = "--autostart";

struct StartHidden(bool);

/// Keep the frostSnip window out of screen captures, including its own snips.
#[cfg(windows)]
fn exclude_window_from_capture(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    #[link(name = "user32")]
    extern "system" {
        fn SetWindowDisplayAffinity(hwnd: isize, affinity: u32) -> i32;
    }
    const WDA_EXCLUDEFROMCAPTURE: u32 = 0x0000_0011;
    unsafe {
        SetWindowDisplayAffinity(hwnd.0 as isize, WDA_EXCLUDEFROMCAPTURE);
    }
}

#[cfg(not(windows))]
fn exclude_window_from_capture(_window: &tauri::WebviewWindow) {}

struct CaptureStore(Mutex<Option<Vec<u8>>>);

#[derive(Serialize)]
struct CaptureResult {
    width: u32,
    height: u32,
    /// Monitor origin in physical pixels
    origin_x: i32,
    origin_y: i32,
    scale_factor: f64,
}

#[cfg(windows)]
fn cursor_pos() -> (i32, i32) {
    #[link(name = "user32")]
    extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
    }
    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }
    let mut pt = Point { x: 0, y: 0 };
    unsafe {
        GetCursorPos(&mut pt);
    }
    (pt.x, pt.y)
}

#[cfg(not(windows))]
fn cursor_pos() -> (i32, i32) {
    (0, 0)
}

fn monitor_containing(x: i32, y: i32, monitors: &[Monitor]) -> Option<&Monitor> {
    monitors.iter().find(|m| {
        let left = m.x();
        let top = m.y();
        let right = left + m.width() as i32;
        let bottom = top + m.height() as i32;
        x >= left && x < right && y >= top && y < bottom
    })
}

fn pick_monitor(
    monitors: &[Monitor],
    cursor_x: Option<i32>,
    cursor_y: Option<i32>,
) -> Option<&Monitor> {
    let (cx, cy) = match (cursor_x, cursor_y) {
        (Some(x), Some(y)) => (x, y),
        _ => cursor_pos(),
    };
    if let Some(m) = monitor_containing(cx, cy, monitors) {
        return Some(m);
    }
    monitors
        .iter()
        .find(|m| m.is_primary())
        .or_else(|| monitors.first())
}

fn capture_png(
    cursor_x: Option<i32>,
    cursor_y: Option<i32>,
) -> Result<(Vec<u8>, CaptureResult), String> {
    let monitors = Monitor::all().map_err(|e| e.to_string())?;
    if monitors.is_empty() {
        return Err("No monitor found".to_string());
    }

    let monitor = pick_monitor(&monitors, cursor_x, cursor_y)
        .ok_or_else(|| "No monitor found".to_string())?;

    let scale_factor = f64::from(monitor.scale_factor());
    let origin_x = monitor.x();
    let origin_y = monitor.y();
    let image = monitor.capture_image().map_err(|e| e.to_string())?;
    let width = image.width();
    let height = image.height();
    if width == 0 || height == 0 {
        return Err("Captured an empty screen".to_string());
    }

    let rgba: RgbaImage = RgbaImage::from_raw(width, height, image.into_raw())
        .ok_or_else(|| "bad image buffer".to_string())?;

    let mut png_bytes: Vec<u8> = Vec::new();
    rgba
        .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .map_err(|e| e.to_string())?;

    Ok((
        png_bytes,
        CaptureResult {
            width,
            height,
            origin_x,
            origin_y,
            scale_factor,
        },
    ))
}

/// Capture only the monitor under the cursor (like Win+Shift+S on that display).
/// PNG bytes stay in native memory until the frontend reads them, so the IPC
/// payload is not expanded into a large base64 string.
#[tauri::command]
async fn capture_fullscreen(
    state: tauri::State<'_, CaptureStore>,
    cursor_x: Option<i32>,
    cursor_y: Option<i32>,
) -> Result<CaptureResult, String> {
    let (png_bytes, meta) = tauri::async_runtime::spawn_blocking(move || capture_png(cursor_x, cursor_y))
        .await
        .map_err(|e| format!("Capture task failed: {e}"))??;
    let mut slot = state.0.lock().unwrap_or_else(|p| p.into_inner());
    *slot = Some(png_bytes);
    Ok(meta)
}

#[tauri::command]
fn take_capture_png(state: tauri::State<'_, CaptureStore>) -> Result<Response, String> {
    let mut slot = state.0.lock().unwrap_or_else(|p| p.into_inner());
    let bytes = slot.take().ok_or_else(|| "No capture is ready".to_string())?;
    Ok(Response::new(bytes))
}

/// Write a PNG from a base64 payload to a user-chosen path (Save dialog).
#[tauri::command]
fn save_png_bytes(path: String, png_base64: String) -> Result<(), String> {
    if path.is_empty() || path.contains('\0') {
        return Err("Invalid save path".into());
    }
    let target = PathBuf::from(&path);
    if !target.is_absolute() {
        return Err("Save path must be absolute".into());
    }
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if ext != "png" {
        return Err("Only .png saves are allowed".into());
    }
    // Reject oversized payloads (50 MiB decoded upper bound).
    let approx_bytes = png_base64.len().saturating_mul(3) / 4;
    if approx_bytes > 50 * 1024 * 1024 {
        return Err("PNG payload too large".into());
    }
    let bytes = STANDARD
        .decode(png_base64.trim())
        .map_err(|e| format!("Invalid PNG data: {e}"))?;
    if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Payload is not a PNG file".into());
    }
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    std::fs::write(&target, bytes).map_err(|e| e.to_string())
}

fn focus_main(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn fire_capture(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.eval("window.dispatchEvent(new Event('snapshort-capture'))");
    }
}

/// Windows remembers every tray registration under Control Panel\NotifyIconSettings.
/// Older builds registered two icons (config tray + code tray), and each new uID
/// left another entry. The "Show icons" / notification-area list then shows
/// frostSnip twice. Drop those history rows before the single live icon is added.
#[cfg(windows)]
fn clear_notify_icon_history() {
    use winreg::enums::*;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let Ok(key) = hkcu.open_subkey_with_flags(
        r"Control Panel\NotifyIconSettings",
        KEY_READ | KEY_WRITE,
    ) else {
        return;
    };

    let mut stale = Vec::new();
    for name in key.enum_keys().flatten() {
        let Ok(sub) = key.open_subkey(&name) else {
            continue;
        };
        let Ok(path) = sub.get_value::<String, _>("ExecutablePath") else {
            continue;
        };
        let lower = path.replace('/', "\\").to_ascii_lowercase();
        if lower.ends_with("\\frostsnip.exe") {
            stale.push(name);
        }
    }

    for name in stale {
        let _ = key.delete_subkey_all(&name);
    }
}

#[cfg(not(windows))]
fn clear_notify_icon_history() {}

/// Run the tray history cleanup only once per install. Deleting the live entry on
/// every launch would also forget the user's "always show this icon" choice.
fn clear_notify_icon_history_once(app: &tauri::AppHandle) {
    let Ok(dir) = app.path().app_local_data_dir() else {
        return;
    };
    let marker = dir.join("tray-history-cleared");
    if marker.exists() {
        return;
    }
    clear_notify_icon_history();
    if std::fs::create_dir_all(&dir).is_ok() {
        let _ = std::fs::write(&marker, b"1");
    }
}

#[tauri::command]
fn set_tray_hotkey(app: tauri::AppHandle, label: String) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let tooltip = if label.is_empty() {
        "frostSnip".to_string()
    } else {
        format!("frostSnip - {label}")
    };
    tray.set_tooltip(Some(tooltip)).map_err(|e| e.to_string())
}

#[tauri::command]
fn start_hidden(state: tauri::State<'_, StartHidden>) -> bool {
    state.0
}

#[derive(Serialize)]
struct AutostartState {
    /// The app can switch autostart itself (unpackaged installs).
    supported: bool,
    enabled: bool,
    /// Store (MSIX) install: autostart is the package StartupTask, toggled in Windows Settings.
    packaged: bool,
}

#[cfg(windows)]
fn is_packaged() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
    }
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    let mut len: u32 = 0;
    let rc = unsafe { GetCurrentPackageFullName(&mut len, std::ptr::null_mut()) };
    rc != APPMODEL_ERROR_NO_PACKAGE
}

/// Store installs start at login through the package StartupTask, which cannot pass `--autostart`.
#[cfg(windows)]
fn launched_by_startup_task() -> bool {
    use windows::ApplicationModel::{Activation::ActivationKind, AppInstance};
    is_packaged()
        && AppInstance::GetActivatedEventArgs()
            .and_then(|args| args.Kind())
            .is_ok_and(|kind| kind == ActivationKind::StartupTask)
}

#[cfg(not(windows))]
fn launched_by_startup_task() -> bool {
    false
}

#[cfg(windows)]
mod autostart {
    use winreg::enums::*;
    use winreg::RegKey;

    const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const VALUE: &str = "frostSnip";

    fn command() -> Result<String, String> {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        Ok(format!("\"{}\" {}", exe.display(), super::AUTOSTART_ARG))
    }

    pub fn enabled() -> bool {
        let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(RUN_KEY) else {
            return false;
        };
        match (key.get_value::<String, _>(VALUE), command()) {
            (Ok(current), Ok(expected)) => current.eq_ignore_ascii_case(&expected),
            _ => false,
        }
    }

    pub fn set(enabled: bool) -> Result<(), String> {
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
            .create_subkey(RUN_KEY)
            .map_err(|e| e.to_string())?;
        if enabled {
            key.set_value(VALUE, &command()?).map_err(|e| e.to_string())
        } else {
            match key.delete_value(VALUE) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
                _ => Ok(()),
            }
        }
    }
}

#[cfg(windows)]
fn autostart_state() -> AutostartState {
    if is_packaged() {
        return AutostartState {
            supported: false,
            enabled: false,
            packaged: true,
        };
    }
    AutostartState {
        supported: true,
        enabled: autostart::enabled(),
        packaged: false,
    }
}

#[cfg(not(windows))]
fn autostart_state() -> AutostartState {
    AutostartState {
        supported: false,
        enabled: false,
        packaged: false,
    }
}

#[tauri::command]
fn get_autostart() -> AutostartState {
    autostart_state()
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<AutostartState, String> {
    let state = autostart_state();
    if !state.supported {
        return Err("Start with Windows is managed in Windows Settings for this install".into());
    }
    #[cfg(windows)]
    autostart::set(enabled)?;
    #[cfg(not(windows))]
    let _ = enabled;
    Ok(autostart_state())
}

fn quit_app(app: &tauri::AppHandle) {
    QUITTING.store(true, Ordering::SeqCst);
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let launched_at_login =
        std::env::args().any(|a| a == AUTOSTART_ARG) || launched_by_startup_task();
    tauri::Builder::default()
        .manage(CaptureStore(Mutex::new(None)))
        .manage(StartHidden(launched_at_login))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main(app);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    use tauri_plugin_global_shortcut::ShortcutState;
                    if event.state == ShortcutState::Pressed {
                        fire_capture(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            #[cfg(desktop)]
            {
                use tauri_plugin_global_shortcut::{
                    Code, GlobalShortcutExt, Modifiers, Shortcut,
                };
                // Same idea as Win+Shift+S, but Ctrl+Shift+F for frostSnip
                let primary = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyF);
                if let Err(err) = app.global_shortcut().register(primary) {
                    eprintln!("[frostsnip] Ctrl+Shift+F unavailable ({err})");
                    // Fallbacks if another app owns Ctrl+Shift+F (e.g. IDE Find in Files)
                    let fallbacks = [
                        Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyF),
                        Shortcut::new(
                            Some(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SHIFT),
                            Code::KeyF,
                        ),
                    ];
                    for fb in fallbacks {
                        if app.global_shortcut().register(fb).is_ok() {
                            eprintln!("[frostsnip] registered fallback hotkey");
                            break;
                        }
                    }
                } else {
                    eprintln!("[frostsnip] Ctrl+Shift+F registered");
                }
            }

            let show = MenuItem::with_id(app, "capture", "New Capture", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            clear_notify_icon_history_once(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                exclude_window_from_capture(&window);
                if launched_at_login {
                    let _ = window.hide();
                }
            }

            // One tray only (do not also set app.trayIcon in tauri.conf.json).
            let mut builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip("frostSnip - Ctrl+Shift+F")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "quit" => {
                        // Force a real exit so Windows removes the tray icon.
                        quit_app(app);
                    }
                    "capture" => {
                        fire_capture(app);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
            match builder.build(app) {
                Ok(tray) => {
                    // Keep the handle alive for the process lifetime.
                    app.manage(tray);
                }
                Err(err) => {
                    eprintln!("[frostsnip] tray unavailable ({err})");
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Closing the editor or settings window must hide to tray.
                // Destroying the only window leaves a dead process that looks crashed.
                if !QUITTING.load(Ordering::SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            capture_fullscreen,
            take_capture_png,
            save_png_bytes,
            set_tray_hotkey,
            start_hidden,
            get_autostart,
            set_autostart
        ])
        .build(tauri::generate_context!())
        .expect("error while building frostSnip")
        .run(|app, event| {
            if let RunEvent::ExitRequested { api, code, .. } = &event {
                // Closing the window should hide to tray, not quit.
                // Quitting via tray menu uses exit(0) and code is Some(0).
                if code.is_none() && !QUITTING.load(Ordering::SeqCst) {
                    api.prevent_exit();
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.hide();
                    }
                }
            }
            if let RunEvent::Exit = &event {
                // Dropping the tray here removes the Windows icon before process teardown.
                let _ = app.remove_tray_by_id(TRAY_ID);
            }
        });
}
