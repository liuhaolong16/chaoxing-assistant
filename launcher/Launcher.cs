using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[assembly: AssemblyTitle("超星小助手")]
[assembly: AssemblyProduct("超星小助手")]
[assembly: AssemblyDescription("学习通课程助手")]
[assembly: AssemblyCompany("")]

namespace CxStudyLauncher
{
    /// <summary>白底圆角卡片容器：替代 WinForms 默认分组框的灰边框。</summary>
    public class Card : Panel
    {
        public Card() { DoubleBuffered = true; BackColor = Color.Transparent; }

        public static GraphicsPath Rounded(Rectangle r, int radius)
        {
            var p = new GraphicsPath();
            int d = radius * 2;
            if (d > r.Width) d = r.Width;
            if (d > r.Height) d = r.Height;
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            var r = new Rectangle(0, 0, Width - 1, Height - 1);
            using (var path = Rounded(r, 12))
            using (var brush = new SolidBrush(Color.White))
            using (var pen = new Pen(Color.FromArgb(226, 232, 240)))
            {
                e.Graphics.FillPath(brush, path);
                e.Graphics.DrawPath(pen, path);
            }
        }
    }

    /// <summary>圆角按钮：主按钮蓝底白字，次按钮白底描边。</summary>
    public class RoundButton : Button
    {
        public bool Primary { get; set; }
        bool hover;
        public int Radius { get; set; }

        public RoundButton()
        {
            Radius = 8;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            Cursor = Cursors.Hand;
            Font = new Font("Microsoft YaHei UI", 9.5f);
            SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        // 自绘按钮不需要系统焦点虚线框（实拍里那圈点线很脏）
        protected override bool ShowFocusCues { get { return false; } }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
            var r = new Rectangle(0, 0, Width - 1, Height - 1);
            Color fill, text, border;
            if (Primary)
            {
                fill = hover ? Color.FromArgb(29, 78, 216) : Color.FromArgb(37, 99, 235);
                text = Color.White; border = fill;
            }
            else
            {
                fill = hover ? Color.FromArgb(239, 246, 255) : Color.White;
                text = Color.FromArgb(51, 65, 85); border = Color.FromArgb(203, 213, 225);
            }
            using (var path = Card.Rounded(r, Radius))
            using (var b = new SolidBrush(Enabled ? fill : Color.FromArgb(241, 245, 249)))
            using (var p = new Pen(Enabled ? border : Color.FromArgb(226, 232, 240)))
            {
                e.Graphics.FillPath(b, path);
                e.Graphics.DrawPath(p, path);
            }
            using (var sf = new StringFormat())
            {
                sf.Alignment = StringAlignment.Center;
                sf.LineAlignment = StringAlignment.Center;
                sf.Trimming = StringTrimming.EllipsisCharacter;
                using (var tb = new SolidBrush(Enabled ? text : Color.FromArgb(148, 163, 184)))
                    e.Graphics.DrawString(Text, Font, tb, new RectangleF(6, 0, Width - 12, Height), sf);
            }
        }
    }

    public class MainForm : Form
    {
        TextBox txtCid, txtClz, txtCpi, txtRate, txtRatio, txtUser, txtPass;
        CheckBox chkHeaded, chkMute;
        RadioButton rbScan, rbPwd;
        Label lblStatus, lblChapter, lblProgress, lblPid, lblLogin, lblPort;
        TextBox log;
        System.Windows.Forms.Timer timer;
        string appDir, nodeExe, cliPath, cfgPath, statePath, version;
        string reportPath;
        string lastAction = "idle";
        int ticks = 0;
        string statusJson = "{}";
        StringBuilder logBuf = new StringBuilder();
        int httpPort = 0;
        TcpListener http;

        Color Ink = Color.FromArgb(15, 23, 42);
        Color Muted = Color.FromArgb(100, 116, 139);
        Color Accent = Color.FromArgb(20, 184, 166);
        Color OkGreen = Color.FromArgb(5, 150, 105);
        Color BadRed = Color.FromArgb(220, 38, 38);

