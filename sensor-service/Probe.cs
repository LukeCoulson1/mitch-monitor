using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MitchMonitor.SensorService;

/// <summary>
/// --probe: a one-shot coverage report. Reads every sensor for a few seconds and writes
/// probe.json (inventory + last values, readable by the app) and probe.txt (LibreHardwareMonitor's own report).
/// </summary>
public static class Probe
{
    public static int Run(string path)
    {
        Log.ToStderr = true;
        Console.WriteLine("Mitch Monitor sensor probe " + SensorHost.Version);
        Console.WriteLine("PawnIO driver installed: " + SensorHost.PawnIoInstalled());
        Console.WriteLine("Running as administrator: " + Environment.IsPrivilegedProcess);
        Console.WriteLine("Reading sensors for about 5 seconds...");

        using var host = new SensorHost();
        host.OpenForProbe();
        for (var i = 0; i < 5; i++)
        {
            host.UpdateOnce();
            Thread.Sleep(1000);
        }
        host.UpdateOnce();

        var root = new JsonObject
        {
            ["hello"] = JsonNode.Parse(host.HelloLine),
            ["os"] = Environment.OSVersion.VersionString,
            ["inventory"] = JsonNode.Parse(host.BuildInventoryLine()),
            ["tick"] = JsonNode.Parse(host.BuildTickLine()),
        };
        var full = Path.GetFullPath(path);
        File.WriteAllText(full, root.ToJsonString(new JsonSerializerOptions { WriteIndented = true }), new UTF8Encoding(false));
        File.WriteAllText(Path.ChangeExtension(full, ".txt"), host.Report(), new UTF8Encoding(false));

        var inv = root["inventory"]!["hardware"]!.AsArray();
        var sensors = inv.Sum(h => h!["sensors"]!.AsArray().Count);
        Console.WriteLine($"Found {inv.Count} hardware items and {sensors} sensors.");
        foreach (var h in inv)
            Console.WriteLine($"  {h!["kind"],-14} {h["name"]}  ({h["sensors"]!.AsArray().Count} sensors)");
        Console.WriteLine($"Wrote {full}");
        Console.WriteLine($"Wrote {Path.ChangeExtension(full, ".txt")}");
        return 0;
    }
}
