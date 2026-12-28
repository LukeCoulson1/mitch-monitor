mod game;
mod pipe;

use serde_json::json;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

struct AppState {
    pipe: pipe::PipeHandle,
    rules: Arc<Mutex<game::Rules>>,
    close_to_tray: Arc<AtomicBool>,
    widget_click_through: AtomicBool,
}

// ---------- service ----------

#[tauri::command]
fn snapshot(state: State<AppState>) -> pipe::Snapshot {
    state.pipe.snap.lock().unwrap().clone()
}

#[tauri::command]
fn send_command(state: State<AppState>, line: String) -> Result<(), String> {
    // only forward well-formed, small JSON objects
    if line.len() > 4000 || serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(&line).is_err() {
        return Err("bad command".into());
    }
    state.pipe.send(line);
    Ok(())
}

// ---------- sessions (one JSON file per session under %APPDATA%) ----------

fn sessions_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("sessions");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn check_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("bad session id".into());
    }
    Ok(())
}

#[tauri::command]
fn save_session(app: AppHandle, id: String, summary: String, data: String) -> Result<bool, String> {
    check_id(&id)?;
    let d = sessions_dir(&app)?;
    write_atomic(&d.join(format!("{id}.json")), &data)?;
    write_atomic(&d.join(format!("{id}.summary")), &summary)?;
    Ok(true)
}

/// Save sessions to a file Mitch picks (USB stick, cloud drive...). Returns the path, or None if he cancelled.
/// Async so the Save dialog doesn't block the main thread.
#[tauri::command]
async fn export_sessions(app: AppHandle, window: tauri::Window, ids: Vec<String>, file_name: String) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let d = sessions_dir(&app)?;
    let mut sessions = Vec::new();
    for id in &ids {
        check_id(id)?;
        let text = std::fs::read_to_string(d.join(format!("{id}.json"))).unwrap_or_default();
        // skip a damaged file rather than writing a file that can't be read back
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
            sessions.push(v);
        }
    }
    if sessions.is_empty() {
        return Err("Those sessions couldn't be read.".into());
    }
    let Some(picked) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title("Save game sessions")
        .set_file_name(&file_name)
        .add_filter("Mitch Monitor sessions", &["mmsession"])
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let body = json!({ "format": "mitch-monitor-sessions", "version": 1, "sessions": sessions }).to_string();
    std::fs::write(&path, body).map_err(|e| e.to_string())?;
    Ok(Some(path.display().to_string()))
}

