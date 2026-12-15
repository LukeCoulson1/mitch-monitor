using System.Diagnostics;
using System.Globalization;
using System.Text.Json;

namespace MitchMonitor.SensorService;

/// <summary>
/// Runs Intel PresentMon (bundled next to this exe as PresentMon.exe) against one game process and
/// turns its per-frame CSV into per-interval FPS / frametime / latency plus session 1% and 0.1% lows.
/// </summary>
public sealed class GameCapture
{
    public const string HwId = "/mm/game";
    const int Bins = 20_000;          // 0.05 ms bins up to 1000 ms
    const double BinWidth = 0.05;

    readonly object _gate = new();
    Process? _pm;
    int _pid;
    string _name = "";
    DateTimeOffset _since;
    string _error = "";

    // per-interval accumulators (reset each tick)
    int _frames;
    double _ftSum, _ftMax, _latSum;
    int _latN;
    long _lastTickTicks = Stopwatch.GetTimestamp();

    // per-interval log histogram sent to the app with each tick ("fh"), so it can leave menus,
    // loading screens and alt-tab time out of the session's average and lows afterwards.
    // Bin b covers frame times around 0.5 ms * 1.01^b (1% wide).
    public const double FhBase = 0.5, FhStep = 1.01;
    const int FhBins = 1024;
    readonly int[] _fh = new int[FhBins];

    // session accumulators
    readonly long[] _hist = new long[Bins];
    readonly double[] _histSum = new double[Bins];
    long _sessionFrames;
    double _sessionFtSum;
    int _stutters;

    public string InventorySignature => "game";

    public static string PresentMonPath => Path.Combine(AppContext.BaseDirectory, "PresentMon.exe");

    public void Watch(int pid, string name)
    {
        lock (_gate)
        {
            if (pid == _pid && _pm is { HasExited: false }) return;
        }
        Stop();
        if (pid <= 0) return;

        if (!File.Exists(PresentMonPath))
        {
            lock (_gate) _error = "PresentMon.exe not found";
            Log.Error($"PresentMon not found at {PresentMonPath}");
            return;
        }

        var psi = new ProcessStartInfo(PresentMonPath)
        {
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
        };
        foreach (var a in new[] { "--process_id", pid.ToString(CultureInfo.InvariantCulture), "--output_stdout", "--no_console_stats",
                     "--stop_existing_session", "--session_name", "MitchMonitor", "--terminate_on_proc_exit" })
            psi.ArgumentList.Add(a);

        try
        {
            var p = Process.Start(psi)!;
            lock (_gate)
            {
                _pm = p;
                _pid = pid;
                _name = name;
                _since = DateTimeOffset.UtcNow;
                _error = "";
                ResetStatsLocked();
            }
            var reader = new Thread(() => ReadLoop(p)) { IsBackground = true, Name = "presentmon" };
            reader.Start();
            p.ErrorDataReceived += (_, e) => { if (!string.IsNullOrWhiteSpace(e.Data)) Log.Info("PresentMon: " + e.Data); };
            p.BeginErrorReadLine();
            Log.Info($"Watching {name} (pid {pid}) with PresentMon");
        }
        catch (Exception e)
        {
            lock (_gate) _error = e.Message;
            Log.Error("PresentMon start failed", e);
        }
    }

    public void Stop()
    {
        Process? p;
        lock (_gate)
        {
            p = _pm;
            _pm = null;
            _pid = 0;
            _name = "";
            _error = "";
        }
        if (p == null) return;
        try { if (!p.HasExited) p.Kill(); } catch { }
        p.Dispose();
    }

    public void ResetStats()
    {
        lock (_gate) ResetStatsLocked();
    }

    void ResetStatsLocked()
    {
        Array.Clear(_hist);
        Array.Clear(_histSum);
        _sessionFrames = 0;
        _sessionFtSum = 0;
        _stutters = 0;
        _frames = 0; _ftSum = 0; _ftMax = 0; _latSum = 0; _latN = 0;
        Array.Clear(_fh);
    }

    void ReadLoop(Process p)
    {
        int iFt = -1, iLat = -1, iApp = -1;
        try
        {
            string? line;
            while ((line = p.StandardOutput.ReadLine()) != null)
            {
                if (iApp < 0)
                {
                    if (!line.Contains("Application", StringComparison.Ordinal)) continue;
                    var cols = line.Split(',');
                    iApp = Array.IndexOf(cols, "Application");
                    iFt = IndexOfAny(cols, "MsBetweenPresents", "FrameTime", "MsBetweenAppStart");
                    iLat = IndexOfAny(cols, "DisplayLatency", "MsUntilDisplayed");
                    if (iFt < 0) { Log.Error("PresentMon CSV has no frame-time column: " + line); return; }
                    continue;
                }
                var f = line.Split(',');
                if (iFt >= f.Length) continue;
                if (!double.TryParse(f[iFt], NumberStyles.Float, CultureInfo.InvariantCulture, out var ft) || ft <= 0) continue;
                double lat = double.NaN;
                if (iLat >= 0 && iLat < f.Length)
                    double.TryParse(f[iLat], NumberStyles.Float, CultureInfo.InvariantCulture, out lat);
                AddFrame(ft, lat);
            }
        }
        catch (Exception e) { Log.Error("PresentMon read failed", e); }
        finally
        {
            lock (_gate)
            {
                if (ReferenceEquals(_pm, p)) { _pm = null; _pid = 0; }
            }
        }
    }

    static int IndexOfAny(string[] cols, params string[] names)
    {
        foreach (var n in names)
        {
            var i = Array.IndexOf(cols, n);
            if (i >= 0) return i;
        }
        return -1;
    }

