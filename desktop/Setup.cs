// Instalador do Rpg Telepatia (por usuário, sem pedir administrador).
// Opções para testes: /silent  /dir=PASTA (não cria atalhos nem registro).
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup
{
    const string Name = "Rpg Telepatia";
    const string ExeName = "Rpg Telepatia.exe";
    const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\RpgTelepatia";

    static string DefaultDir
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", Name); }
    }

    static string Shortcut(Environment.SpecialFolder folder)
    {
        return Path.Combine(Environment.GetFolderPath(folder), Name + ".lnk");
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool silent = false, uninstall = false, test = false, relaunch = false;
        string dir = DefaultDir;
        foreach (string a in args)
        {
            if (a == "/silent") silent = true;
            else if (a == "/uninstall") uninstall = true;
            else if (a == "/relaunch") relaunch = true; // atualização automática
            else if (a.StartsWith("/dir=")) { dir = Path.GetFullPath(a.Substring(5)); test = true; }
        }
        try
        {
            if (uninstall) return Uninstall(silent);
            if (!silent && MessageBox.Show("Instalar o Rpg Telepatia neste computador?", Name,
                    MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 1;
            if (relaunch) System.Threading.Thread.Sleep(1500); // espera o programa fechar
            Install(dir, test);
            if (relaunch) Process.Start(Path.Combine(dir, ExeName));
            if (!silent)
            {
                MessageBox.Show("Instalado! O atalho está na área de trabalho.", Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
                Process.Start(Path.Combine(dir, ExeName));
            }
            return 0;
        }
        catch (Exception ex)
        {
            if (!silent) MessageBox.Show("Não foi possível concluir:\n" + ex.Message, Name, MessageBoxButtons.OK, MessageBoxIcon.Error);
            else Console.Error.WriteLine(ex);
            return 2;
        }
    }

    static void CloseRunning(string dir)
    {
        foreach (Process p in Process.GetProcessesByName(Name))
        {
            try
            {
                if (p.MainModule.FileName.StartsWith(dir + "\\", StringComparison.OrdinalIgnoreCase))
                {
                    p.Kill();
                    p.WaitForExit(5000);
                }
            }
            catch (Exception) { /* processo já encerrado */ }
        }
    }

    static void Install(string dir, bool test)
    {
        CloseRunning(dir);
        // Só apaga a pasta se for uma instalação anterior nossa.
        if (Directory.Exists(dir) && File.Exists(Path.Combine(dir, ExeName))) Directory.Delete(dir, true);
        else if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length > 0)
            throw new IOException("A pasta de destino não está vazia: " + dir);
        Directory.CreateDirectory(dir);

        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
        using (ZipArchive zip = new ZipArchive(s, ZipArchiveMode.Read))
            zip.ExtractToDirectory(dir);

        if (test) return;

        string self = Path.Combine(dir, "Desinstalar.exe");
        File.Copy(Assembly.GetExecutingAssembly().Location, self, true);
        string exe = Path.Combine(dir, ExeName);
        string ico = Path.Combine(dir, @"resources\app\icon.ico");
        MakeShortcut(Shortcut(Environment.SpecialFolder.DesktopDirectory), exe, ico, dir);
        MakeShortcut(Shortcut(Environment.SpecialFolder.Programs), exe, ico, dir);
        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            k.SetValue("DisplayName", Name);
            k.SetValue("DisplayVersion", "1.7.0");
            k.SetValue("DisplayIcon", ico);
            k.SetValue("InstallLocation", dir);
            k.SetValue("UninstallString", "\"" + self + "\" /uninstall");
            k.SetValue("NoModify", 1, RegistryValueKind.DWord);
            k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    static void MakeShortcut(string path, string target, string icon, string workDir)
    {
        object shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        object link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { path });
        Set(link, "TargetPath", target);
        Set(link, "IconLocation", icon);
        Set(link, "WorkingDirectory", workDir);
        link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
    }

    static void Set(object o, string property, string value)
    {
        o.GetType().InvokeMember(property, BindingFlags.SetProperty, null, o, new object[] { value });
    }

    static int Uninstall(bool silent)
    {
        string dir;
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(UninstallKey))
            dir = k == null ? null : k.GetValue("InstallLocation") as string;
        if (dir == null || !File.Exists(Path.Combine(dir, ExeName))) return 1;
        if (!silent && MessageBox.Show("Remover o Rpg Telepatia?", Name,
                MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return 1;
        CloseRunning(dir);
        File.Delete(Shortcut(Environment.SpecialFolder.DesktopDirectory));
        File.Delete(Shortcut(Environment.SpecialFolder.Programs));
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        // A pasta é apagada depois que este programa fechar.
        ProcessStartInfo cmd = new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + dir + "\"");
        cmd.CreateNoWindow = true;
        cmd.UseShellExecute = false;
        cmd.WorkingDirectory = Path.GetTempPath();
        Process.Start(cmd);
        return 0;
    }
}
