//! Client for the sensor service's named pipe (\\.\pipe\MitchMonitor).
//! Every NDJSON line is forwarded to all windows as the `mm-line` event; the latest
//! hello/inventory lines are cached so a window that opens later can catch up.

use serde::Serialize;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

#[derive(Clone, Serialize, Default)]
pub struct Snapshot {
    pub connected: bool,
    pub error: Option<String>,
    pub hello: Option<String>,
    pub inventory: Option<String>,
}

#[derive(Clone, Serialize)]
struct Status {
    connected: bool,
    error: Option<String>,
}

pub struct PipeHandle {
    tx: mpsc::UnboundedSender<String>,
    pub snap: Arc<Mutex<Snapshot>>,
}

impl PipeHandle {
    pub fn send(&self, line: String) {
        let _ = self.tx.send(line);
    }
}

fn set_status(app: &AppHandle, snap: &Arc<Mutex<Snapshot>>, connected: bool, error: Option<String>) {
    let changed = {
        let mut s = snap.lock().unwrap();
        let changed = s.connected != connected || s.error != error;
        s.connected = connected;
        s.error = error.clone();
        changed
    };
    if changed {
        let _ = app.emit("mm-status", Status { connected, error });
    }
}

#[cfg(windows)]
pub fn start(app: AppHandle) -> PipeHandle {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    use tokio::net::windows::named_pipe::ClientOptions;

    const PIPE: &str = r"\\.\pipe\MitchMonitor";
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let snap = Arc::new(Mutex::new(Snapshot::default()));
    let s2 = snap.clone();

    tauri::async_runtime::spawn(async move {
        let mut last_start: Option<std::time::Instant> = None;
        loop {
            match ClientOptions::new().open(PIPE) {
                Ok(client) => {
                    set_status(&app, &s2, true, None);
                    let (r, mut w) = tokio::io::split(client);
                    let mut lines = BufReader::new(r).lines();
                    // drop commands queued while disconnected; the UI re-sends its settings on connect
                    while rx.try_recv().is_ok() {}
                    loop {
                        tokio::select! {
                            line = lines.next_line() => match line {
                                Ok(Some(l)) => {
                                    if l.starts_with("{\"type\":\"hello\"") {
                                        s2.lock().unwrap().hello = Some(l.clone());
                                    } else if l.starts_with("{\"type\":\"inventory\"") {
                                        s2.lock().unwrap().inventory = Some(l.clone());
                                    }
                                    let _ = app.emit("mm-line", l);
                                }
                                _ => break,
                            },
                            Some(cmd) = rx.recv() => {
                                if w.write_all(format!("{cmd}\n").as_bytes()).await.is_err() { break; }
                            }
                        }
                    }
                    set_status(&app, &s2, false, Some("connection lost".into()));
                }
                Err(e) => {
                    // The service runs only while the app is open: start it on demand.
                    if e.raw_os_error() == Some(2) && last_start.map_or(true, |t: std::time::Instant| t.elapsed().as_secs() >= 10) {
                        last_start = Some(std::time::Instant::now());
                        match start_service() {
                            Ok(()) => {
                                set_status(&app, &s2, false, Some("starting".into()));
                                tokio::time::sleep(std::time::Duration::from_millis(700)).await;
                                continue;
                            }
                            Err(err) => {
                                set_status(&app, &s2, false, Some(err));
                                tokio::time::sleep(std::time::Duration::from_secs(2)).await;
                                continue;
                            }
                        }
                    }
                    if last_start.map_or(false, |t| t.elapsed().as_secs() < 15) {
                        // still starting up (hardware detection takes a few seconds)
                        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
                        continue;
                    }
                    let msg = match e.raw_os_error() {
                        Some(2) => "service not running".to_string(),
                        Some(5) => "access denied".to_string(),
                        Some(231) => "service busy".to_string(),
                        _ => e.to_string(),
                    };
                    set_status(&app, &s2, false, Some(msg));
                }
            }
            tokio::time::sleep(std::time::Duration::from_secs(2)).await;
        }
    });

    PipeHandle { tx, snap }
}

/// Ask Windows to start the sensor service. The installer lets normal users start (not stop
/// or change) this one service, so no admin prompt is needed.
#[cfg(windows)]
fn start_service() -> Result<(), String> {
    use windows_sys::Win32::System::Services::{
        CloseServiceHandle, OpenSCManagerW, OpenServiceW, StartServiceW, SC_MANAGER_CONNECT, SERVICE_START,
    };
    let name: Vec<u16> = "MitchMonitorSensors\0".encode_utf16().collect();
    unsafe {
        let scm = OpenSCManagerW(std::ptr::null(), std::ptr::null(), SC_MANAGER_CONNECT);
        if scm.is_null() {
            return Err("can't reach the Windows service manager".into());
        }
        let svc = OpenServiceW(scm, name.as_ptr(), SERVICE_START);
        if svc.is_null() {
            let code = std::io::Error::last_os_error().raw_os_error();
            CloseServiceHandle(scm);
            return Err(match code {
                Some(1060) => "sensor service not installed".into(),
                Some(5) => "not allowed to start the sensor service".into(),
                _ => "can't open the sensor service".into(),
            });
        }
        let ok = StartServiceW(svc, 0, std::ptr::null()) != 0;
        let code = std::io::Error::last_os_error().raw_os_error();
        CloseServiceHandle(svc);
        CloseServiceHandle(scm);
        // 1056 = already running (e.g. still starting up)
        if ok || code == Some(1056) { Ok(()) } else { Err(format!("couldn't start the sensor service ({})", code.unwrap_or(0))) }
    }
}

#[cfg(not(windows))]
pub fn start(app: AppHandle) -> PipeHandle {
    let (tx, _rx) = mpsc::unbounded_channel::<String>();
    let snap = Arc::new(Mutex::new(Snapshot::default()));
    set_status(&app, &snap, false, Some("Mitch Monitor's sensor service runs on Windows only".into()));
    PipeHandle { tx, snap }
}