    void AddFrame(double ft, double lat)
    {
        lock (_gate)
        {
            _frames++;
            _ftSum += ft;
            if (ft > _ftMax) _ftMax = ft;
            if (!double.IsNaN(lat) && lat > 0) { _latSum += lat; _latN++; }

            var bin = Math.Min((int)(ft / BinWidth), Bins - 1);
            _hist[bin]++;
            _histSum[bin] += ft;
            _sessionFrames++;
            _sessionFtSum += ft;
            if (ft > 50) _stutters++;
            _fh[FhBin(ft)]++;
        }
    }

    public static int FhBin(double ft) =>
        (int)Math.Clamp(Math.Round(Math.Log(ft / FhBase) / Math.Log(FhStep)), 0, FhBins - 1);

    /// <summary>
    /// This interval's frames: {"n": frames, "s": total ms, "b": [bin, count, ...]}. Must run before
    /// <see cref="WriteValues"/>, which starts the next interval.
    /// </summary>
    public void WriteFrames(Utf8JsonWriter w)
    {
        lock (_gate)
        {
            if (_pm == null || _frames == 0) return;
            w.WriteStartObject("fh");
            w.WriteNumber("n", _frames);
            w.WriteNumber("s", Math.Round(_ftSum, 2));
            w.WriteStartArray("b");
            for (var b = 0; b < FhBins; b++)
            {
                if (_fh[b] == 0) continue;
                w.WriteNumberValue(b);
                w.WriteNumberValue(_fh[b]);
            }
            w.WriteEndArray();
            w.WriteEndObject();
        }
    }

    /// <summary>Average FPS of the slowest <paramref name="fraction"/> of frames this session.</summary>
    double? LowFps(double fraction)
    {
        if (_sessionFrames < 100) return null;
        var want = Math.Max(1, (long)Math.Ceiling(_sessionFrames * fraction));
        long taken = 0;
        double sum = 0;
        for (var b = Bins - 1; b >= 0 && taken < want; b--)
        {
            if (_hist[b] == 0) continue;
            var take = Math.Min(_hist[b], want - taken);
            sum += _histSum[b] / _hist[b] * take;
            taken += take;
        }
        return taken == 0 ? null : 1000.0 / (sum / taken);
    }

    public void WriteInventory(Utf8JsonWriter w)
    {
        w.WriteStartObject();
        w.WriteString("id", HwId);
        w.WriteNull("parent");
        w.WriteString("kind", "Game");
        w.WriteString("name", "Game");
        w.WriteStartArray("sensors");
        Protocol.WriteSensor(w, HwId + "/fps", "FPS", "Fps", "FPS", 0);
        Protocol.WriteSensor(w, HwId + "/frametime", "Frametime", "Latency", "ms", 1);
        Protocol.WriteSensor(w, HwId + "/frametimeMax", "Worst frametime", "Latency", "ms", 2);
        Protocol.WriteSensor(w, HwId + "/latency", "Display latency", "Latency", "ms", 3);
        Protocol.WriteSensor(w, HwId + "/low1", "1% low", "Fps", "FPS", 4);
        Protocol.WriteSensor(w, HwId + "/low01", "0.1% low", "Fps", "FPS", 5);
        Protocol.WriteSensor(w, HwId + "/avgFps", "Session average FPS", "Fps", "FPS", 6);
        Protocol.WriteSensor(w, HwId + "/stutters", "Stutters (> 50 ms)", "Count", "", 7);
        w.WriteEndArray();
        w.WriteEndObject();
    }

    public void WriteValues(Utf8JsonWriter w)
    {
        lock (_gate)
        {
            var now = Stopwatch.GetTimestamp();
            var seconds = (now - _lastTickTicks) / (double)Stopwatch.Frequency;
            _lastTickTicks = now;
            var active = _pm != null;

            double? fps = active && seconds > 0 ? _frames / seconds : null;
            double? ft = _frames > 0 ? _ftSum / _frames : null;
            double? ftMax = _frames > 0 ? _ftMax : null;
            double? lat = _latN > 0 ? _latSum / _latN : null;
            double? avg = _sessionFrames > 0 ? 1000.0 / (_sessionFtSum / _sessionFrames) : null;

            Protocol.WriteValue(w, HwId + "/fps", active ? fps : null);
            Protocol.WriteValue(w, HwId + "/frametime", ft);
            Protocol.WriteValue(w, HwId + "/frametimeMax", ftMax);
            Protocol.WriteValue(w, HwId + "/latency", lat);
            Protocol.WriteValue(w, HwId + "/low1", LowFps(0.01));
            Protocol.WriteValue(w, HwId + "/low01", LowFps(0.001));
            Protocol.WriteValue(w, HwId + "/avgFps", avg);
            Protocol.WriteValue(w, HwId + "/stutters", _sessionFrames > 0 ? _stutters : null);

            _frames = 0; _ftSum = 0; _ftMax = 0; _latSum = 0; _latN = 0;
            Array.Clear(_fh);
        }
    }

    public void WriteStatus(Utf8JsonWriter w)
    {
        lock (_gate)
        {
            if (_pm == null && _error.Length == 0) { w.WriteNull("game"); return; }
            w.WriteStartObject("game");
            w.WriteNumber("pid", _pid);
            w.WriteString("name", _name);
            w.WriteNumber("since", _since.ToUnixTimeMilliseconds());
            w.WriteBoolean("capturing", _pm != null);
            if (_error.Length > 0) w.WriteString("error", _error);
            w.WriteEndObject();
        }
    }
}
