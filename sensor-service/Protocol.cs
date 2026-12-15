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

    public static string Inventory(List<(IHardware Hw, string? Parent)> hardware, SystemExtras extras, GameCapture game)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteString("type", "inventory");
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
                    w.WriteStartObject();
                    w.WriteString("id", s.Identifier.ToString());
                    w.WriteString("name", s.Name);
                    w.WriteString("type", s.SensorType.ToString());
                    w.WriteString("unit", Unit(s.SensorType));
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
                    WriteValue(w, s.Identifier.ToString(), s.Value);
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
