using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace NirvanaBrowser
{
    internal static class Program
    {
        private const string ExtensionFileName = "nirvana-core@nirvanabrowser.app.xpi";
        private const string VersionMarkerName = "nirvana_version.txt";

        [STAThread]
        private static void Main(string[] args)
        {
            try
            {
                string baseDir = AppDomain.CurrentDomain.BaseDirectory;
                string geckoExe = Path.Combine(baseDir, "gecko", "firefox.exe");
                if (!File.Exists(geckoExe))
                {
                    string lowerBase = baseDir.ToLowerInvariant();
                    if (lowerBase.Contains("\\appdata\\local\\temp\\") && lowerBase.Contains(".zip"))
                    {
                        MessageBox.Show(
                            "Please right-click the ZIP file and select 'Extract All...' before launching NirvanaBrowser.exe.",
                            "Nirvana Browser",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Warning
                        );
                        return;
                    }
                    MessageBox.Show(
                        "Nirvana Gecko engine binary was not found at:\n" + geckoExe,
                        "Nirvana Browser",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return;
                }

                string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string profileDir = Path.Combine(localAppData, "NirvanaBrowser", "Profile");
                string chromeDir = Path.Combine(profileDir, "chrome");
                string extensionsDir = Path.Combine(profileDir, "extensions");
                Directory.CreateDirectory(profileDir);
                Directory.CreateDirectory(chromeDir);
                Directory.CreateDirectory(extensionsDir);

                string templateDir = Path.Combine(baseDir, "nirvana-profile-template");
                SeedProfileIfNeeded(templateDir, profileDir, chromeDir, extensionsDir);

                StringBuilder argBuilder = new StringBuilder();
                argBuilder.Append("-no-remote -name ");
                argBuilder.Append(QuoteArg("Nirvana Browser"));
                argBuilder.Append(" -profile ");
                argBuilder.Append(QuoteArg(profileDir));

                if (args != null)
                {
                    for (int i = 0; i < args.Length; i++)
                    {
                        if (!string.IsNullOrEmpty(args[i]))
                        {
                            argBuilder.Append(" ");
                            argBuilder.Append(QuoteArg(args[i]));
                        }
                    }
                }

                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = geckoExe;
                psi.Arguments = argBuilder.ToString();
                psi.WorkingDirectory = Path.GetDirectoryName(geckoExe);
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;

                Process.Start(psi);
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "Failed to launch Nirvana Browser:\n" + ex.Message,
                    "Nirvana Browser",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
            }
        }

        private static void SeedProfileIfNeeded(string templateDir, string profileDir, string chromeDir, string extensionsDir)
        {
            if (!Directory.Exists(templateDir))
            {
                return;
            }

            string templateVersionPath = Path.Combine(templateDir, VersionMarkerName);
            string profileVersionPath = Path.Combine(profileDir, VersionMarkerName);

            string templateVersion = File.Exists(templateVersionPath)
                ? File.ReadAllText(templateVersionPath).Trim()
                : "4.0.1.0";
            string profileVersion = File.Exists(profileVersionPath)
                ? File.ReadAllText(profileVersionPath).Trim()
                : string.Empty;

            bool needsUpdate = !string.Equals(templateVersion, profileVersion, StringComparison.Ordinal);

            string srcUserJs = Path.Combine(templateDir, "user.js");
            string dstUserJs = Path.Combine(profileDir, "user.js");
            if (File.Exists(srcUserJs) && (needsUpdate || !File.Exists(dstUserJs)))
            {
                File.Copy(srcUserJs, dstUserJs, true);
            }

            string srcCss = Path.Combine(templateDir, "chrome", "userChrome.css");
            string dstCss = Path.Combine(chromeDir, "userChrome.css");
            if (File.Exists(srcCss) && (needsUpdate || !File.Exists(dstCss)))
            {
                File.Copy(srcCss, dstCss, true);
            }

            string srcXpi = Path.Combine(templateDir, "extensions", ExtensionFileName);
            string dstXpi = Path.Combine(extensionsDir, ExtensionFileName);
            if (File.Exists(srcXpi) && (needsUpdate || !File.Exists(dstXpi)))
            {
                File.Copy(srcXpi, dstXpi, true);
            }

            if (needsUpdate)
            {
                File.WriteAllText(profileVersionPath, templateVersion, Encoding.UTF8);
            }
        }

        private static string QuoteArg(string arg)
        {
            if (string.IsNullOrEmpty(arg))
            {
                return "\"\"";
            }
            if (arg.IndexOfAny(new char[] { ' ', '\t', '"' }) == -1)
            {
                return arg;
            }
            return "\"" + arg.Replace("\"", "\\\"") + "\"";
        }
    }
}
