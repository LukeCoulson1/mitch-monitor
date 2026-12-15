//! Fullscreen-game detection. Runs in the user's session (the service can't see the desktop)
//! and asks the service to start PresentMon for the game's process.

use serde::Deserialize;

#[derive(Clone, Debug, Deserialize)]
pub struct Rules {
    pub enabled: bool,
    pub allow: Vec<String>,
    pub deny: Vec<String>,
}

impl Default for Rules {
    fn default() -> Self {
        Rules { enabled: true, allow: vec![], deny: vec![] }
    }
}

/// Fullscreen apps that are not games.
pub const DENY: &[&str] = &[
    "explorer.exe", "mitch-monitor.exe", "mitch monitor.exe", "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe",
    "opera.exe", "opera_gx.exe", "vivaldi.exe", "vlc.exe", "mpc-hc64.exe", "mpc-be64.exe", "mpv.exe", "potplayermini64.exe",
    "applicationframehost.exe", "textinputhost.exe", "searchhost.exe", "searchapp.exe", "startmenuexperiencehost.exe",
    "shellexperiencehost.exe", "lockapp.exe", "powerpnt.exe", "discord.exe", "spotify.exe", "steamwebhelper.exe",
    "steam.exe", "obs64.exe", "code.exe", "windowsterminal.exe", "mstsc.exe", "parsecd.exe", "epicgameslauncher.exe",
    "battle.net.exe", "eadesktop.exe", "msedgewebview2.exe", "photos.exe", "microsoft.photos.exe", "netflix.exe",
    "taskmgr.exe", "screenclippinghost.exe", "snippingtool.exe", "nvidia app.exe", "radeonsoftware.exe",
];

#[derive(Debug, Clone)]
pub struct Foreground {
    pub pid: u32,
    pub exe: String,
    pub title: String,
    pub fullscreen: bool,
}

#[cfg(windows)]
mod imp {
    use super::Foreground;
    use windows_sys::Win32::Foundation::{CloseHandle, RECT, STILL_ACTIVE};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic,
    };

    pub fn foreground() -> Option<Foreground> {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() || hwnd == GetDesktopWindow() || hwnd == GetShellWindow() || IsIconic(hwnd) != 0 {
                return None;
            }
            let mut class = [0u16; 64];
            let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
            let class = String::from_utf16_lossy(&class[..n.max(0) as usize]);
            if class == "WorkerW" || class == "Progman" || class == "Shell_TrayWnd" {
                return None;
            }

            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 || pid == std::process::id() {
                return None;
            }

            let mut wr: RECT = std::mem::zeroed();
            GetWindowRect(hwnd, &mut wr);
            let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            let fullscreen = GetMonitorInfoW(mon, &mut mi) != 0
                && wr.left <= mi.rcMonitor.left
                && wr.top <= mi.rcMonitor.top
                && wr.right >= mi.rcMonitor.right
                && wr.bottom >= mi.rcMonitor.bottom;

            let mut title = [0u16; 256];
            let tn = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
            let title = String::from_utf16_lossy(&title[..tn.max(0) as usize]);

            Some(Foreground { pid, exe: exe_name(pid).unwrap_or_default(), title, fullscreen })
        }
    }

    /// Is the system mouse cursor visible right now? Most 3D games hide it during play and show
    /// it in menus and lobbies, which is how sessions tell gameplay from menu time.
    pub fn cursor_visible() -> Option<bool> {
        use windows_sys::Win32::UI::WindowsAndMessaging::{GetCursorInfo, CURSORINFO, CURSOR_SHOWING};
        unsafe {
            let mut ci: CURSORINFO = std::mem::zeroed();
            ci.cbSize = std::mem::size_of::<CURSORINFO>() as u32;
            if GetCursorInfo(&mut ci) == 0 {
                return None;
            }
            Some(ci.flags & CURSOR_SHOWING != 0 && !ci.hCursor.is_null())
        }
    }

    pub fn exe_name(pid: u32) -> Option<String> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) != 0;
            CloseHandle(h);
            if !ok {
                return None;
            }
            let path = String::from_utf16_lossy(&buf[..len as usize]);
            path.rsplit('\\').next().map(|s| s.to_string())
        }
    }

    pub fn alive(pid: u32) -> bool {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut code = 0u32;
            let ok = GetExitCodeProcess(h, &mut code) != 0;
            CloseHandle(h);
            ok && code == STILL_ACTIVE as u32
        }
    }
}

#[cfg(windows)]
pub use imp::{alive, cursor_visible, foreground};

#[cfg(not(windows))]
pub fn foreground() -> Option<Foreground> {
    None
}
#[cfg(not(windows))]
pub fn cursor_visible() -> Option<bool> {
    None
}
#[cfg(not(windows))]
pub fn alive(_pid: u32) -> bool {
    false
}

/// Decide whether the foreground app is a game.
pub fn is_game(fg: &Foreground, rules: &Rules) -> bool {
    let exe = fg.exe.to_lowercase();
    if exe.is_empty() {
        return false;
    }
    if rules.allow.iter().any(|a| a == &exe) {
        return true;
    }
    if rules.deny.iter().any(|d| d == &exe) || DENY.contains(&exe.as_str()) {
        return false;
    }
    fg.fullscreen
}

pub fn display_name(fg: &Foreground) -> String {
    let t = fg.title.trim();
    if !t.is_empty() && t.chars().count() <= 48 {
        t.to_string()
    } else {
        fg.exe.trim_end_matches(".exe").trim_end_matches(".EXE").to_string()
    }
}
