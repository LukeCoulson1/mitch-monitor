using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading.Channels;

namespace MitchMonitor.SensorService;

/// <summary>Serves NDJSON over \\.\pipe\MitchMonitor to any number of local clients (the app and its widget).</summary>
public sealed class PipeServer(SensorHost host, IHostApplicationLifetime lifetime) : BackgroundService
{
    public const string PipeName = "MitchMonitor";

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        // The app starts this service on demand; once every app window has gone, stop again
        // so nothing of Mitch Monitor keeps running while it's closed.
        host.IdleTimeout += () => lifetime.StopApplication();
        host.Start();
        while (!ct.IsCancellationRequested)
        {
            NamedPipeServerStream pipe;
            try { pipe = CreatePipe(); }
            catch (Exception e)
            {
                Log.Error("could not create pipe", e);
                await Task.Delay(2000, ct);
                continue;
            }

            try { await pipe.WaitForConnectionAsync(ct); }
            catch (OperationCanceledException) { pipe.Dispose(); break; }
            catch (Exception e) { Log.Error("pipe accept failed", e); pipe.Dispose(); continue; }

            _ = Task.Run(() => ServeAsync(pipe, ct), ct);
        }
        host.Dispose();
    }

    static NamedPipeServerStream CreatePipe()
    {
        var sec = new PipeSecurity();
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.AuthenticatedUserSid, null),
            PipeAccessRights.ReadWrite, AccessControlType.Allow));
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null),
            PipeAccessRights.FullControl, AccessControlType.Allow));
        sec.AddAccessRule(new PipeAccessRule(new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null),
            PipeAccessRights.FullControl, AccessControlType.Allow));
        return NamedPipeServerStreamAcl.Create(PipeName, PipeDirection.InOut, NamedPipeServerStream.MaxAllowedServerInstances,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous, 0, 0, sec);
    }

    async Task ServeAsync(NamedPipeServerStream pipe, CancellationToken ct)
    {
        var outbox = Channel.CreateBounded<string>(new BoundedChannelOptions(64) { FullMode = BoundedChannelFullMode.DropOldest });
        void OnLine(string l) => outbox.Writer.TryWrite(l);

        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
        try
        {
            outbox.Writer.TryWrite(host.HelloLine);
            if (host.InventoryLine is { } inv) outbox.Writer.TryWrite(inv);
            host.Line += OnLine;

            var reader = Task.Run(async () =>
            {
                using var sr = new StreamReader(pipe, Encoding.UTF8, false, 4096, leaveOpen: true);
                while (!linked.IsCancellationRequested)
                {
                    var line = await sr.ReadLineAsync(linked.Token);
                    if (line == null) break;
                    if (line.Length is > 0 and < 4096) host.HandleCommand(line);
                }
                linked.Cancel();
            }, linked.Token);

            var utf8 = new UTF8Encoding(false);
            await foreach (var line in outbox.Reader.ReadAllAsync(linked.Token))
            {
                var bytes = utf8.GetBytes(line + "\n");
                await pipe.WriteAsync(bytes, linked.Token);
                await pipe.FlushAsync(linked.Token);
            }
            await reader;
        }
        catch (OperationCanceledException) { }
        catch (IOException) { /* client went away */ }
        catch (Exception e) { Log.Error("pipe client failed", e); }
        finally
        {
            host.Line -= OnLine;
            try { pipe.Dispose(); } catch { }
        }
    }
}
