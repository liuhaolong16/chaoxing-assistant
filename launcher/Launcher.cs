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
            Width = 700; Height = 660;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9f);
            MinimumSize = new Size(700, 620);

            var head = new Label();
            head.Text = "超星小助手 · 启动器";
            head.Font = new Font("Microsoft YaHei UI", 15f, FontStyle.Bold);
            head.SetBounds(18, 14, 380, 30);
            Controls.Add(head);

            // 引擎那一行可能很长（C:\Users\…\runtime\node.exe）。0.16.0 把它整条塞进 590px，
            // 结果被窗口右边切掉、还压在分组框边框上。改成：中段省略 + 悬停看全路径。
            string engineText = nodeExe == "node" ? "系统 node（PATH）" : Shorten(nodeExe, 64);
            lblEngine = new Label();
            lblEngine.Text = "引擎: " + engineText;
            lblEngine.SetBounds(20, 46, 650, 18);
            lblEngine.AutoEllipsis = true;
            lblEngine.ForeColor = Color.DimGray;
            var tipEngine = new ToolTip();
            tipEngine.SetToolTip(lblEngine, nodeExe == "node" ? "系统 PATH 里的 node" : nodeExe);
            Controls.Add(lblEngine);

            var g1 = new GroupBox();
            g1.Text = "课程 / 账号";
            g1.SetBounds(16, 72, 660, 148);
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
            var btnSave = MkBtn("保存配置", 540, 98, 100, 28);
            btnSave.Click += delegate { SaveConfig(); SetLog("配置已保存。"); };
            g1.Controls.Add(btnSave);

            var g2 = new GroupBox();
            g2.Text = "守护状态";
            g2.SetBounds(16, 228, 660, 130);
            Controls.Add(g2);
            lblStatus = MkValue("状态: -", 14, 26, 300); g2.Controls.Add(lblStatus);
            lblPid = MkValue("PID: -", 340, 26, 300); g2.Controls.Add(lblPid);
            lblChapter = MkValue("当前章节: -", 14, 56, 630); g2.Controls.Add(lblChapter);
            lblProgress = MkValue("进度: -", 14, 86, 630); g2.Controls.Add(lblProgress);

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

            var btnOpen = MkBtn("打开数据目录", 528, 372, 128, 40); btnOpen.Click += delegate { OpenDataDir(); };
            Controls.Add(btnOpen);

            var tip = new Label();
            tip.Text = "提示：挂课在本机后台跑，和窗口开不开无关；AI 可以直接用 cxa 命令控制同一个守护。";
            tip.SetBounds(20, 420, 650, 18);
            tip.ForeColor = Color.DimGray;
            Controls.Add(tip);

            log = new TextBox();
            log.Multiline = true; log.ScrollBars = ScrollBars.Vertical; log.ReadOnly = true;
            log.BackColor = Color.FromArgb(250, 250, 250);
            log.SetBounds(16, 444, 660, 150);
            Controls.Add(log);

            LoadConfig();
            RefreshState();
            SetLog("就绪。引擎: " + (nodeExe == "node" ? "系统 node" : "内置 node") + " · " + version);

            timer = new Timer(); timer.Interval = 3000;
            timer.Tick += delegate { RefreshState(); };
            timer.Start();
        }

        Label MkLabel(string t, int x, int y) { var l = new Label(); l.Text = t; l.SetBounds(x, y, 70, 20); return l; }

        /// <summary>值标签：自动宽度 + 超长省略号。原来的 MkLabel 固定 70px，
        /// 「状态: running」「进度: 完成 12 · 跳过 3 · 失败 0」都会被拦腰截断（0.16.0 实拍可见）。</summary>
        Label MkValue(string t, int x, int y, int w)
        {
            var l = new Label();
            l.Text = t;
            l.SetBounds(x, y, w, 20);
            l.AutoSize = false;
            l.AutoEllipsis = true;
            return l;
        }
        TextBox MkText(int x, int y, int w) { var t = new TextBox(); t.SetBounds(x, y, w, 24); return t; }
        Button MkBtn(string t, int x, int y, int w, int h) { var b = new Button(); b.Text = t; b.SetBounds(x, y, w, h); return b; }

        /// <summary>递归列出所有子控件（--uicheck 用）。</summary>
        static IEnumerable<Control> Walk(Control root)
        {
            foreach (Control c in root.Controls)
            {
                yield return c;
                foreach (var d in Walk(c)) yield return d;
            }
        }

        /// <summary>把 JSON 值当集合数个数（数组/ArrayList 都能数）。数不了返回 "?"，不假装是 0。</summary>
        static string CountOf(object v)
        {
            var c = v as System.Collections.ICollection;
            return c == null ? "?" : c.Count.ToString();
        }

        /// <summary>中段省略：本地数据目录那种长路径会把窗口顶破。</summary>
        string Shorten(string s, int max)
        {
            if (string.IsNullOrEmpty(s) || s.Length <= max) return s;
            int keep = (max - 3) / 2;
            return s.Substring(0, keep) + "..." + s.Substring(s.Length - keep);
        }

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
                // 状态显示中文：0.16.0 直接显示 state.json 里的英文（running/stopped），
                // 与界面其它中文混在一起，用户看不出「到底在不在跑」。
                string stCn = st == "running" ? "运行中"
                            : st == "stopped" ? "已停止"
                            : st == "playing" ? "播放中"
                            : st;
                lblStatus.Text = "状态: " + (stCn == "" ? "?" : stCn);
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

                // done/skipped/failed 在 state.json 里是**数组**，不是数字。
                // JavaScriptSerializer 反序列化成 ArrayList 而不是 object[]，
                // 所以这里必须按 ICollection 判（用 `is object[]` 时全部落空 → 界面显示「完成 ?」，实拍踩到）。
                string done = "-", skip = "-", fail = "-";
                object arr;
                if (d.TryGetValue("done", out arr)) done = CountOf(arr);
                if (d.TryGetValue("skipped", out arr)) skip = CountOf(arr);
                if (d.TryGetValue("failed", out arr)) fail = CountOf(arr);

                // 再取平台侧的总数（progress.done / progress.total），这才是「过任务点」的记账口径
                string pDone = "", pTotal = "";
                object pobj;
                if (d.TryGetValue("progress", out pobj) && pobj is Dictionary<string, object>)
                {
                    var p = (Dictionary<string, object>)pobj;
                    pDone = S(p, "done"); pTotal = S(p, "total");
                }
                string head = (pDone != "" && pTotal != "") ? ("已完成 " + pDone + " / " + pTotal + " · ") : "";
                lblProgress.Text = "进度: " + head + "本轮完成 " + done + " · 跳过 " + skip + " · 失败 " + fail;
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
            bool uicheck = false;
            foreach (string a in args) if (a == "--selftest") selftest = true;
            else if (a == "--uicheck") uicheck = true;

            if (uicheck)
            {
                // 布局溢出体检：控件右/下边界超出客户区就是会被窗口切掉（0.16.0 的
                // 「引擎: C:\...\node.exe」与「进度: 完成 …」就是这么被截的）。
                // 判据是**可判红**的：把某个控件挪出界，这里必然列出它。
                string outFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher-uicheck.txt");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile));
                var sb = new StringBuilder();
                int bad = 0;
                using (var f = new MainForm())
                {
                    f.CreateControl();
                    var v = f.ClientSize;
                    sb.AppendLine("client=" + v.Width + "x" + v.Height);
                    // 负控：--uicheck-selftest 故意塞一个越界控件，必须被判出来（exit 3）。
                    // 没有这一步就不知道这条检查到底能不能红。
                    if (Array.IndexOf(args, "--uicheck-selftest") >= 0)
                    {
                        var probe = new Label();
                        probe.Text = "probe-overflow";
                        probe.SetBounds(v.Width + 20, 10, 80, 20);
                        f.Controls.Add(probe);
                    }
                    // 自己走一遍控件树（MainForm.Walk 是实例方法，Program.Main 里调不到）
                    var stack = new Stack<Control>();
                    stack.Push(f);
                    while (stack.Count > 0)
                    {
                        var cur = stack.Pop();
                        foreach (Control c in cur.Controls)
                        {
                            stack.Push(c);
                            int right = c.Left + c.Width;
                            int bottom = c.Top + c.Height;
                            if (right > v.Width || bottom > v.Height)
                            {
                                bad += 1;
                                sb.AppendLine("OVERFLOW " + c.GetType().Name + " '" + (c.Text ?? "") + "' right=" + right + " bottom=" + bottom);
                            }
                        }
                    }
                    sb.AppendLine("overflow=" + bad);
                }
                File.WriteAllText(outFile, sb.ToString(), Encoding.UTF8);
                Console.WriteLine(sb.ToString());
                Environment.Exit(bad == 0 ? 0 : 3);
            }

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



