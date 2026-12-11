namespace MitchMonitor.SensorService;

/// <summary>Tiny file logger: %ProgramData%\MitchMonitor\service.log, rolled at 1 MB.</summary>
public static class Log
{
    static readonly object Gate = new();
    static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "MitchMonitor");
    static readonly string FilePath = Path.Combine(Dir, "service.log");
    public static bool ToStderr;

    public static void Info(string msg) => Write("INFO", msg);
    public static void Error(string msg, Exception? e = null) => Write("ERROR", e == null ? msg : $"{msg}: {e}");

    static void Write(string level, string msg)
    {
        var line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {level} {msg}";
        if (ToStderr) Console.Error.WriteLine(line);
        lock (Gate)
        {
            try
            {
                Directory.CreateDirectory(Dir);
                var fi = new FileInfo(FilePath);
                if (fi.Exists && fi.Length > 1_000_000) File.Move(FilePath, FilePath + ".old", true);
                File.AppendAllText(FilePath, line + Environment.NewLine);
            }
            catch { /* logging must never throw */ }
        }
    }
}
