**New in 0.1.7**
- **Save sessions to a file.** Open a recap and click **Save to file…**, or on Game sessions click **Save sessions…** and pick as many as you like (or **Select all**). Keep the file on a USB stick or a cloud drive. After a reinstall or a reformat, click **Import…** to bring the sessions back, then compare them with your new setup.

**New in 0.1.6**
- **Compare sessions.** On Game sessions, click **Compare sessions** and pick two, or open a recap and click **Compare with…**. You get FPS, 1% and 0.1% lows, stutters per hour, temperatures, power and FPS per watt side by side, with the change in green or red. It works across hardware, so you can see how the same game ran on your old setup. Each session now also shows which CPU and GPU it was recorded on.
- **Diagnostics report.** If something looks wrong, go to Settings → Diagnostics → **Save report to Desktop** and send the file to Luke. It includes your hardware and sensor readings, settings, recent errors and the sensor service log.
- **Sessions are saved safely.** A crash or power cut while a session is being saved no longer leaves a broken file, and one damaged file can no longer hide your other sessions.

**New in 0.1.5**
- **The side tabs work again with RTX 50 cards.** Two of the card's sensors shared an ID, which stopped the All sensors page from opening and could stop the side tabs from switching. If a page ever fails to show again, you'll see a note on that page and the other tabs keep working.
- **Swapped hardware keeps your layout.** A new CPU or GPU now takes the place of the old one on the Overview, instead of going to the bottom of a column.

**New in 0.1.4**
- **Vcore now shows on Ryzen 7000/9000.** These CPUs don't report their own core voltage to the sensor library, so the CPU card was missing Vcore. It now shows the motherboard's Vcore reading at the top of the CPU card's Voltages (and in the Voltages view), and session recaps track its min/max.

**New in 0.1.3**
- **Build your own cards.** Click **+ New card** on the Overview, then drag sensors into it from the list, or from any card. Drag rows to reorder them, drag one off a card to remove it, and double-click a label to rename it. Your cards keep their place when you rearrange the rest.
- **FPS stats now count gameplay only.** Session average FPS, the 1% and 0.1% lows, and the recap averages leave out time in menus, lobbies, loading screens and alt-tab. The Now Playing strip shows when time isn't being counted. In a recap, the timeline under the FPS chart shows what was left out. Click any stretch to count it in or out. In games that always show the mouse cursor, a stretch at the start or end with a clearly different frame rate is marked in yellow as "probably a lobby". It stays counted until you click it out.

Mitch Monitor: a glass-style hardware monitor for Windows gamers.

**Install:** run `MitchMonitor_x64-setup.exe` and accept the admin prompt. The installer is unsigned, so if Windows SmartScreen warns you, click *More info → Run anyway*. Once installed, the app checks for updates by itself.

**Highlights**
- Dense Overview with Now/Min/Max/Avg for every key sensor: CPU per-core clocks and temperatures, Vcore/SoC, FCLK/UCLK/MCLK, GPU hot spot and memory junction, DIMM temperatures, motherboard rails and fans, and drives. Drag cards to rearrange them, or build your own.
- Automatic game sessions with FPS, 1% and 0.1% lows, frametime and display latency, plus a recap afterwards.
- Mini widget, alerts, and ping/jitter/packet-loss readings.
- Pure-black OLED-friendly look.
- The background service runs only while the app is open, and leaves idle hard drives alone so they can spin down.
