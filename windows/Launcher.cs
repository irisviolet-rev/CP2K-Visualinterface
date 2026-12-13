using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("CP2K Studio")]
[assembly: AssemblyDescription("CP2K Studio local window launcher")]
[assembly: AssemblyProduct("CP2K Studio")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Launcher
{
    internal static Uri Page(string folder)
    {
        string path = Path.GetFullPath(Path.Combine(folder, "CP2K Studio.html"));
        Uri page = new Uri(path, UriKind.Absolute);
        if (!page.IsFile || page.IsUnc)
            throw new IOException("请将 CP2K Studio 解压到本机文件夹后运行。");
        return page;
    }

    private static bool TryBrowser(string relativePath, Uri page)
    {
        Environment.SpecialFolder[] folders = {
            Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.ProgramFiles,
            Environment.SpecialFolder.LocalApplicationData
        };
        foreach (Environment.SpecialFolder folder in folders)
        {
            string root = Environment.GetFolderPath(folder);
            if (String.IsNullOrEmpty(root)) continue;
            string browser = Path.Combine(root, relativePath);
            if (!File.Exists(browser)) continue;
            try
            {
                ProcessStartInfo info = new ProcessStartInfo(browser, "--app=\"" + page.AbsoluteUri + "\"");
                info.UseShellExecute = false;
                info.WorkingDirectory = Path.GetDirectoryName(browser);
                using (Process process = Process.Start(info))
                {
                    if (process != null) return true;
                }
            }
            catch (Win32Exception) { /* Try the next installation. */ }
        }
        return false;
    }

    [STAThread]
    private static int Main()
    {
        try
        {
            Uri page = Page(AppDomain.CurrentDomain.BaseDirectory);
            if (!File.Exists(page.LocalPath))
                throw new FileNotFoundException("请把 CP2K Studio.html 和 CP2K Studio.exe 放在同一个文件夹内。");
            if (!TryBrowser(@"Microsoft\Edge\Application\msedge.exe", page) &&
                !TryBrowser(@"Google\Chrome\Application\chrome.exe", page))
            {
                Process.Start(new ProcessStartInfo(page.AbsoluteUri) { UseShellExecute = true });
            }
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("无法打开 CP2K Studio。\n\n" + error.Message +
                "\n\n也可以用 Edge 或 Chrome 直接打开 CP2K Studio.html。",
                "CP2K Studio", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return 1;
        }
    }
}
