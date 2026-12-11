using MitchMonitor.SensorService;

// Mitch Monitor sensor service.
//   (no args)          run as the Windows service "MitchMonitorSensors", serving \\.\pipe\MitchMonitor
//   --console          stream NDJSON on stdout, read commands on stdin (debugging)
//   --probe [file]     read every sensor for a few seconds and write a coverage report (probe.json + .txt)

var mode = args.Length > 0 ? args[0] : "";

if (mode == "--console")
    return ConsoleMode.Run();

if (mode == "--probe")
    return Probe.Run(args.Length > 1 ? args[1] : "probe.json");

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(o => o.ServiceName = "MitchMonitorSensors");
builder.Services.AddSingleton<SensorHost>();
builder.Services.AddHostedService<PipeServer>();
builder.Build().Run();
return 0;
