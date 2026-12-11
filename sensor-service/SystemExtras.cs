using System.Diagnostics.Eventing.Reader;
using System.Net.NetworkInformation;
using System.Text.Json;

namespace MitchMonitor.SensorService;

/// <summary>Sensors LibreHardwareMonitor does not provide: WHEA hardware errors since boot, and ping/jitter/loss.</summary>
public sealed class SystemExtras : IDisposable
{
    public const string HwId = "/mm/system";
    const int Window = 30;

    readonly object _gate = new();
    readonly Queue<double?> _pings = new();
    string _host = "1.1.1.1";
    double? _whea;
    Timer? _pingTimer, _wheaTimer;
    int _pinging;

    public void Start()
    {
        _wheaTimer ??= new Timer(_ => RefreshWhea(), null, 0, 15_000);
        _pingTimer ??= new Timer(_ => DoPing(), null, 500, 1_000);
    }

    /// <summary>Stop pinging and reading the event log while no app is connected.</summary>
    public bool Paused
    {
        set
        {
            if (value) { _pingTimer?.Change(Timeout.Infinite, Timeout.Infinite); _wheaTimer?.Change(Timeout.Infinite, Timeout.Infinite); }
            else { _wheaTimer?.Change(0, 15_000); _pingTimer?.Change(0, 1_000); }
        }
    }

    public void SetPingHost(string host)
    {
        host = host.Trim();
        if (host.Length is > 0 and <= 253 && Uri.CheckHostName(host) != UriHostNameType.Unknown)
            lock (_gate) { _host = host; _pings.Clear(); }
    }

    void RefreshWhea()
    {
        try
        {
            var uptimeMs = Environment.TickCount64;
            var q = new EventLogQuery("System", PathType.LogName,
                $"*[System[Provider[@Name='Microsoft-Windows-WHEA-Logger'] and TimeCreated[timediff(@SystemTime) <= {uptimeMs}]]]");
            var n = 0;
            using (var reader = new EventLogReader(q))
                for (var e = reader.ReadEvent(); e != null; e = reader.ReadEvent())
                {
                    n++;
                    e.Dispose();
                }
            _whea = n;
        }
        catch (Exception e)
        {
            Log.Error("WHEA query failed", e);
        }
    }

    void DoPing()
    {
        if (Interlocked.Exchange(ref _pinging, 1) == 1) return;
        try
        {
            string host;
            lock (_gate) host = _host;
            double? ms = null;
            try
            {
                using var p = new Ping();
                var r = p.Send(host, 1000);
                if (r.Status == IPStatus.Success) ms = r.RoundtripTime;
            }
            catch { /* unreachable: counts as loss */ }

            lock (_gate)
            {
                _pings.Enqueue(ms);
                while (_pings.Count > Window) _pings.Dequeue();
            }
        }
        finally { Interlocked.Exchange(ref _pinging, 0); }
    }

    (double? last, double? jitter, double? loss) PingStats()
    {
        lock (_gate)
        {
            if (_pings.Count == 0) return (null, null, null);
            var arr = _pings.ToArray();
            var ok = arr.Where(x => x.HasValue).Select(x => x!.Value).ToArray();
            double? jitter = null;
            if (ok.Length >= 2)
            {
                double sum = 0;
                for (var i = 1; i < ok.Length; i++) sum += Math.Abs(ok[i] - ok[i - 1]);
                jitter = sum / (ok.Length - 1);
            }
            var loss = 100.0 * (arr.Length - ok.Length) / arr.Length;
            return (arr[^1], jitter, loss);
        }
    }

    public void WriteInventory(Utf8JsonWriter w)
    {
        string host;
        lock (_gate) host = _host;
        w.WriteStartObject();
        w.WriteString("id", HwId);
        w.WriteNull("parent");
        w.WriteString("kind", "System");
        w.WriteString("name", "System");
        w.WriteStartArray("sensors");
        Protocol.WriteSensor(w, HwId + "/whea", "WHEA hardware errors", "Count", "", 0);
        Protocol.WriteSensor(w, HwId + "/ping", $"Ping {host}", "Latency", "ms", 1);
        Protocol.WriteSensor(w, HwId + "/jitter", "Jitter", "Latency", "ms", 2);
        Protocol.WriteSensor(w, HwId + "/loss", "Packet loss", "Level", "%", 3);
        w.WriteEndArray();
        w.WriteEndObject();
    }

    public void WriteValues(Utf8JsonWriter w)
    {
        var (last, jitter, loss) = PingStats();
        Protocol.WriteValue(w, HwId + "/whea", _whea);
        Protocol.WriteValue(w, HwId + "/ping", last);
        Protocol.WriteValue(w, HwId + "/jitter", jitter);
        Protocol.WriteValue(w, HwId + "/loss", loss);
    }

    public void Dispose()
    {
        _pingTimer?.Dispose();
        _wheaTimer?.Dispose();
    }
}
