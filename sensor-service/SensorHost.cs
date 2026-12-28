using System.Diagnostics;
using System.Text;
using System.Text.Json;
using LibreHardwareMonitor.Hardware;
using Microsoft.Win32;

namespace MitchMonitor.SensorService;

/// <summary>
/// Owns LibreHardwareMonitor. A single background thread updates every sensor each interval and
/// raises <see cref="Line"/> with NDJSON messages: "inventory" whenever the sensor set changes,
/// then "tick" every interval.
/// </summary>
public sealed class SensorHost : IDisposable
{
    public static readonly string Version = typeof(SensorHost).Assembly.GetName().Version is { } v ? $"{v.Major}.{v.Minor}.{v.Build}" : "0.0.0";

    /// <summary>Raised once when no app has been connected for <see cref="IdleExit"/>; the service then shuts down.</summary>
    public event Action? IdleTimeout;
    public static readonly TimeSpan IdleExit = TimeSpan.FromSeconds(20);

    readonly Computer _computer = new()
    {
        IsCpuEnabled = true,
        IsGpuEnabled = true,
        IsMemoryEnabled = true,
        IsMotherboardEnabled = true,
        IsControllerEnabled = true,
        IsStorageEnabled = true,
        IsNetworkEnabled = true,
        IsPsuEnabled = true,
        IsPowerMonitorEnabled = true,
        IsBatteryEnabled = false,
    };

    public readonly SystemExtras Extras = new();
    public readonly GameCapture Game = new();

    readonly object _startGate = new();
    Thread? _thread;
    volatile bool _stop;
    volatile int _intervalMs = 1000;
    string _signature = "";
    volatile string? _inventoryLine;
    List<(IHardware Hw, string? Parent)> _hardware = new();

    /// <summary>Raised on the sensor thread for every outgoing NDJSON line.</summary>
    public event Action<string>? Line;

    public string? InventoryLine => _inventoryLine;

    public string HelloLine
    {
        get
        {
            using var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms))
            {
                w.WriteStartObject();
                w.WriteString("type", "hello");
                w.WriteString("version", Version);
                w.WriteBoolean("pawnio", PawnIoInstalled());
                w.WriteBoolean("admin", Environment.IsPrivilegedProcess);
                w.WriteNumber("intervalMs", _intervalMs);
                w.WriteEndObject();
            }
            return Encoding.UTF8.GetString(ms.ToArray());
        }
    }

    public void Start()
    {
        lock (_startGate)
        {
            if (_thread != null) return;
            _thread = new Thread(Loop) { IsBackground = true, Name = "sensors" };
            _thread.Start();
        }
    }

    public static bool PawnIoInstalled()
    {
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\PawnIO");
            return k != null;
        }
        catch { return false; }
    }

    /// <summary>Open the hardware and run one or more update passes without the thread (used by --probe).</summary>
    public void OpenForProbe()
    {
        _computer.Open();
        Extras.Start();
    }

    public void UpdateOnce() => CollectAndEmit(emit: false);

    public string BuildInventoryLine() => Protocol.Inventory(_hardware, Extras, Game);
    public string BuildTickLine() => Protocol.Tick(_hardware, Extras, Game);
    public string Report() { try { return _computer.GetReport(); } catch (Exception e) { return e.ToString(); } }

    void Loop()
    {
        try
        {
            Log.Info($"Mitch Monitor sensor service {Version} starting (PawnIO installed: {PawnIoInstalled()})");
            DiskGuard.Configure();
            // LHM 0.9.7 defaults to its new HAWK driver; we install and use PawnIO.
            LibreHardwareMonitor.KernelDriver.HardwareDriver.Kind = LibreHardwareMonitor.KernelDriver.HardwareDriverKind.PawnIo;
            _computer.Open();
        }
        catch (Exception e) { Log.Error("Computer.Open failed", e); }

        Extras.Start();

        bool idle = false;
        var idleSince = DateTime.UtcNow;
        bool exitRaised = false;
        while (!_stop)
        {
            // Nobody listening (app closed): don't touch the hardware at all, and
            // shut the service down if the app doesn't come back soon.
            if (Line == null)
            {
                if (!idle)
                {
                    idle = true;
                    idleSince = DateTime.UtcNow;
                    Extras.Paused = true;
                    Game.Stop();
                    Log.Info("no app connected: polling paused");
                }
                if (!exitRaised && IdleTimeout != null && DateTime.UtcNow - idleSince > IdleExit)
                {
                    exitRaised = true;
                    Log.Info("no app connected for 20 s: stopping");
                    IdleTimeout.Invoke();
                }
                Thread.Sleep(250);
                continue;
            }
            if (idle)
            {
                idle = false;
                Extras.Paused = false;
                Log.Info("app connected: polling resumed");
            }

            var sw = Stopwatch.StartNew();
            try { CollectAndEmit(emit: true); }
            catch (Exception e) { Log.Error("update pass failed", e); }

            var wait = _intervalMs - (int)sw.ElapsedMilliseconds;
            Thread.Sleep(Math.Max(wait, 50));
        }
    }

    void CollectAndEmit(bool emit)
    {
        var list = new List<(IHardware, string?)>();
        foreach (var hw in _computer.Hardware)
            Visit(hw, null, list);
        _hardware = list;

        var sig = new StringBuilder();
        foreach (var (hw, _) in list)
            sig.Append(hw.Identifier).Append(':').Append(hw.Sensors.Length).Append(';');
        sig.Append(Game.InventorySignature);

        if (sig.ToString() != _signature)
        {
            _signature = sig.ToString();
            _inventoryLine = Protocol.Inventory(list, Extras, Game);
            if (emit) Line?.Invoke(_inventoryLine);
        }

        if (emit) Line?.Invoke(Protocol.Tick(list, Extras, Game));
    }

    static void Visit(IHardware hw, string? parent, List<(IHardware, string?)> into)
    {
        try { if (DiskGuard.ShouldUpdate(hw)) hw.Update(); }
        catch (Exception e) { Log.Error($"update {hw.Name}", e); }
        into.Add((hw, parent));
        foreach (var sub in hw.SubHardware)
            Visit(sub, hw.Identifier.ToString(), into);
    }

    /// <summary>Handle one command line from a client, e.g. {"cmd":"interval","ms":500}.</summary>
    public void HandleCommand(string line)
    {
        try
        {
            using var doc = JsonDocument.Parse(line);
            var root = doc.RootElement;
            var cmd = root.TryGetProperty("cmd", out var c) ? c.GetString() : null;
            switch (cmd)
            {
                case "interval":
                    _intervalMs = Math.Clamp(root.GetProperty("ms").GetInt32(), 250, 10_000);
                    break;
                case "watch":
                    Game.Watch(root.GetProperty("pid").GetInt32(),
                        root.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "");
                    break;
                case "unwatch":
                    Game.Stop();
                    break;
                case "pingHost":
                    Extras.SetPingHost(root.GetProperty("host").GetString() ?? "");
                    break;
                case "resetGame":
                    Game.ResetStats();
                    break;
            }
        }
        catch (Exception e) { Log.Error($"bad command '{line}'", e); }
    }

    public void Dispose()
    {
        _stop = true;
        _thread?.Join(3000);
        Game.Stop();
        Extras.Dispose();
        try { _computer.Close(); } catch { }
    }
}