/// Write to a temp file, then rename over the target: a crash mid-save leaves the old file, not half a file.
fn write_atomic(path: &std::path::Path, text: &str) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_sessions(app: AppHandle) -> Result<Vec<String>, String> {
    let d = sessions_dir(&app)?;
    let mut out = vec![];
    for e in std::fs::read_dir(d).map_err(|e| e.to_string())?.flatten() {
        let p = e.path();
        if p.extension().and_then(|x| x.to_str()) == Some("summary") {
            if let Ok(s) = std::fs::read_to_string(&p) {
                out.push(s);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
fn load_session(app: AppHandle, id: String) -> Result<Option<String>, String> {
    check_id(&id)?;
    Ok(std::fs::read_to_string(sessions_dir(&app)?.join(format!("{id}.json"))).ok())
}

#[tauri::command]
fn delete_session(app: AppHandle, id: String) -> Result<(), String> {
    check_id(&id)?;
    let d = sessions_dir(&app)?;
    let _ = std::fs::remove_file(d.join(format!("{id}.json")));
    let _ = std::fs::remove_file(d.join(format!("{id}.summary")));
    Ok(())
}

#[tauri::command]
fn open_data_folder(app: AppHandle) -> Result<(), String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    std::process::Command::new("explorer").arg(&d).spawn().map_err(|e| e.to_string())?;
    // the service's log lives in ProgramData
    if let Ok(pd) = std::env::var("ProgramData") {
        let log = PathBuf::from(pd).join("MitchMonitor");
        if log.exists() {
            let _ = std::process::Command::new("explorer").arg(log).spawn();
        }
    }
    Ok(())
}

/// Last `lines` lines of the sensor service's log (in ProgramData), for the diagnostics report.
#[tauri::command]
fn service_log_tail(lines: usize) -> String {
    let Ok(pd) = std::env::var("ProgramData") else { return String::new() };
    let text = std::fs::read_to_string(PathBuf::from(pd).join("MitchMonitor").join("service.log")).unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

/// Save a diagnostics report to the Desktop (or the data folder) and show it in Explorer. Returns the path.
#[tauri::command]
fn save_diagnostics(app: AppHandle, name: String, text: String) -> Result<String, String> {
    if name.contains(['/', '\\', ':']) || !name.ends_with(".txt") {
        return Err("bad file name".into());
    }
    let dir = app.path().desktop_dir().or_else(|_| app.path().app_data_dir()).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(name);
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    let _ = std::process::Command::new("explorer").arg(format!("/select,{}", path.display())).spawn();
    Ok(path.display().to_string())
}

// ---------- settings pushed from the UI ----------

#[tauri::command]
fn set_game_rules(state: State<AppState>, enabled: bool, allow: Vec<String>, deny: Vec<String>) {
    let lower = |v: Vec<String>| v.into_iter().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()).collect();
    *state.rules.lock().unwrap() = game::Rules { enabled, allow: lower(allow), deny: lower(deny) };
}

#[tauri::command]
fn set_close_to_tray(state: State<AppState>, enabled: bool) {
    state.close_to_tray.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn set_widget(app: AppHandle, state: State<AppState>, enabled: bool, click_through: bool) -> Result<(), String> {
    state.widget_click_through.store(click_through, Ordering::Relaxed);
    let existing = app.get_webview_window("widget");
    match (enabled, existing) {
        (false, Some(w)) => w.close().map_err(|e| e.to_string())?,
        (true, Some(w)) => w.set_ignore_cursor_events(click_through).map_err(|e| e.to_string())?,
        (true, None) => {
            let w = WebviewWindowBuilder::new(&app, "widget", WebviewUrl::App("index.html?view=widget".into()))
                .title("Mitch Monitor widget")
                .inner_size(560.0, 60.0)
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .focused(false)
                .build()
                .map_err(|e| e.to_string())?;
            if let Some((x, y)) = load_widget_pos(&app) {
                let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
            } else if let Ok(Some(m)) = w.primary_monitor() {
                let _ = w.set_position(tauri::PhysicalPosition::new(m.position().x + 24, m.position().y + 24));
            }
            let _ = w.set_ignore_cursor_events(click_through);
            let a2 = app.clone();
            w.on_window_event(move |e| {
                if let WindowEvent::Moved(p) = e {
                    save_widget_pos(&a2, p.x, p.y);
                }
            });
        }
        (false, None) => {}
    }
    Ok(())
}

fn widget_pos_file(app: &AppHandle) -> Option<PathBuf> {
    let d = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&d);
    Some(d.join("widget.json"))
}
fn load_widget_pos(app: &AppHandle) -> Option<(i32, i32)> {
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(widget_pos_file(app)?).ok()?).ok()?;
    Some((v["x"].as_i64()? as i32, v["y"].as_i64()? as i32))
}
fn save_widget_pos(app: &AppHandle, x: i32, y: i32) {
    if let Some(f) = widget_pos_file(app) {
        let _ = std::fs::write(f, json!({ "x": x, "y": y }).to_string());
    }
}

// ---------- game detection ----------

fn start_game_watch(app: AppHandle) {
    std::thread::spawn(move || {
        let mut watching: Option<u32> = None;
        let mut n: u64 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            n += 1;
            let state = app.state::<AppState>();
            let fg = game::foreground();
            // once a second while a game is watched: is it in front, and is the cursor showing?
            if let Some(pid) = watching {
                let _ = app.emit(
                    "mm-focus",
                    json!({ "pid": pid, "fg": fg.as_ref().map(|f| f.pid == pid).unwrap_or(false), "cursor": game::cursor_visible() }),
                );
            }
            if n % 2 != 0 {
                continue;
            }
            let rules = state.rules.lock().unwrap().clone();
            if !rules.enabled {
                if watching.take().is_some() {
                    state.pipe.send(json!({ "cmd": "unwatch" }).to_string());
                }
                continue;
            }
            if let Some(pid) = watching {
                if !game::alive(pid) {
                    watching = None;
                    state.pipe.send(json!({ "cmd": "unwatch" }).to_string());
                }
            }
            if let Some(fg) = fg {
                if Some(fg.pid) != watching && game::is_game(&fg, &rules) {
                    watching = Some(fg.pid);
                    let name = game::display_name(&fg);
                    state.pipe.send(json!({ "cmd": "watch", "pid": fg.pid, "name": name }).to_string());
                }
            }
        }
    });
}

// ---------- windows & tray ----------

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .setup(|app| {
            let handle = app.handle().clone();
            let close_to_tray = Arc::new(AtomicBool::new(true));
            app.manage(AppState {
                pipe: pipe::start(handle.clone()),
                rules: Arc::new(Mutex::new(game::Rules::default())),
                close_to_tray: close_to_tray.clone(),
                widget_click_through: AtomicBool::new(false),
            });
            start_game_watch(handle.clone());

            let open = MenuItem::with_id(app, "open", "Open Mitch Monitor", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &sep, &quit])?;
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Mitch Monitor")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            let main = app.get_webview_window("main").expect("main window");
            let c2 = close_to_tray.clone();
            let w2 = main.clone();
            main.on_window_event(move |e| {
                if let WindowEvent::CloseRequested { api, .. } = e {
                    if c2.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = w2.hide();
                    }
                }
            });
            if !std::env::args().any(|a| a == "--minimized") {
                let _ = main.show();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            send_command,
            save_session,
            export_sessions,
            list_sessions,
            load_session,
            delete_session,
            open_data_folder,
            service_log_tail,
            save_diagnostics,
            set_game_rules,
            set_close_to_tray,
            set_widget
        ])
        .build(tauri::generate_context!())
        .expect("error while building Mitch Monitor")
        .run(|app, e| {
            // keep running in the tray when the last window is hidden/closed
            if let tauri::RunEvent::ExitRequested { api, code, .. } = e {
                if code.is_none() && app.state::<AppState>().close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_exit();
                }
            }
        });
}