        public MainForm()
        {
            appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            nodeExe = Path.Combine(appDir, "runtime", "node.exe");
            if (!File.Exists(nodeExe)) nodeExe = "node";
            cliPath = Path.Combine(appDir, "toolkit", "src", "cli.mjs");
            cfgPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher.json");
            statePath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "watch", "state.json");
            reportPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher-report.json");
            version = ReadVersion();

            Text = "超星小助手 " + version;
            ClientSize = new Size(720, 850);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Color.FromArgb(244, 247, 252);
            Font = new Font("Microsoft YaHei UI", 9f);
            LoadAppIcon();

            /* ---------------- 顶栏 ---------------- */
            var header = new Panel();
            header.SetBounds(0, 0, ClientSize.Width, 96);
            header.BackColor = Color.White;
            header.Paint += delegate(object s, PaintEventArgs e)
            {
                using (var pen = new Pen(Color.FromArgb(226, 232, 240)))
                    e.Graphics.DrawLine(pen, 0, header.Height - 1, header.Width, header.Height - 1);
            };
            Controls.Add(header);

            var logo = new PictureBox();
            logo.SetBounds(22, 20, 56, 56);
            logo.SizeMode = PictureBoxSizeMode.Zoom;
            logo.BackColor = Color.Transparent;
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var st = asm.GetManifestResourceStream("appicon.png"))
                    if (st != null) logo.Image = new Bitmap(st);
            }
            catch { }
            header.Controls.Add(logo);

            var title = new Label();
            title.Text = "超星小助手";
            title.Font = new Font("Microsoft YaHei UI", 19f, FontStyle.Bold);
            title.ForeColor = Ink;
            title.SetBounds(92, 20, 300, 34);
            header.Controls.Add(title);

            var sub = new Label();
            sub.Text = "学习通课程助手 · " + version + " · 真播放 · 真记账";
            sub.ForeColor = Muted;
            sub.SetBounds(94, 56, 440, 20);
            header.Controls.Add(sub);

            var chip = new Label();
            chip.Text = "本机运行";
            chip.TextAlign = ContentAlignment.MiddleCenter;
            chip.ForeColor = Accent;
            chip.BackColor = Color.FromArgb(240, 253, 250);
            chip.SetBounds(592, 32, 96, 30);
            chip.Paint += delegate(object s, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (var path = Card.Rounded(new Rectangle(0, 0, chip.Width - 1, chip.Height - 1), 15))
                using (var pen = new Pen(Color.FromArgb(153, 246, 228)))
                    e.Graphics.DrawPath(pen, path);
            };
            header.Controls.Add(chip);

            /* ---------------- 登录 ---------------- */
            var cLogin = new Card();
            cLogin.SetBounds(18, 108, 684, 168);
            Controls.Add(cLogin);
            cLogin.Controls.Add(CardTitle("登录"));

            rbScan = new RadioButton();
            rbScan.Text = "扫码登录（推荐，不存密码）";
            rbScan.SetBounds(16, 44, 250, 22); rbScan.Checked = true; rbScan.ForeColor = Ink;
            rbScan.CheckedChanged += delegate { SyncLoginMode(); };
            cLogin.Controls.Add(rbScan);

            rbPwd = new RadioButton();
            rbPwd.Text = "保存账号密码（本机 DPAPI 加密）";
            rbPwd.SetBounds(276, 44, 300, 22); rbPwd.ForeColor = Ink;
            rbPwd.CheckedChanged += delegate { SyncLoginMode(); };
            cLogin.Controls.Add(rbPwd);

            cLogin.Controls.Add(FldLabel("账号", 16, 78));
            txtUser = Fld(58, 74, 140); txtUser.Enabled = false; cLogin.Controls.Add(txtUser);
            cLogin.Controls.Add(FldLabel("密码", 214, 78));
            txtPass = Fld(256, 74, 140); txtPass.Enabled = false; txtPass.UseSystemPasswordChar = true; cLogin.Controls.Add(txtPass);

            var btnLogin = Btn("登录 / 重登", 410, 66, 120, 40, true);
            btnLogin.Click += delegate { DoLogin(); };
            cLogin.Controls.Add(btnLogin);

            var btnAuth = Btn("查登录态", 540, 66, 120, 40, false);
            btnAuth.Click += delegate { CheckAuth(); };
            cLogin.Controls.Add(btnAuth);

            lblLogin = new Label();
            lblLogin.Text = "扫码登录：点「登录 / 重登」会拉起浏览器，用学习通 App 扫一下";
            lblLogin.ForeColor = Muted;
            lblLogin.SetBounds(16, 122, 650, 34);
            lblLogin.AutoEllipsis = true;
            cLogin.Controls.Add(lblLogin);

            /* ---------------- 课程 / 播放 ---------------- */
            var cCourse = new Card();
            cCourse.SetBounds(18, 286, 684, 152);
            Controls.Add(cCourse);
            cCourse.Controls.Add(CardTitle("课程 / 播放"));

            cCourse.Controls.Add(FldLabel("课程ID", 16, 48));
            txtCid = Fld(66, 44, 136); cCourse.Controls.Add(txtCid);
            cCourse.Controls.Add(FldLabel("班级ID", 218, 48));
            txtClz = Fld(268, 44, 136); cCourse.Controls.Add(txtClz);
            cCourse.Controls.Add(FldLabel("人名ID", 420, 48));
            txtCpi = Fld(470, 44, 136); cCourse.Controls.Add(txtCpi);

            cCourse.Controls.Add(FldLabel("倍速", 16, 86));
            txtRate = Fld(56, 82, 46); txtRate.Text = "2"; cCourse.Controls.Add(txtRate);
            cCourse.Controls.Add(FldLabel("达标比例", 112, 86));
            txtRatio = Fld(176, 82, 46); txtRatio.Text = "1"; cCourse.Controls.Add(txtRatio);

            chkMute = new CheckBox(); chkMute.Text = "静音（后台挂课不吵）"; chkMute.Checked = true;
            chkMute.SetBounds(244, 84, 180, 22); chkMute.ForeColor = Ink; cCourse.Controls.Add(chkMute);
            chkHeaded = new CheckBox(); chkHeaded.Text = "显示窗口（--headed）";
            chkHeaded.SetBounds(424, 84, 170, 22); chkHeaded.ForeColor = Ink; cCourse.Controls.Add(chkHeaded);

            var btnSave = Btn("保存配置", 548, 112, 116, 28, false);
            btnSave.Click += delegate { SaveConfig(); SetLog("配置已保存。"); };
            cCourse.Controls.Add(btnSave);

            /* ---------------- 守护状态 ---------------- */
            var cStatus = new Card();
            cStatus.SetBounds(18, 450, 684, 120);
            Controls.Add(cStatus);
            cStatus.Controls.Add(CardTitle("守护状态"));

            lblStatus = new Label(); lblStatus.Text = "状态: -"; lblStatus.ForeColor = Muted;
            lblStatus.SetBounds(16, 48, 320, 20); cStatus.Controls.Add(lblStatus);
            lblPid = new Label(); lblPid.Text = "PID: -"; lblPid.ForeColor = Muted;
            lblPid.SetBounds(360, 48, 300, 20); cStatus.Controls.Add(lblPid);
            lblChapter = new Label(); lblChapter.Text = "当前章节: -"; lblChapter.ForeColor = Ink;
            lblChapter.SetBounds(16, 74, 650, 20); cStatus.Controls.Add(lblChapter);
            lblProgress = new Label(); lblProgress.Text = "进度: -"; lblProgress.ForeColor = Ink;
            lblProgress.SetBounds(16, 96, 650, 20); cStatus.Controls.Add(lblProgress);

            /* ---------------- 操作 ---------------- */
            var btnStart = Btn("开始挂课", 18, 584, 150, 44, true);
            btnStart.Font = new Font("Microsoft YaHei UI", 10.5f, FontStyle.Bold);
            btnStart.Click += delegate { StartWatch(); };
            Controls.Add(btnStart);

            var btnStop = Btn("停止", 180, 584, 100, 44, false);
            btnStop.Click += delegate { StopWatch(); };
            Controls.Add(btnStop);

            var btnRefresh = Btn("刷新状态", 288, 584, 110, 44, false);
            btnRefresh.Click += delegate { RefreshState(); };
            Controls.Add(btnRefresh);

            var btnExt = Btn("装浏览器扩展", 406, 584, 132, 44, false);
            btnExt.Click += delegate { ShowExtensionHelp(); };
            Controls.Add(btnExt);

            var btnOpen = Btn("打开数据目录", 546, 584, 152, 44, false);
            btnOpen.Click += delegate { OpenDataDir(); };
            Controls.Add(btnOpen);

            lblPort = new Label();
            lblPort.Text = "本机状态接口: 未启动";
            lblPort.SetBounds(20, 638, 470, 18);
            lblPort.ForeColor = Muted;
            Controls.Add(lblPort);

            var btnCopyJson = Btn("复制状态给 AI", 520, 632, 178, 28, false);
            btnCopyJson.Click += delegate { Clipboard.SetText(statusJson); SetLog("状态 JSON 已复制到剪贴板。"); };
            Controls.Add(btnCopyJson);

            /* ---------------- 日志 ---------------- */
            var cLog = new Card();
            cLog.SetBounds(18, 668, 684, 160);
            Controls.Add(cLog);
            cLog.Controls.Add(CardTitle("运行日志"));

            log = new TextBox();
            log.Multiline = true; log.ScrollBars = ScrollBars.Vertical; log.ReadOnly = true;
            log.BorderStyle = BorderStyle.None;
            log.BackColor = Color.FromArgb(250, 252, 255);
            log.ForeColor = Color.FromArgb(51, 65, 85);
            log.Font = new Font("Consolas", 9f);
            log.SetBounds(12, 38, 660, 114);
            cLog.Controls.Add(log);

            LoadConfig();
            SyncLoginMode();
            RefreshState();
            StartHttp();
            SetLog("就绪。引擎: " + (nodeExe == "node" ? "系统 node" : "内置 node") + " · " + version);
            SetLog("给 AI 的回传：每次动作后写 " + reportPath);

            timer = new System.Windows.Forms.Timer(); timer.Interval = 3000;
            timer.Tick += delegate
            {
                RefreshState();
                ticks += 1;
                if (ticks % 4 == 0) WriteReport();
            };
            timer.Start();
            WriteReport();
        }

        void LoadAppIcon()
        {
            try
            {
                var asm = Assembly.GetExecutingAssembly();
                using (var st = asm.GetManifestResourceStream("appicon.ico"))
                    if (st != null) Icon = new Icon(st);
            }
            catch { }
        }

        Label CardTitle(string t)
        {
            var l = new Label();
            l.Text = t;
            l.Font = new Font("Microsoft YaHei UI", 10.5f, FontStyle.Bold);
            l.ForeColor = Ink;
            l.SetBounds(16, 12, 240, 24);
            return l;
        }

        Label FldLabel(string t, int x, int y)
        {
            var l = new Label(); l.Text = t; l.ForeColor = Muted; l.SetBounds(x, y, 50, 20);
            return l;
        }

        TextBox Fld(int x, int y, int w)
        {
            var t = new TextBox(); t.SetBounds(x, y, w, 24); t.BorderStyle = BorderStyle.FixedSingle; t.ForeColor = Ink;
            return t;
        }

        RoundButton Btn(string t, int x, int y, int w, int h, bool primary)
        {
            var b = new RoundButton(); b.Text = t; b.Primary = primary; b.SetBounds(x, y, w, h);
            return b;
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
            string line = "[" + DateTime.Now.ToString("HH:mm:ss") + "] " + s + Environment.NewLine;
            if (log != null) log.AppendText(line);
            lock (logBuf) { logBuf.Append(line); if (logBuf.Length > 20000) logBuf.Remove(0, logBuf.Length - 20000); }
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
            return (o + "\n" + e).Trim();
        }

        string RunCliWithStdin(string args, string stdin, int timeoutMs)
        {
            var psi = new ProcessStartInfo();
            psi.FileName = nodeExe;
            psi.Arguments = "\"" + cliPath + "\" " + args;
            psi.WorkingDirectory = appDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardInput = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            var p = new Process();
            p.StartInfo = psi;
            p.Start();
            try { p.StandardInput.Write(stdin); p.StandardInput.Close(); } catch { }
            string o = p.StandardOutput.ReadToEnd();
            string e = p.StandardError.ReadToEnd();
            if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return "TIMEOUT"; }
            return (o + "\n" + e).Trim();
        }

        string CountOf(object v)
        {
            var c = v as System.Collections.ICollection;
            return c == null ? "?" : c.Count.ToString();
        }

        void WriteReport()
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(reportPath));
                var st = new Dictionary<string, object>();
                try
                {
                    if (File.Exists(statePath))
                    {
                        var sd = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(statePath));
                        st["status"] = S(sd, "status");
                        st["pid"] = S(sd, "pid");
                        st["courseId"] = S(sd, "courseId");
                        object pobj;
                        if (sd.TryGetValue("progress", out pobj) && pobj is Dictionary<string, object>)
                        {
                            var pd = (Dictionary<string, object>)pobj;
                            st["done"] = S(pd, "done"); st["totalDone"] = S(pd, "total");
                        }
                    }
                }
                catch { }

                var tail = new List<string>();
                if (log != null)
                {
                    var lines = log.Text.Split(new string[] { Environment.NewLine }, StringSplitOptions.RemoveEmptyEntries);
                    int take = Math.Min(15, lines.Length);
                    for (int i = lines.Length - take; i < lines.Length; i++) if (i >= 0) tail.Add(lines[i]);
                }

                var r = new Dictionary<string, object>();
                r["schema"] = 1;
                r["source"] = "cxstudy-launcher";
                r["version"] = version;
                r["generatedAt"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
                r["node"] = nodeExe;
                r["cli"] = cliPath;
                r["lastAction"] = lastAction;
                r["loginMode"] = rbPwd.Checked ? "password" : "scan";
                r["muted"] = chkMute.Checked;
                r["headed"] = chkHeaded.Checked;
                r["httpPort"] = httpPort;
                r["config"] = new Dictionary<string, object> {
                    { "cid", txtCid.Text.Trim() }, { "clz", txtClz.Text.Trim() }, { "cpi", txtCpi.Text.Trim() },
                    { "rate", txtRate.Text.Trim() }, { "ratio", txtRatio.Text.Trim() },
                    { "user", txtUser.Text.Trim() },
                };
                r["state"] = st;
                r["logTail"] = tail;
                r["reportPath"] = reportPath;
                File.WriteAllText(reportPath, new JavaScriptSerializer().Serialize(r), Encoding.UTF8);
            }
            catch (Exception ex) { try { SetLog("报告写入失败: " + ex.Message); } catch { } }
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
                chkMute.Checked = S(d, "muted") != "false";
                string mode = S(d, "loginMode");
                rbPwd.Checked = mode == "password";
                rbScan.Checked = mode != "password";
                txtUser.Text = S(d, "user");
                SyncLoginMode();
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
                d["rate"] = txtRate.Text.Trim(); d["ratio"] = txtRatio.Text.Trim();
                d["headed"] = chkHeaded.Checked ? "true" : "false";
                d["muted"] = chkMute.Checked ? "true" : "false";
                d["loginMode"] = rbPwd.Checked ? "password" : "scan";
                d["user"] = txtUser.Text.Trim();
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
            if (!chkMute.Checked) a += " --sound";
            lastAction = "watch-start";
            SetLog("启动: cxa " + a);
            SetLog(RunCli(a, 25000));
            RefreshState();
        }

        void StopWatch()
        {
            lastAction = "watch-stop";
            SetLog("停止: cxa watch stop");
            SetLog(RunCli("watch stop", 15000));
            RefreshState();
        }

        void SyncLoginMode()
        {
            bool pwd = rbPwd.Checked;
            txtUser.Enabled = pwd;
            txtPass.Enabled = pwd;
            lblLogin.Text = pwd
                ? "账号密码：账号填手机号/学号/邮箱，密码只喂给引擎的 stdin，存在本机 DPAPI 里"
                : "扫码登录：点「登录 / 重登」会拉起浏览器，用学习通 App 扫一下";
            lblLogin.ForeColor = Muted;
        }

        void DoLogin()
        {
            if (rbPwd.Checked)
            {
                string u = txtUser.Text.Trim();
                if (u == "" || txtPass.Text == "") { SetLog("账号密码要两个都填。"); lblLogin.Text = "账号或密码为空"; lastAction = "auth-save-rejected"; WriteReport(); return; }
                lastAction = "auth-save";
                SetLog("保存账号密码: cxa auth save --user " + u + "（密码走 stdin，不进命令行）");
                string outp = RunCliWithStdin("auth save --user " + u, txtPass.Text + "\n", 30000);
                SetLog(outp);
                bool ok = outp.Contains("✓") || outp.Contains("已保存");
                lblLogin.Text = ok ? "账号密码已保存到本机（DPAPI），下次可自动重登" : "保存结果见下方日志";
                lblLogin.ForeColor = ok ? OkGreen : BadRed;
                txtPass.Text = "";
            }
            else
            {
                lastAction = "auth-login";
                SetLog("扫码登录: cxa auth login（会拉起浏览器窗口，用学习通 App 扫码）");
                lblLogin.Text = "已拉起浏览器，请在弹窗里扫码…";
                lblLogin.ForeColor = Muted;
                string outp = RunCli("auth login", 180000);
                SetLog(outp);
                bool ok = outp.Contains("✓") || outp.Contains("可用");
                lblLogin.Text = ok ? "扫码登录成功，会话可用" : "扫码结果见下方日志";
                lblLogin.ForeColor = ok ? OkGreen : BadRed;
            }
            WriteReport();
        }

        void CheckAuth()
        {
            lastAction = "auth-status";
            string r = RunCli("auth status", 20000);
            SetLog("auth status:\n" + r);
            bool ok = r.Contains("可用") || Regex.IsMatch(r, "ok\\s*[:=]\\s*true", RegexOptions.IgnoreCase);
            lblLogin.Text = "登录态: " + (ok ? "可用" : "不可用");
            lblLogin.ForeColor = ok ? OkGreen : BadRed;
            WriteReport();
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
                string stCn = st == "running" ? "运行中" : st == "stopped" ? "已停止" : st == "playing" ? "播放中" : st;
                lblStatus.Text = "状态: " + (stCn == "" ? "?" : stCn);
                bool running = st == "running" || st == "playing";
                lblStatus.ForeColor = running ? OkGreen : Muted;
                lblPid.Text = "PID: " + pid;

                string cur = "";
                object cobj;
                if (d.TryGetValue("current", out cobj) && cobj is Dictionary<string, object>)
                {
                    var c = (Dictionary<string, object>)cobj;
                    string tt = S(c, "title"), t = S(c, "t"), dur = S(c, "dur");
                    cur = (tt == "" ? "" : tt + "  ") + (dur == "" ? "" : t + " / " + dur + "s");
                }
                lblChapter.Text = "当前章节: " + (cur == "" ? "-" : cur);

                string done = "?", skip = "?", fail = "?";
                object arr;
                if (d.TryGetValue("done", out arr)) done = CountOf(arr);
                if (d.TryGetValue("skipped", out arr)) skip = CountOf(arr);
                if (d.TryGetValue("failed", out arr)) fail = CountOf(arr);

                string pDone = "", pTotal = "";
                object pobj;
                if (d.TryGetValue("progress", out pobj) && pobj is Dictionary<string, object>)
                {
                    var p = (Dictionary<string, object>)pobj;
                    pDone = S(p, "done"); pTotal = S(p, "total");
                }
                string head = (pDone != "" && pTotal != "") ? ("已完成 " + pDone + " / " + pTotal + " · ") : "";
                lblProgress.Text = "进度: " + head + "本轮完成 " + done + " · 跳过 " + skip + " · 失败 " + fail;
                WriteStatus(d);
            }
            catch (Exception ex) { lblStatus.Text = "状态: 读取失败"; SetLog("状态读取失败: " + ex.Message); }
        }

        Dictionary<string, object> StatusDict(Dictionary<string, object> watch)
        {
            var d = new Dictionary<string, object>();
            d["app"] = "cxstudy-launcher";
            d["name"] = "超星小助手";
            d["version"] = version;
            d["pid"] = Process.GetCurrentProcess().Id;
            d["updatedAt"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
            d["machine"] = Environment.MachineName;
            d["httpPort"] = httpPort;
            d["loginMode"] = rbPwd.Checked ? "password" : "scan";
            d["lastAction"] = lastAction;
            d["config"] = new Dictionary<string, object>
            {
                { "cid", txtCid.Text.Trim() }, { "clz", txtClz.Text.Trim() }, { "cpi", txtCpi.Text.Trim() },
                { "rate", txtRate.Text.Trim() }, { "ratio", txtRatio.Text.Trim() },
                { "mute", chkMute.Checked }, { "headed", chkHeaded.Checked }
            };
            d["watch"] = watch;
            return d;
        }

        void WriteStatus(Dictionary<string, object> watch = null)
        {
            try
            {
                statusJson = new JavaScriptSerializer().Serialize(StatusDict(watch));
                string path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher-status.json");
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                File.WriteAllText(path, statusJson, Encoding.UTF8);
            }
            catch { }
        }

        void StartHttp()
        {
            for (int port = 8799; port <= 8805; port++)
            {
                try
                {
                    var l = new TcpListener(IPAddress.Loopback, port);
                    l.Start();
                    http = l; httpPort = port;
                    lblPort.Text = "本机状态接口: http://127.0.0.1:" + port + "/status";
                    WriteStatus();
                    var t = new Thread(HttpLoop); t.IsBackground = true; t.Start();
                    return;
                }
                catch { }
            }
            lblPort.Text = "本机状态接口: 未启动（端口被占）";
        }

        void HttpLoop()
        {
            while (true)
            {
                try
                {
                    using (var c = http.AcceptTcpClient())
                    using (var s = c.GetStream())
                    {
                        var buf = new byte[2048];
                        int n = s.Read(buf, 0, buf.Length);
                        string req = Encoding.ASCII.GetString(buf, 0, Math.Max(0, n));
                        string path = "/";
                        var m = Regex.Match(req, "^GET\\s+(\\S+)");
                        if (m.Success) path = m.Groups[1].Value;
                        string body;
                        if (path.StartsWith("/log"))
                        {
                            lock (logBuf) { body = logBuf.ToString(); }
                            Respond(s, "text/plain; charset=utf-8", body);
                        }
                        else if (path.StartsWith("/status"))
                        {
                            WriteStatus();
                            Respond(s, "application/json; charset=utf-8", statusJson);
                        }
                        else
                        {
                            Respond(s, "text/plain; charset=utf-8", "超星小助手\nGET /status\nGET /log\n");
                        }
                    }
                }
                catch { Thread.Sleep(500); }
            }
        }

        void Respond(Stream s, string type, string body)
        {
            var bytes = Encoding.UTF8.GetBytes(body);
            string head = "HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + bytes.Length + "\r\nConnection: close\r\n\r\n";
            s.Write(Encoding.ASCII.GetBytes(head), 0, head.Length);
            s.Write(bytes, 0, bytes.Length);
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
                string outFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy", "launcher-uicheck.txt");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile));
                var sb = new StringBuilder();
                int bad = 0;
                using (var f = new MainForm())
                {
                    f.CreateControl();
                    var v = f.ClientSize;
                    sb.AppendLine("client=" + v.Width + "x" + v.Height);
                    if (Array.IndexOf(args, "--uicheck-selftest") >= 0)
                    {
                        var probe = new Label();
                        probe.Text = "probe-overflow";
                        probe.SetBounds(v.Width + 20, 10, 80, 20);
                        f.Controls.Add(probe);
                    }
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

                    int overlap = 0;
                    var parents = new Stack<Control>();
                    parents.Push(f);
                    while (parents.Count > 0)
                    {
                        var par = parents.Pop();
                        var kids = new List<Control>();
                        foreach (Control c in par.Controls) { kids.Add(c); parents.Push(c); }
                        for (int i = 0; i < kids.Count; i++)
                            for (int j = i + 1; j < kids.Count; j++)
                            {
                                var a = kids[i]; var b = kids[j];
                                if (!a.Visible || !b.Visible) continue;
                                var ra = new Rectangle(a.Left, a.Top, a.Width, a.Height);
                                var rb2 = new Rectangle(b.Left, b.Top, b.Width, b.Height);
                                if (!ra.IntersectsWith(rb2)) continue;
                                overlap += 1;
                                sb.AppendLine("OVERLAP '" + (a.Text ?? a.GetType().Name) + "' × '" + (b.Text ?? b.GetType().Name) + "'");
                            }
                    }
                    sb.AppendLine("overlap=" + overlap);
                    bad += overlap;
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
