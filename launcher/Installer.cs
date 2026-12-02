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

        // 默认落点：优先非 C 盘（本机规则「字节只落 D/E」），**但必须能在没有 D 盘的机器上装**。
        // 0.17.0~0.19.2 把默认写死成 D:\DeepSeek\cxstudy-app —— 别人的机器很可能没有 D 盘，
        // 那样双击安装会直接抛「找不到路径」。所以改成探测：D → E → 最后才回退到用户目录（C 盘，
        // 并在界面上明说这是回退，不再静默）。
        string DefaultDest()
        {
            foreach (string letter in new string[] { "D", "E" })
            {
                string root = letter + ":\\";
                try
                {
                    if (!Directory.Exists(root)) continue;
                    // 真写一次才叫「可用」：只判存在会把「盘在但只读/无权限」当成能用
                    string probe = Path.Combine(root, "DeepSeek");
                    Directory.CreateDirectory(probe);
                    return Path.Combine(probe, "cxstudy-app");
                }
                catch { }
            }
            // 回退：Windows 惯例位置。这里会落在 C 盘，属于「软件装不上别的地方」的例外，
            // 界面上会显式提示，且装完 .install-path 里留有记录。
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy-assistant", "app");
        }

        /// <summary>默认落点是否因为找不到 D/E 盘而回退到了用户目录（C 盘）。</summary>
        bool fellBackToUserProfile;

        /// <summary>--print-dest 用：返回算好的安装目录（不启动界面）。</summary>
        public string DestForPrint { get { return dst; } }

        /// <summary>解析 --dest / --allow-c-drive / --print-dest；不认识的参数直接忽略（WPF/ClickOnce 也会塞参数）。</summary>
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
            if (string.IsNullOrEmpty(dst))
            {
                string d = DefaultDest();
                fellBackToUserProfile = !(d.Length >= 2 && (d[0] == 'D' || d[0] == 'd' || d[0] == 'E' || d[0] == 'e'));
                dst = d;
                // 回退到 C 盘时自动放行（这是「没得选」的回退，不是用户主动选 C 盘）
                if (fellBackToUserProfile) allowCDrive = true;
            }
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
            try { Icon = System.Drawing.Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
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
            tip.Text = "安装目录: " + dst + "（学习数据在服务端，不在这里）"
                     + (fellBackToUserProfile ? "\n注意：没找到 D/E 盘，已回退到用户目录（C 盘）。想换位置用 --dest <目录>。" : "");
            tip.SetBounds(20, 104, 560, 34);
            tip.ForeColor = fellBackToUserProfile ? System.Drawing.Color.DarkOrange : System.Drawing.Color.DimGray;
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
                Process.Start("powershell", "-NoProfile -ExecutionPolicy Bypass -Command \"$d='" + dst.Replace("'", "''") + "'; $w=New-Object -ComObject WScript.Shell; foreach($dir in @([Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs'))){ $s=$w.CreateShortcut((Join-Path $dir '超星小助手.lnk')); $s.TargetPath=(Join-Path $d 'Launcher.exe'); $s.WorkingDirectory=$d; $s.IconLocation=(Join-Path $d 'Launcher.exe') + ',0'; $s.Description='超星小助手 - 学习通课程助手'; $s.Save(); $old=Join-Path $dir 'cxstudy.lnk'; if(Test-Path $old){Remove-Item $old -Force} }\"").WaitForExit();

                SetStatus("完成，正在启动…", 100);
                Process.Start(launcher);
                if (silent) { Console.WriteLine("installed: " + dst); Environment.Exit(0); }
                BeginInvoke(new Action(delegate { MessageBox.Show(this, "装好了。桌面和开始菜单里有“超星小助手”快捷方式。", "完成", MessageBoxButtons.OK, MessageBoxIcon.Information); Close(); }));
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
            // --print-dest：只算默认落点就退出，供出包门/AI 核对「别人的机器会装到哪」。
            // 判据是可判红的：把 D/E 判成不可用，输出必须变成用户目录。
            foreach (string a in Environment.GetCommandLineArgs())
            {
                if (a == "--print-dest")
                {
                    var f = new SetupForm();
                    Console.WriteLine("dest=" + f.DestForPrint);
                    Console.WriteLine("fellBackToUserProfile=" + (f.DestForPrint.IndexOf("\\AppData\\", StringComparison.OrdinalIgnoreCase) >= 0));
                    Environment.Exit(0);
                }
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }
    }
}



