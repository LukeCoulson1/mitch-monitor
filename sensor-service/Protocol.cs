using System.Text;
using System.Text.Json;
using LibreHardwareMonitor.Hardware;

namespace MitchMonitor.SensorService;

/// <summary>Builds the NDJSON messages. Kept dependency-free so the UI can mirror it in TypeScript.</summary>
public static class Protocol
{
    public static string Unit(SensorType t) => t.ToString() switch
    {
        "Voltage" => "V",
        "Current" => "A",
        "Power" => "W",
        "Clock" => "MHz",
        "Temperature" => "°C",
        "Load" => "%",
        "Frequency" => "Hz",
        "Fan" => "RPM",
        "Flow" => "L/h",
        "Control" => "%",
        "Level" => "%",
        "Data" => "GB",
        "SmallData" => "MB",
        "Throughput" => "B/s",
        "TimeSpan" => "s",
        "Timing" => "ns",
        "Energy" => "mWh",
        "Noise" => "dBA",
        "Humidity" => "%",
        _ => "",
    };

    /// <summary>
    /// The type, unit and value factor sent to the app. LHM 0.9.7 reports every Data/SmallData sensor in
    /// bytes; the protocol keeps the 0.9.6 units: storage in GB (10^9), GPU memory in MB (2^20, as
    /// SmallData), everything else (RAM, DIMM capacity) in GB (2^30).
    /// </summary>
    public static (string Type, string Unit, double Factor) Scale(IHardware hw, ISensor s)
    {
        if (s.SensorType != SensorType.Data) return (s.SensorType.ToString(), Unit(s.SensorType), 1);
        if (hw.HardwareType == HardwareType.Storage) return ("Data", "GB", 1e-9);
        if (hw.HardwareType is HardwareType.GpuNvidia or HardwareType.GpuAmd or HardwareType.GpuIntel)
            return ("SmallData", "MB", 1.0 / (1 << 20));
        return ("Data", "GB", 1.0 / (1 << 30));
    }

    /// <summary>
    /// Sensor id sent to the app, unique across the inventory. LHM 0.9.6 gave two RTX 50 sensors the same
    /// identifier; repeats get "~2", "~3" so the app's lists and the tick values stay one-to-one.
    /// Rebuilt with every inventory; ticks use the latest map.
    /// </summary>
    static volatile Dictionary<ISensor, string> _ids = new(ReferenceEqualityComparer.Instance);

    static string IdOf(ISensor s) => _ids.TryGetValue(s, out var id) ? id : s.Identifier.ToString();

    static void BuildIds(List<(IHardware Hw, string? Parent)> hardware)
    {
        var map = new Dictionary<ISensor, string>(ReferenceEqualityComparer.Instance);
        var seen = new HashSet<string>();
        foreach (var (hw, _) in hardware)
            foreach (var s in hw.Sensors)
            {
                var id = s.Identifier.ToString();
                for (int n = 2; !seen.Add(id); n++) id = $"{s.Identifier}~{n}";
                map[s] = id;
            }
        _ids = map;
    }

    public static string Inventory(List<(IHardware Hw, string? Parent)> hardware, SystemExtras extras, GameCapture game)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteString("type", "inventory");
            BuildIds(hardware);
            w.WriteStartArray("hardware");
            foreach (var (hw, parent) in hardware)
            {
                w.WriteStartObject();
                w.WriteString("id", hw.Identifier.ToString());
                if (parent != null) w.WriteString("parent", parent); else w.WriteNull("parent");
                w.WriteString("kind", hw.HardwareType.ToString());
                w.WriteString("name", hw.Name);
                w.WriteStartArray("sensors");
                foreach (var s in hw.Sensors)
                {
                    var (type, unit, _) = Scale(hw, s);
                    w.WriteStartObject();
                    w.WriteString("id", IdOf(s));
                    w.WriteString("name", s.Name);
                    w.WriteString("type", type);
                    w.WriteString("unit", unit);
                    w.WriteNumber("index", s.Index);
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteEndObject();
            }
            extras.WriteInventory(w);
            game.WriteInventory(w);
            w.WriteEndArray();
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    public static string Tick(List<(IHardware Hw, string? Parent)> hardware, SystemExtras extras, GameCapture game)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteString("type", "tick");
            w.WriteNumber("t", DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            game.WriteFrames(w);
            w.WriteStartObject("v");
            foreach (var (hw, _) in hardware)
                foreach (var s in hw.Sensors)
                {
                    var f = Scale(hw, s).Factor;
                    WriteValue(w, IdOf(s), f == 1 ? s.Value : s.Value * f);
                }
            extras.WriteValues(w);
            game.WriteValues(w);
            w.WriteEndObject();
            game.WriteStatus(w);
            w.WriteEndObject();
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    public static void WriteValue(Utf8JsonWriter w, string id, double? v)
    {
        if (v is null || double.IsNaN(v.Value) || double.IsInfinity(v.Value)) w.WriteNull(id);
        else w.WriteNumber(id, Math.Round(v.Value, 3));
    }

    public static void WriteSensor(Utf8JsonWriter w, string id, string name, string type, string unit, int index)
    {
        w.WriteStartObject();
        w.WriteString("id", id);
        w.WriteString("name", name);
        w.WriteString("type", type);
        w.WriteString("unit", unit);
        w.WriteNumber("index", index);
        w.WriteEndObject();
    }
}
