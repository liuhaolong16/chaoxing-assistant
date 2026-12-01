using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CxStudyLauncher
{
    public class MainForm : Form
    {
        TextBox txtCid, txtClz, txtCpi, txtRate, txtRatio;
        CheckBox chkHeaded;
        Label lblEngine, lblStatus, lblChapter, lblProgress, lblPid;
        TextBox log;
        Timer timer;
        string appDir, nodeExe, cliPath, cfgPath, statePath, version;

        public MainForm()
        {
            appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            nodeExe = Path.Combine(appDir, "runtime", "node.exe");
            if (!File.Exists(nodeExe)) nodeExe = "node";
            cliPath = Path.Combine(appDir, "toolkit", "src", "cli.mjs");
            cfgPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher.json");
            statePath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "watch", "state.json");
            version = ReadVersion();

            Text = "超星小助手 · 启动器 " + version;
            Width = 640; Height = 620;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9f);

            var head = new Label();
            head.Text = "超星小助手 · 启动器";
            head.Font = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold);
            head.SetBounds(18, 14, 380, 30);
            Controls.Add(head);

            lblEngine = new Label();
            lblEngine.Text = "引擎: " + (nodeExe == "node" ? "系统 node（PATH）" : nodeExe);
            lblEngine.SetBounds(20, 46, 590, 18);
            lblEngine.ForeColor = Color.DimGray;
            Controls.Add(lblEngine);

            var g1 = new GroupBox();
            g1.Text = "课程 / 账号";
            g1.SetBounds(16, 72, 600, 148);
            Controls.Add(g1);

            g1.Controls.Add(MkLabel("课程ID", 14, 30));
            txtCid = MkText(80, 26, 160); g1.Controls.Add(txtCid);
            g1.Controls.Add(MkLabel("班级ID", 260, 30));
            txtClz = MkText(326, 26, 160); g1.Controls.Add(txtClz);
            g1.Controls.Add(MkLabel("人名ID", 14, 66));
            txtCpi = MkText(80, 62, 160); g1.Controls.Add(txtCpi);
            g1.Controls.Add(MkLabel("倍速", 260, 66));
            txtRate = MkText(306, 62, 60); txtRate.Text = "2"; g1.Controls.Add(txtRate);
            g1.Controls.Add(MkLabel("达标比例", 380, 66));
            txtRatio = MkText(448, 62, 60); txtRatio.Text = "1"; g1.Controls.Add(txtRatio);
            chkHeaded = new CheckBox();
            chkHeaded.Text = "显示窗口（--headed，默认后台）";
            chkHeaded.SetBounds(80, 100, 280, 22);
            g1.Controls.Add(chkHeaded);
            var btnSave = MkBtn("保存配置", 380, 98, 100, 28);
            btnSave.Click += delegate { SaveConfig(); SetLog("配置已保存。"); };
            g1.Controls.Add(btnSave);

            var g2 = new GroupBox();
            g2.Text = "守护状态";
            g2.SetBounds(16, 228, 600, 130);
            Controls.Add(g2);
            lblStatus = MkLabel("状态: -", 14, 26); g2.Controls.Add(lblStatus);
            lblPid = MkLabel("PID: -", 300, 26); g2.Controls.Add(lblPid);
            lblChapter = MkLabel("当前章节: -", 14, 56); g2.Controls.Add(lblChapter);
            lblProgress = MkLabel("进度: -", 14, 86); g2.Controls.Add(lblProgress);

            var btnStart = MkBtn("开始挂课", 20, 372, 130, 40); btnStart.Font = new Font(Font.FontFamily, 10f, FontStyle.Bold);
            btnStart.BackColor = Color.FromArgb(0, 120, 212); btnStart.ForeColor = Color.White; btnStart.FlatStyle = FlatStyle.Flat;
            btnStart.Click += delegate { StartWatch(); };
            Controls.Add(btnStart);

            var btnStop = MkBtn("停止", 162, 372, 90, 40); btnStop.Click += delegate { StopWatch(); };
            Controls.Add(btnStop);

            var btnRefresh = MkBtn("刷新状态", 264, 372, 100, 40); btnRefresh.Click += delegate { RefreshState(); };
            Controls.Add(btnRefresh);

            var btnExt = MkBtn("装浏览器扩展", 376, 372, 120, 40); btnExt.Click += delegate { ShowExtensionHelp(); };
            Controls.Add(btnExt);

            var btnOpen = MkBtn("打开数据目录", 508, 372, 108, 40); btnOpen.Click += delegate { OpenDataDir(); };
            Controls.Add(btnOpen);

            var tip = new Label();
            tip.Text = "提示：挂课在本机后台跑，和窗口开不开无关；AI 可以直接用 cxa 命令控制同一个守护。";
            tip.SetBounds(20, 420, 600, 18);
            tip.ForeColor = Color.DimGray;
            Controls.Add(tip);

            log = new TextBox();
            log.Multiline = true; log.ScrollBars = ScrollBars.Vertical; log.ReadOnly = true;
            log.BackColor = Color.FromArgb(250, 250, 250);
            log.SetBounds(16, 444, 600, 130);
            Controls.Add(log);

            LoadConfig();
            RefreshState();
            SetLog("就绪。引擎: " + (nodeExe == "node" ? "系统 node" : "内置 node") + " · " + version);

            timer = new Timer(); timer.Interval = 3000;
            timer.Tick += delegate { RefreshState(); };
            timer.Start();
        }

        Label MkLabel(string t, int x, int y) { var l = new Label(); l.Text = t; l.SetBounds(x, y, 70, 20); return l; }
        TextBox MkText(int x, int y, int w) { var t = new TextBox(); t.SetBounds(x, y, w, 24); return t; }
        Button MkBtn(string t, int x, int y, int w, int h) { var b = new Button(); b.Text = t; b.SetBounds(x, y, w, h); return b; }

        string ReadVersion()
        {
            try
            {
                string bi = Path.Combine(appDir, "BUILD-INFO.json");
                if (File.Exists(bi))
                {
                    var m = Regex.Match(File.ReadAllText(bi), "\"pkgVersion\"\\s*:\\s*\"([^\"]+)\"");
                    if (m.Success) return m.Groups[1].Value;
                }
            }
            catch { }
            return "";
        }

        void SetLog(string s)
        {
            log.AppendText("[" + DateTime.Now.ToString("HH:mm:ss") + "] " + s + Environment.NewLine);
        }

        string RunCli(string args, int timeoutMs)
        {
            var psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + cliPath + "\" " + args;
            psi.WorkingDirectory = appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            var p = new Process();
            p.StartInfo = psi;
            p.Start();
            string o = p.StandardOutput.ReadToEnd();
            string e = p.StandardError.ReadToEnd();
            if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return "TIMEOUT"; }
            string all = (o + "\n" + e).Trim();
            return all;
        }

        void LoadConfig()
        {
            try
            {
                if (!File.Exists(cfgPath)) return;
                var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(cfgPath));
                txtCid.Text = S(d, "cid"); txtClz.Text = S(d, "clz"); txtCpi.Text = S(d, "cpi");
                txtRate.Text = S(d, "rate"); txtRatio.Text = S(d, "ratio");
                chkHeaded.Checked = S(d, "headed") == "true";
            }
            catch { }
        }

        string S(Dictionary<string, object> d, string k)
        {
            object v; if (d != null && d.TryGetValue(k, out v) && v != null) return v.ToString();
            return "";
        }

        void SaveConfig()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(cfgPath));
                var d = new Dictionary<string, object>();
                d["cid"] = txtCid.Text.Trim(); d["clz"] = txtClz.Text.Trim(); d["cpi"] = txtCpi.Text.Trim();
                d["rate"] = txtRate.Text.Trim(); d["ratio"] = txtRatio.Text.Trim(); d["headed"] = chkHeaded.Checked ? "true" : "false";
                File.WriteAllText(cfgPath, new JavaScriptSerializer().Serialize(d), Encoding.UTF8);
            }
            catch (Exception ex) { SetLog("保存失败: " + ex.Message); }
        }

        void StartWatch()
        {
            if (txtCid.Text.Trim() == "" || txtClz.Text.Trim() == "" || txtCpi.Text.Trim() == "")
            { SetLog("缺参数：课程ID / 班级ID / 人名ID 都要填（cxa courses --json 能查）。"); return; }
            SaveConfig();
            string a = "watch start --cid " + txtCid.Text.Trim() + " --clz " + txtClz.Text.Trim() + " --cpi " + txtCpi.Text.Trim()
                     + " --rate " + txtRate.Text.Trim() + " --ratio " + txtRatio.Text.Trim();
            if (chkHeaded.Checked) a += " --headed";
            SetLog("启动: cxa " + a);
            SetLog(RunCli(a, 25000));
            RefreshState();
        }

        void StopWatch()
        {
            SetLog("停止: cxa watch stop");
            SetLog(RunCli("watch stop", 15000));
            RefreshState();
        }

        void RefreshState()
        {
            try
            {
                if (!File.Exists(statePath))
                {
                    lblStatus.Text = "状态: 未启动"; lblPid.Text = "PID: -";
                    lblChapter.Text = "当前章节: -"; lblProgress.Text = "进度: -";
                    return;
                }
                string raw = File.ReadAllText(statePath);
                var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(raw);
                string st = S(d, "status"); string pid = S(d, "pid");
                lblStatus.Text = "状态: " + (st == "" ? "?" : st);
                lblStatus.ForeColor = (st == "running" || st == "playing") ? Color.ForestGreen : Color.DimGray;
                lblPid.Text = "PID: " + pid;

                string title = "", cur = "";
                object cobj;
                if (d.TryGetValue("current", out cobj) && cobj is Dictionary<string, object>)
                {
                    var c = (Dictionary<string, object>)cobj;
                    title = S(c, "title");
                    string t = S(c, "t"), dur = S(c, "dur");
                    cur = (title == "" ? "" : title + "  ") + (dur == "" ? "" : t + " / " + dur + "s");
                }
                lblChapter.Text = "当前章节: " + (cur == "" ? "-" : cur);

                string done = "?", skip = "?", fail = "?";
                object arr;
                if (d.TryGetValue("done", out arr) && arr is object[]) done = ((object[])arr).Length.ToString();
                if (d.TryGetValue("skipped", out arr) && arr is object[]) skip = ((object[])arr).Length.ToString();
                if (d.TryGetValue("failed", out arr) && arr is object[]) fail = ((object[])arr).Length.ToString();
                lblProgress.Text = "进度: 完成 " + done + " · 跳过 " + skip + " · 失败 " + fail;
            }
            catch (Exception ex) { lblStatus.Text = "状态: 读取失败"; SetLog("状态读取失败: " + ex.Message); }
        }

        void ShowExtensionHelp()
        {
            SaveConfig();
            string path = Path.Combine(appDir, "extension");
            Clipboard.SetText(path);
            var r = MessageBox.Show(
                "浏览器扩展目录（已复制到剪贴板）：\n" + path + "\n\n" +
                "装法（豆包浏览器里一次性）：\n" +
                "1. 地址栏打开 doubao://extensions\n" +
                "2. 打开右上角“开发者模式”\n" +
                "3. 点“加载未打包的扩展程序”，粘贴上面的路径\n\n" +
                "要现在打开豆包浏览器吗？",
                "装浏览器扩展", MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (r == DialogResult.Yes)
            {
                try { Process.Start("Doubao.exe", "doubao://extensions"); }
                catch { try { Process.Start("doubao://extensions"); } catch { } }
            }
        }

        void OpenDataDir()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy");
            Directory.CreateDirectory(dir);
            Process.Start("explorer.exe", dir);
        }
    }

    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            bool selftest = false;
            foreach (string a in args) if (a == "--selftest") selftest = true;
            if (selftest)
            {
                var sb = new StringBuilder();
                string dir = AppDomain.CurrentDomain.BaseDirectory;
                string node = Path.Combine(dir, "runtime", "node.exe");
                string cli = Path.Combine(dir, "toolkit", "src", "cli.mjs");
                sb.AppendLine("dir=" + dir);
                sb.AppendLine("node=" + (File.Exists(node) ? node : "MISSING(use PATH)"));
                sb.AppendLine("cli=" + (File.Exists(cli) ? cli : "MISSING"));
                string state = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "watch", "state.json");
                sb.AppendLine("state=" + (File.Exists(state) ? state : "MISSING"));
                try
                {
                    var psi = new ProcessStartInfo(node, "\"" + cli + "\" watch status --json");
                    psi.UseShellExecute = false; psi.CreateNoWindow = true; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true; psi.StandardOutputEncoding = Encoding.UTF8;
                    var pr = Process.Start(psi); string o = pr.StandardOutput.ReadToEnd(); pr.WaitForExit(15000);
                    sb.AppendLine("watch=" + o.Trim());
                }
                catch (Exception ex) { sb.AppendLine("watch=ERROR " + ex.Message); }
                string outFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher-selftest.txt");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile));
                File.WriteAllText(outFile, sb.ToString(), Encoding.UTF8);
                Environment.Exit(0);
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }
}



