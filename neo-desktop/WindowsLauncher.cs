using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Neo Builder 1.1")]
[assembly: AssemblyProduct("Neo Builder 1.1")]
[assembly: AssemblyFileVersion("1.1.0.11")]

internal static class Launcher
{
    [STAThread]
    private static int Main(string[] args)
    {
        try
        {
            string root = AppDomain.CurrentDomain.BaseDirectory;
            string electron = RequireFile(root, @"electron\electron.exe");
            string entry = RequireFile(root, @"desktop\main.cjs");
            RequireFile(root, @"runtime\node.exe");
            RequireFile(root, @"pipeline\neo-desktop\renderer\index.html");

            RequireFile(root, @"pipeline\node_modules\three\package.json");

            if (args.Length == 1 && args[0] == "--verify-layout")
                return 0;

            using (Process desktop = Process.Start(new ProcessStartInfo
            {
                FileName = electron,
                Arguments = "\"" + entry + "\" --skip-update",
                WorkingDirectory = root,
                UseShellExecute = false,
            }))
            {
                desktop.WaitForExit();
                return desktop.ExitCode;
            }
        }
        catch (Exception error)
        {
            if (!(args.Length == 1 && args[0] == "--verify-layout"))
                MessageBox.Show(error.Message, "Neo Builder 1.1", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static string RequireFile(string root, string relative)
    {
        string path = Path.Combine(root, relative);
        if (!File.Exists(path))
            throw new FileNotFoundException("Missing runtime file: " + relative);
        return path;
    }
}
