using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

namespace CxStudySetup
{
    public class SetupForm : Form
    {
        ProgressBar bar;
        Label lbl;
        string dst;
        bool allowCDrive;
        bool silent;

        // 默认落 D 盘：本机硬规则是「字节只落 D/E」，不再默认写 %LOCALAPPDATA%（C 盘）。
        // 要装 C 盘必须显式 --allow-c-drive，装完在 .install-path 里留痕。
        const string DefaultDest = @"D:\DeepSeek\cxstudy-app";

        /// <summary>解析 --dest / --allow-c-drive；不认识的参数直接忽略（WPF/ClickOnce 也会塞参数）。</summary>
        void ParseArgs()
        {
            string[] argv = Environment.GetCommandLineArgs();
            for (int i = 0; i < argv.Length; i++)
            {
                string a = argv[i];
                if (a == "--dest" && i + 1 < argv.Length) dst = argv[++i];
                else if (a.StartsWith("--dest=")) dst = a.Substring("--dest=".Length);
                else if (a == "--allow-c-drive") allowCDrive = true;
            }
            if (string.IsNullOrEmpty(dst)) dst = DefaultDest;
            dst = Path.GetFullPath(dst);
        }

        /// <summary>目标目录落在 C 盘时拦住（除非显式放行）。返回 null 表示放行，否则是拒绝理由。</summary>
        string CDriveRefusal()
        {
            string root = Path.GetPathRoot(dst) ?? "";
            bool onC = root.Length >= 2 && (root[0] == 'C' || root[0] == 'c');
            if (!onC || allowCDrive) return null;
            return "拒绝安装到 C 盘: " + dst + "\n\n本机规则：字节只落 D/E 盘。\n"
                 + "• 改用 --dest D:\\某个目录，或\n"
                 + "• 确实要装 C 盘时显式加 --allow-c-drive";
        }

        public SetupForm()
        {
            ParseArgs();
            Text = "超星小助手 · 安装";
            Width = 520; Height = 200;
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false;
            Font = new System.Drawing.Font("Microsoft YaHei UI", 9f);

            var title = new Label();
            title.Text = "超星小助手 · 安装到本机";
            title.Font = new System.Drawing.Font("Microsoft YaHei UI", 13f, System.Drawing.FontStyle.Bold);
            title.SetBounds(20, 16, 420, 26);
            Controls.Add(title);

            lbl = new Label();
            lbl.Text = "准备解压引擎…";
            lbl.SetBounds(20, 52, 470, 20);
            Controls.Add(lbl);

            bar = new ProgressBar();
            bar.SetBounds(20, 78, 470, 20);
            bar.Minimum = 0; bar.Maximum = 100;
            Controls.Add(bar);

            var tip = new Label();
            tip.Text = "安装目录: " + dst + "（学习数据在服务端，不在这里）";
            tip.SetBounds(20, 108, 470, 18);
            tip.ForeColor = System.Drawing.Color.DimGray;
            Controls.Add(tip);

            var btn = new Button();
            btn.Text = "开始安装";
            btn.SetBounds(390, 136, 100, 32);
            btn.Click += delegate { btn.Enabled = false; System.Threading.ThreadPool.QueueUserWorkItem(delegate { Install(); }); };
            Controls.Add(btn);

            bool silent = false;
            foreach (string a in Environment.GetCommandLineArgs()) if (a == "--silent") silent = true;
            this.silent = silent;
            this.Shown += delegate { if (silent) { btn.Enabled = false; System.Threading.ThreadPool.QueueUserWorkItem(delegate { Install(); }); } };

            var cancel = new Button();
            cancel.Text = "取消";
            cancel.SetBounds(280, 136, 100, 32);
            cancel.Click += delegate { Close(); };
            Controls.Add(cancel);
        }

        void SetStatus(string s, int pct)
        {
            BeginInvoke(new Action(delegate { lbl.Text = s; bar.Value = Math.Min(100, Math.Max(0, pct)); }));
        }

        void Install()
        {
            try
            {
                // dst 已在 ParseArgs() 里算好（默认 D 盘）；这里不再覆盖，只做 C 盘拦截。
                string refusal = CDriveRefusal();
                if (refusal != null)
                {
                    if (silent) { Console.Error.WriteLine(refusal); Environment.Exit(2); }
                    BeginInvoke(new Action(delegate { MessageBox.Show(this, refusal, "已拒绝", MessageBoxButtons.OK, MessageBoxIcon.Warning); }));
                    return;
                }
                SetStatus("解压引擎到 " + dst, 5);
                Directory.CreateDirectory(dst);

                // 留痕：卸载脚本靠这个文件找安装目录（不再假设 %LOCALAPPDATA%）
                File.WriteAllText(Path.Combine(dst, ".install-path"), dst + Environment.NewLine, Encoding.UTF8);

                string tmp = Path.Combine(Path.GetTempPath(), "cxstudy-payload-" + Guid.NewGuid().ToString("N") + ".zip");
                using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
                using (var f = File.Create(tmp)) { s.CopyTo(f); }

                SetStatus("解压中（约 35MB，首次会慢一点）…", 20);
                using (var zip = ZipFile.OpenRead(tmp))
                {
                    int total = zip.Entries.Count, i = 0;
                    foreach (var e in zip.Entries)
                    {
                        string rel = e.FullName.Replace('\\', '/');
                        if (rel.StartsWith("cxstudy-assistant/")) rel = rel.Substring("cxstudy-assistant/".Length);
                        if (rel == "" || rel.EndsWith("/")) continue;
                        string target = Path.Combine(dst, rel);
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        if (e.Name != "") e.ExtractToFile(target, true);
                        i++;
                        if (i % 200 == 0) SetStatus("解压 " + i + " / " + total, 20 + (int)(60.0 * i / total));
                    }
                }
                File.Delete(tmp);

                SetStatus("创建快捷方式…", 85);
                string launcher = Path.Combine(dst, "Launcher.exe");
                Process.Start("powershell", "-NoProfile -ExecutionPolicy Bypass -Command \"$d='" + dst.Replace("'", "''") + "'; $w=New-Object -ComObject WScript.Shell; foreach($dir in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){ $s=$w.CreateShortcut((Join-Path $dir 'cxstudy.lnk')); $s.TargetPath=(Join-Path $d 'Launcher.exe'); $s.WorkingDirectory=$d; $s.Save() }\"").WaitForExit();

                SetStatus("完成，正在启动…", 100);
                Process.Start(launcher);
                if (silent) { Console.WriteLine("installed: " + dst); Environment.Exit(0); }
                BeginInvoke(new Action(delegate { MessageBox.Show(this, "装好了。桌面/开始菜单有 cxstudy 快捷方式。", "完成", MessageBoxButtons.OK, MessageBoxIcon.Information); Close(); }));
            }
            catch (Exception ex)
            {
                if (silent) { Console.Error.WriteLine("install failed: " + ex.Message); Environment.Exit(1); }
                BeginInvoke(new Action(delegate { MessageBox.Show(this, "安装失败: " + ex.Message, "失败", MessageBoxButtons.OK, MessageBoxIcon.Error); }));
            }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }
    }
}



