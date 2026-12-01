// Captura o som de um programa (e dos processos filhos) pelo "process loopback" do Windows 10 2004+.
// Uso:  TelepatiaAudio list
//       TelepatiaAudio include PID     só esse programa
//       TelepatiaAudio exclude PID     todo o som do computador, menos esse programa
// Saída: PCM 16 bits, 48 kHz, estéreo, direto na saída padrão. Encerra quando a entrada fecha.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Reflection;

[assembly: AssemblyTitle("Rpg Telepatia - captura de som")]
[assembly: AssemblyProduct("Rpg Telepatia")]
[assembly: AssemblyCompany("GuigaToledo")]
[assembly: AssemblyDescription("Captura o som do programa escolhido para transmitir na mesa")]
[assembly: AssemblyVersion("1.0.0.0")]

[ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAgileObject { }

[ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceAsyncOperation
{
    void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object activated);
}

[ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IActivateAudioInterfaceCompletionHandler
{
    void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation);
}

[ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioClient
{
    [PreserveSig] int Initialize(int shareMode, uint flags, long bufferDuration, long periodicity, IntPtr format, IntPtr session);
    [PreserveSig] int GetBufferSize(out uint frames);
    [PreserveSig] int GetStreamLatency(out long latency);
    [PreserveSig] int GetCurrentPadding(out uint padding);
    [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, IntPtr closest);
    [PreserveSig] int GetMixFormat(out IntPtr format);
    [PreserveSig] int GetDevicePeriod(out long def, out long min);
    [PreserveSig] int Start();
    [PreserveSig] int Stop();
    [PreserveSig] int Reset();
    [PreserveSig] int SetEventHandle(IntPtr handle);
    [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
}

[ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioCaptureClient
{
    [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out long devicePosition, out long counterPosition);
    [PreserveSig] int ReleaseBuffer(uint frames);
    [PreserveSig] int GetNextPacketSize(out uint frames);
}

class Handler : IActivateAudioInterfaceCompletionHandler, IAgileObject
{
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation operation) { Done.Set(); }
}

static class Program
{
    [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
    static extern void ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path,
        [MarshalAs(UnmanagedType.LPStruct)] Guid iid, IntPtr parameters,
        IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation operation);

    [StructLayout(LayoutKind.Sequential)] struct ActivationParams { public int Type; public uint ProcessId; public int Mode; }
    [StructLayout(LayoutKind.Sequential)] struct PropVariant { public ushort vt, r1, r2, r3; public uint size; public IntPtr data; }
    [StructLayout(LayoutKind.Sequential, Pack = 2)]
    struct WaveFormat { public ushort tag, channels; public uint rate, bytesPerSecond; public ushort blockAlign, bits, extra; }

    static void Check(int hr, string what)
    {
        if (hr < 0) throw new Exception(what + " falhou: 0x" + hr.ToString("X8"));
    }

    static int Capture(uint pid, bool include)
    {
        var activation = new ActivationParams { Type = 1, ProcessId = pid, Mode = include ? 0 : 1 };
        IntPtr activationPtr = Marshal.AllocHGlobal(Marshal.SizeOf(activation));
        Marshal.StructureToPtr(activation, activationPtr, false);
        var variant = new PropVariant { vt = 65 /* VT_BLOB */, size = (uint)Marshal.SizeOf(activation), data = activationPtr };
        IntPtr variantPtr = Marshal.AllocHGlobal(Marshal.SizeOf(variant));
        Marshal.StructureToPtr(variant, variantPtr, false);

        var handler = new Handler();
        IActivateAudioInterfaceAsyncOperation operation;
        ActivateAudioInterfaceAsync("VAD\\Process_Loopback", typeof(IAudioClient).GUID, variantPtr, handler, out operation);
        if (!handler.Done.WaitOne(5000)) throw new Exception("o Windows não respondeu");
        int result; object activated;
        operation.GetActivateResult(out result, out activated);
        Check(result, "ativar a captura");
        var client = (IAudioClient)activated;

        var format = new WaveFormat { tag = 1, channels = 2, rate = 48000, bytesPerSecond = 192000, blockAlign = 4, bits = 16, extra = 0 };
        IntPtr formatPtr = Marshal.AllocHGlobal(Marshal.SizeOf(format));
        Marshal.StructureToPtr(format, formatPtr, false);
        const uint Loopback = 0x20000, EventCallback = 0x40000;
        Check(client.Initialize(0, Loopback | EventCallback, 2000000, 0, formatPtr, IntPtr.Zero), "preparar a captura");
        var ready = new AutoResetEvent(false);
        Check(client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle()), "evento");
        Guid captureId = typeof(IAudioCaptureClient).GUID;
        object service;
        Check(client.GetService(ref captureId, out service), "serviço de captura");
        var capture = (IAudioCaptureClient)service;
        Check(client.Start(), "iniciar");
        Console.Error.WriteLine("capturando");

        // Quem chamou fecha a entrada para encerrar.
        var stop = new Thread(() => { try { while (Console.OpenStandardInput().ReadByte() >= 0) { } } catch (Exception) { } Environment.Exit(0); });
        stop.IsBackground = true;
        stop.Start();

        Stream output = Console.OpenStandardOutput();
        byte[] buffer = new byte[192000];
        while (true)
        {
            ready.WaitOne(200);
            uint packet;
            Check(capture.GetNextPacketSize(out packet), "pacote");
            while (packet > 0)
            {
                IntPtr data; uint frames, flags; long a, b;
                Check(capture.GetBuffer(out data, out frames, out flags, out a, out b), "ler");
                int bytes = (int)Math.Min(frames * 4, buffer.Length);
                if ((flags & 2) != 0) Array.Clear(buffer, 0, bytes); // silêncio
                else Marshal.Copy(data, buffer, 0, bytes);
                Check(capture.ReleaseBuffer(frames), "liberar");
                output.Write(buffer, 0, bytes);
                Check(capture.GetNextPacketSize(out packet), "pacote");
            }
            output.Flush();
        }
    }

    // ---------- lista de programas ----------
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ProcessEntry
    {
        public uint size, usage, pid; public IntPtr heap; public uint module, threads, parent; public int priority; public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe;
    }
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);

    static void List()
    {
        var all = new Dictionary<uint, ProcessEntry>();
        IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
        var entry = new ProcessEntry();
        entry.size = (uint)Marshal.SizeOf(typeof(ProcessEntry));
        for (bool ok = Process32FirstW(snapshot, ref entry); ok; ok = Process32NextW(snapshot, ref entry)) all[entry.pid] = entry;

        var found = new Dictionary<uint, string[]>();
        string[] always = { "spotify", "deezer", "applemusic", "tidal", "vlc", "foobar2000" };
        foreach (Process p in Process.GetProcesses())
        {
            string name = p.ProcessName, title = "";
            try { title = p.MainWindowTitle; } catch (Exception) { }
            bool player = Array.IndexOf(always, name.ToLowerInvariant()) >= 0;
            if (title.Length == 0 && !player) continue;
            if (name == "Rpg Telepatia" || name == "TelepatiaAudio" || name == "TextInputHost" || name == "ApplicationFrameHost") continue;
            // Sobe até o primeiro processo com o mesmo nome: a captura inclui todos os filhos dele.
            uint pid = (uint)p.Id;
            ProcessEntry current;
            for (int i = 0; i < 20 && all.TryGetValue(pid, out current); i++)
            {
                ProcessEntry parent;
                if (all.TryGetValue(current.parent, out parent) && parent.exe == current.exe) pid = current.parent;
                else break;
            }
            if (!found.ContainsKey(pid) || found[pid][1].Length == 0) found[pid] = new[] { name, title };
        }
        var utf8 = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        foreach (var item in found)
            utf8.WriteLine(item.Key + "\t" + item.Value[0] + "\t" + item.Value[1].Replace('\t', ' ').Replace('\n', ' '));
        utf8.Flush();
    }

    // ---------- programa dono de uma janela ----------
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

    static int OwnerOf(long handle)
    {
        uint pid;
        if (GetWindowThreadProcessId(new IntPtr(handle), out pid) == 0 || pid == 0) return 1;
        var all = new Dictionary<uint, ProcessEntry>();
        IntPtr snapshot = CreateToolhelp32Snapshot(2, 0);
        var entry = new ProcessEntry();
        entry.size = (uint)Marshal.SizeOf(typeof(ProcessEntry));
        for (bool ok = Process32FirstW(snapshot, ref entry); ok; ok = Process32NextW(snapshot, ref entry)) all[entry.pid] = entry;
        ProcessEntry current;
        for (int i = 0; i < 20 && all.TryGetValue(pid, out current); i++)
        {
            ProcessEntry parent;
            if (all.TryGetValue(current.parent, out parent) && parent.exe == current.exe) pid = current.parent;
            else break;
        }
        Console.Out.WriteLine(pid);
        return 0;
    }

    [MTAThread]
    static int Main(string[] args)
    {
        try
        {
            if (args.Length == 1 && args[0] == "list") { List(); return 0; }
            if (args.Length == 2 && args[0] == "owner") return OwnerOf(long.Parse(args[1]));
            if (args.Length == 2 && (args[0] == "include" || args[0] == "exclude"))
                return Capture(uint.Parse(args[1]), args[0] == "include");
            Console.Error.WriteLine("uso: list | include PID | exclude PID");
            return 1;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine(ex.Message);
            return 2;
        }
    }
}
