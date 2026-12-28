using System.Management;
using System.Runtime.InteropServices;
using LibreHardwareMonitor.Hardware;
using LibreHardwareMonitor.Hardware.Storage;
using Microsoft.Win32.SafeHandles;

namespace MitchMonitor.SensorService;

/// <summary>
/// Keeps sensor polling from waking or holding awake spinning hard drives.
/// LibreHardwareMonitor reads SMART on every Update(), which for an HDD means a disk command
/// every tick: the drive never spins down and the heads never park (audible on many drives).
/// HDDs are only read when something else is already using them (their I/O counters moved),
/// and then at most once a minute. SSD/NVMe drives are left to LHM (it refreshes SMART every
/// 10th update and skips drives that report being asleep).
/// LHM 0.9.7 names drives by transport ("/ahci/0", "/nvme/1"), not "/hdd/", so spinning drives are
/// found with the seek-penalty query, which Windows answers without touching the disk.
/// </summary>
static class DiskGuard
{
    static readonly TimeSpan HddMinInterval = TimeSpan.FromSeconds(60);
    static readonly Dictionary<string, HddState> Hdds = new();
    static readonly HashSet<string> NotHdd = new();

    sealed class HddState
    {
        public int[] DriveNumbers = Array.Empty<int>();
        public long LastIo = -1;
        public DateTime LastRead = DateTime.UtcNow; // Computer.Open() just read it
    }

    public static void Configure() => StorageDevice.SmartUpdateCycleCount = 10;

    /// <summary>False when this hardware's Update() should be skipped this tick.</summary>
    public static bool ShouldUpdate(IHardware hw)
    {
        if (hw.HardwareType != HardwareType.Storage) return true;
        var id = hw.Identifier.ToString();
        if (NotHdd.Contains(id)) return true;

        if (!Hdds.TryGetValue(id, out var st))
        {
            // "/ahci/0" -> PhysicalDrive0 (LHM 0.9.7 uses the device number); else look it up by model
            var last = id[(id.LastIndexOf('/') + 1)..];
            int[] drives = int.TryParse(last, out var n) && !id.StartsWith("/hdd/", StringComparison.Ordinal) ? [n] : FindDriveNumbers(hw.Name);
            bool spinning = id.StartsWith("/hdd/", StringComparison.Ordinal) || (drives.Length > 0 && drives.All(IsSpinning));
            if (!spinning) { NotHdd.Add(id); return true; }
            st = new HddState { DriveNumbers = drives };
            Hdds[id] = st;
            Log.Info($"HDD {hw.Name}: physical drive(s) [{string.Join(",", st.DriveNumbers)}], polled only while in use");
        }

        var io = IoCount(st.DriveNumbers);
        bool busy = io >= 0 && st.LastIo >= 0 && io != st.LastIo;
        if (io >= 0) st.LastIo = io;

        if (DateTime.UtcNow - st.LastRead < HddMinInterval) return false;
        // If the I/O counters can't be read, fall back to a rare refresh (every 30 min).
        if (busy || (io < 0 && DateTime.UtcNow - st.LastRead > TimeSpan.FromMinutes(30)))
        {
            st.LastRead = DateTime.UtcNow;
            return true;
        }
        return false;
    }

    static int[] FindDriveNumbers(string model)
    {
        var list = new List<int>();
        try
        {
            using var q = new ManagementObjectSearcher("SELECT Index, Model FROM Win32_DiskDrive");
            foreach (var o in q.Get())
            {
                var m = (o["Model"] as string ?? "").Trim();
                if (m.Equals(model.Trim(), StringComparison.OrdinalIgnoreCase) || m.Contains(model.Trim(), StringComparison.OrdinalIgnoreCase))
                    list.Add(Convert.ToInt32(o["Index"]));
            }
        }
        catch (Exception e) { Log.Error($"WMI disk lookup for {model}", e); }
        return list.ToArray();
    }

    // ---- disk I/O counters (IOCTL_DISK_PERFORMANCE does not touch the media) ----

    const uint IOCTL_DISK_PERFORMANCE = 0x00070020;
    const uint FILE_SHARE_READ = 1, FILE_SHARE_WRITE = 2, OPEN_EXISTING = 3;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern SafeFileHandle CreateFile(string name, uint access, uint share, IntPtr sec, uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool DeviceIoControl(SafeFileHandle h, uint code, IntPtr inBuf, uint inSize, byte[] outBuf, uint outSize, out uint returned, IntPtr overlapped);

    // ---- spinning or not (IOCTL_STORAGE_QUERY_PROPERTY, StorageDeviceSeekPenaltyProperty) ----

    const uint IOCTL_STORAGE_QUERY_PROPERTY = 0x002D1400;
    const int StorageDeviceSeekPenaltyProperty = 7;

    /// <summary>True if Windows says the drive has a seek penalty (a hard disk). Unknown counts as not spinning.</summary>
    static bool IsSpinning(int drive)
    {
        using var h = CreateFile($@"\\.\PhysicalDrive{drive}", 0, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
        if (h.IsInvalid) return false;
        // STORAGE_PROPERTY_QUERY { PropertyId, QueryType = PropertyStandardQuery, AdditionalParameters[1] }
        var query = new byte[12];
        BitConverter.GetBytes(StorageDeviceSeekPenaltyProperty).CopyTo(query, 0);
        var inBuf = Marshal.AllocHGlobal(query.Length);
        try
        {
            Marshal.Copy(query, 0, inBuf, query.Length);
            // DEVICE_SEEK_PENALTY_DESCRIPTOR { Version, Size, BOOLEAN IncursSeekPenalty }
            var outBuf = new byte[12];
            if (!DeviceIoControl(h, IOCTL_STORAGE_QUERY_PROPERTY, inBuf, (uint)query.Length, outBuf, (uint)outBuf.Length, out var got, IntPtr.Zero) || got < 9) return false;
            return outBuf[8] != 0;
        }
        finally { Marshal.FreeHGlobal(inBuf); }
    }

    /// <summary>Sum of read+write request counts across the drives, or -1 if unavailable.</summary>
    static long IoCount(int[] drives)
    {
        if (drives.Length == 0) return -1;
        long total = 0;
        foreach (var n in drives)
        {
            using var h = CreateFile($@"\\.\PhysicalDrive{n}", 0, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
            if (h.IsInvalid) return -1;
            var buf = new byte[88];
            if (!DeviceIoControl(h, IOCTL_DISK_PERFORMANCE, IntPtr.Zero, 0, buf, (uint)buf.Length, out var got, IntPtr.Zero) || got < 48) return -1;
            // DISK_PERFORMANCE: 5 x LARGE_INTEGER, then ReadCount (offset 40), WriteCount (offset 44)
            total += BitConverter.ToUInt32(buf, 40) + (long)BitConverter.ToUInt32(buf, 44);
        }
        return total;
    }
}
