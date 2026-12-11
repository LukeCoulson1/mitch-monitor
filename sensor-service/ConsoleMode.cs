namespace MitchMonitor.SensorService;

/// <summary>--console: the same NDJSON stream as the pipe, on stdout. Commands are read from stdin.</summary>
public static class ConsoleMode
{
    public static int Run()
    {
        Log.ToStderr = true;
        Console.OutputEncoding = new System.Text.UTF8Encoding(false);
        var gate = new object();
        using var host = new SensorHost();
        void Write(string l) { lock (gate) { Console.Out.WriteLine(l); Console.Out.Flush(); } }

        Write(host.HelloLine);
        host.Line += Write;
        host.Start();

        var done = new ManualResetEventSlim();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; done.Set(); };
        new Thread(() =>
        {
            string? line;
            while ((line = Console.In.ReadLine()) != null)
                if (line.Length > 0) host.HandleCommand(line);
        }) { IsBackground = true }.Start();

        done.Wait();
        return 0;
    }
}
