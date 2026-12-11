# Mitch Monitor

A glass-style hardware monitor for Windows gamers. It puts temperatures, voltages, clocks, FPS and latency on one dense screen, and records a recap of every game session.

![Windows](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-informational)

## Install

Download `MitchMonitor_x.y.z_x64-setup.exe` from [Releases](../../releases/latest) and run it.

- The installer is unsigned, so Windows SmartScreen may warn you. Click **More info → Run anyway**.
- It installs the [PawnIO](https://pawnio.eu) driver, which gives the app CPU and motherboard sensor access. It also registers a background service that runs only while the app is open.
- The app checks for new versions and offers to update itself.

## Features

- **Overview:** every important sensor with Now/Min/Max/Avg, in cards you can drag to rearrange. The lenses filter to Temps, Voltages, Clocks, FPS or Latency.
- **All sensors:** the full list with search. Choose which sensors appear on the Overview.
- **Game sessions:** fullscreen games are detected automatically. FPS, 1% and 0.1% lows, frametime and display latency come from [PresentMon](https://github.com/GameTechDev/PresentMon), plus a recap when you quit the game.
- **Mini widget:** an always-on-top glass pill or card for borderless games.
- **Alerts:** notifications for critical temperatures and WHEA hardware errors.

## How it's built

- `sensor-service/`: a .NET 9 Windows service built on [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor). It streams sensor readings as NDJSON over the named pipe `\\.\pipe\MitchMonitor`. The app starts it on demand, and it stops itself when no app is connected.
- `app/`: a [Tauri 2](https://tauri.app) + Svelte 5 desktop app.
- `scripts/build.ps1` builds the installer on Windows. It needs the .NET 9 SDK, Rust and Node 20+.
- To work on the UI on any OS: `cd app && npm install && npm run dev`, then open http://localhost:1420. It shows demo data.
