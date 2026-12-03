using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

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
        public Image Glyph { get; set; }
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
                int textLeft = 0;
                if (Glyph != null)
                {
                    int gs = Math.Min(20, Height - 12);
                    e.Graphics.DrawImage(Glyph, new Rectangle(12, (Height - gs) / 2, gs, gs));
                    textLeft = 34;
                }
                using (var tb = new SolidBrush(Enabled ? text : Color.FromArgb(148, 163, 184)))
                    e.Graphics.DrawString(Text, Font, tb, new RectangleF(textLeft + 4, 0, Width - textLeft - 10, Height), sf);
            }
        }
    }

    public class MainForm : Form
    {
        TextBox txtCid, txtClz, txtCpi, txtRate, txtRatio, txtUser, txtPass;
        // 课程选择（0.22.7）：下拉框点名选课 → 自动带三个 ID；手填 ID 收进「高级」
        ComboBox cmbCourse;
        CheckBox chkAdv;
        Label[] advLabels;   // 「课程ID / 班级ID / 人名ID」三个小标签，跟着「手填 ID」开关显隐
        readonly System.Collections.Generic.List<string[]> courseRows = new System.Collections.Generic.List<string[]>();
        bool loadingCourses;
        CheckBox chkHeaded, chkMute;
        RadioButton rbScan, rbPwd;
        Label lblStatus, lblChapter, lblProgress, lblPid, lblLogin, lblPort;
        Label lblExtStatus;   // 侧栏：Chrome 实际加载的扩展版本，和磁盘版本不一致就提示重载
        TextBox log;
        PictureBox emptyState;
        System.Windows.Forms.Timer timer;
        string appDir, nodeExe, cliPath, cfgPath, statePath, version;
        // 数据根目录（CXA_LAUNCHER_HOME 或 %LOCALAPPDATA%\cxstudy-assistant）；构造里赋值
        string DataRoot = "";
        string reportPath;
        string eventsPath;
        string pushUrl = "";
        string lastEventKey = "";
        DateTime lastEventAt = DateTime.MinValue;   // 上次写事件的时刻（心跳用）
        int heartbeatMin = 5;                        // 心跳间隔（分钟），0=关；从配置读
        bool firstRunDone = false;                   // 首启引导是否已完成
        bool pushBusy;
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

            // 数据根目录：CXA_LAUNCHER_HOME > %LOCALAPPDATA%\cxstudy-assistant。构造里会赋值。
            nodeExe = Path.Combine(appDir, "runtime", "node.exe");
            if (!File.Exists(nodeExe)) nodeExe = "node";
            cliPath = Path.Combine(appDir, "toolkit", "src", "cli.mjs");
            // 0.23.0：数据目录从 %LOCALAPPDATA%\cxstudy 改为 cxstudy-assistant。
            // 旧目录正好是官方「学习通」桌面客户端的目录，升级时先把**属于我们的**文件搬过来：
            // 不删旧文件、不碰别人的文件、新目录已有同名文件就不覆盖。
            // 数据目录：**认 CXA_LAUNCHER_HOME**（文档承诺过；以前这条不生效 —— 第六位评审实测）。
            // 没设就用 %LOCALAPPDATA%\cxstudy-assistant（每个 Windows 账户各一份，互不共用）。
            string dataRoot = Environment.GetEnvironmentVariable("CXA_LAUNCHER_HOME");
            if (string.IsNullOrWhiteSpace(dataRoot))
            {
                dataRoot = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy-assistant");
            }
            else
            {
                try { dataRoot = Path.GetFullPath(dataRoot.Trim()); } catch { }
            }
            Directory.CreateDirectory(dataRoot);
            string dataDir = dataRoot;
            DataRoot = dataRoot; // 全文件统一从这里取（别各自再拼一次 LocalApplicationData）
            MigrateLegacyDataDir(dataDir);

            cfgPath = Path.Combine(dataRoot, "launcher.json");
            statePath = Path.Combine(dataRoot, "watch", "state.json");
            reportPath = Path.Combine(dataRoot, "launcher-report.json");
            eventsPath = Path.Combine(dataRoot, "launcher-events.jsonl");
            version = ReadVersion();

            Text = "超星小助手 " + version;
            AutoScaleMode = AutoScaleMode.None;
            ClientSize = new Size(1000, 720);
            StartPosition = FormStartPosition.CenterScreen;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            BackColor = Color.FromArgb(244, 247, 252);
            BackgroundImage = LoadAsset("pattern.jpg");
            BackgroundImageLayout = ImageLayout.Stretch;
            Font = new Font("Microsoft YaHei UI", 9f);
            LoadAppIcon();

            /* ---------------- 顶栏 ---------------- */
            var header = new Panel();
            header.SetBounds(0, 0, ClientSize.Width, 100);
            header.BackColor = Color.White;
            header.Paint += delegate(object s, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                using (var hero = LoadAsset("hero.jpg"))
                {
                    if (hero != null)
                    {
                        int hw = Math.Min(440, header.Width / 2);
                        var dst = new Rectangle(header.Width - hw, 0, hw, header.Height);
                        var src = new Rectangle(hero.Width - (int)(hero.Width * 0.44), 0, (int)(hero.Width * 0.44), hero.Height);
                        e.Graphics.DrawImage(hero, dst, src, GraphicsUnit.Pixel);
                        using (var lg = new LinearGradientBrush(
                            new Rectangle(dst.X, 0, 100, dst.Height),
                            Color.White, Color.FromArgb(0, 255, 255, 255),
                            LinearGradientMode.Horizontal))
                            e.Graphics.FillRectangle(lg, dst.X, 0, 100, dst.Height);
                    }
                }
                using (var pen = new Pen(Color.FromArgb(226, 232, 240)))
                    e.Graphics.DrawLine(pen, 0, header.Height - 1, header.Width, header.Height - 1);
            };
            Controls.Add(header);

            var logo = new PictureBox();
            logo.SetBounds(20, 17, 54, 54);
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
            title.Font = new Font("Microsoft YaHei UI", 18f, FontStyle.Bold);
            title.ForeColor = Ink;
            title.SetBounds(88, 13, 300, 34);
            header.Controls.Add(title);

            var sub = new Label();
            sub.Text = "学习通课程助手 · " + version + " · 真播放 · 真记账";
            sub.ForeColor = Muted;
            sub.SetBounds(90, 48, 360, 20);
            header.Controls.Add(sub);

            var chip = new Label();
            chip.Text = "本机运行 · 数据不出机";
            chip.TextAlign = ContentAlignment.MiddleCenter;
            chip.ForeColor = Accent;
            chip.BackColor = Color.FromArgb(240, 253, 250);
            chip.SetBounds(20, 72, 150, 22);
            chip.Paint += delegate(object s, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                using (var path = Card.Rounded(new Rectangle(0, 0, chip.Width - 1, chip.Height - 1), 11))
                using (var pen = new Pen(Color.FromArgb(153, 246, 228)))
                    e.Graphics.DrawPath(pen, path);
            };
            header.Controls.Add(chip);

            var btnFeature = Btn("全部功能 →", 184, 70, 108, 24, false);
            btnFeature.Font = new Font("Microsoft YaHei UI", 8.5f);
            btnFeature.Click += delegate
            {
                try
                {
                    using (var fc = new FeatureCenter(this)) fc.ShowDialog(this);
                }
                catch (Exception ex)
                {
                    SetLog("功能中心打开失败: " + ex);
                    MessageBox.Show(this, ex.Message + "\n\n" + ex.StackTrace, "功能中心打开失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            };
            header.Controls.Add(btnFeature);

            /* ---------------- 登录 ---------------- */
            var cLogin = new Card();
            cLogin.SetBounds(20, 112, 660, 132);
            Controls.Add(cLogin);
            cLogin.Controls.Add(CardTitle("登录"));

            rbScan = new RadioButton();
            rbScan.Text = "扫码登录（推荐，不存密码）";
            rbScan.SetBounds(16, 34, 250, 22); rbScan.Checked = true; rbScan.ForeColor = Ink;
            rbScan.CheckedChanged += delegate { SyncLoginMode(); };
            cLogin.Controls.Add(rbScan);

            rbPwd = new RadioButton();
            rbPwd.Text = "保存账号密码（本机 DPAPI 加密）";
            rbPwd.SetBounds(276, 34, 300, 22); rbPwd.ForeColor = Ink;
            rbPwd.CheckedChanged += delegate { SyncLoginMode(); };
            cLogin.Controls.Add(rbPwd);

            cLogin.Controls.Add(FldLabel("账号", 16, 66));
            txtUser = Fld(58, 62, 130); txtUser.Enabled = false; cLogin.Controls.Add(txtUser);
            cLogin.Controls.Add(FldLabel("密码", 198, 66));
            txtPass = Fld(238, 62, 130); txtPass.Enabled = false; txtPass.UseSystemPasswordChar = true; cLogin.Controls.Add(txtPass);

            var btnLogin = Btn("登录 / 重登", 380, 56, 100, 32, true);
            btnLogin.Click += delegate { DoLogin(); };
            cLogin.Controls.Add(btnLogin);

            var btnAuth = Btn("查登录态", 488, 56, 96, 32, false);
            btnAuth.Click += delegate { CheckAuth(); };
            cLogin.Controls.Add(btnAuth);

            lblLogin = new Label();
            lblLogin.Text = "扫码登录：点「登录 / 重登」会拉起浏览器，用学习通 App 扫一下";
            lblLogin.ForeColor = Muted;
            lblLogin.SetBounds(16, 98, 628, 26);
            lblLogin.AutoEllipsis = true;
            cLogin.Controls.Add(lblLogin);

            /* ---------------- 课程 / 播放 ---------------- */
            //
            // 2026-12-01 改：原来要用户手填「课程ID / 班级ID / 人名ID」——学生根本不知道这三个数是啥。
            // 现在第一行是「课程下拉框」（点名选课），选中自动带上三个 ID 存进隐藏输入框；
            // 勾「手填 ID（高级）」才露出那三个框，给调试和跨课程场景用。
            var cCourse = new Card();
            cCourse.SetBounds(20, 252, 660, 140);
            Controls.Add(cCourse);
            cCourse.Controls.Add(CardTitle("课程 / 播放"));

            var btnSave = Btn("保存配置", 540, 10, 104, 24, false);
            btnSave.Font = new Font("Microsoft YaHei UI", 8.5f);
            btnSave.Click += delegate { SaveConfig(); SetLog("配置已保存。"); };
            cCourse.Controls.Add(btnSave);

            cCourse.Controls.Add(FldLabel("课程", 16, 40));
            cmbCourse = new ComboBox();
            cmbCourse.SetBounds(66, 36, 380, 26);
            cmbCourse.DropDownStyle = ComboBoxStyle.DropDownList;
            cmbCourse.FlatStyle = FlatStyle.Standard;
            cmbCourse.BackColor = Color.White;
            cmbCourse.ForeColor = Ink;
            cmbCourse.Font = new Font("Microsoft YaHei UI", 10f);
            cCourse.Controls.Add(cmbCourse);

            var btnReload = Btn("刷新课程", 456, 35, 84, 28, false);
            btnReload.Font = new Font("Microsoft YaHei UI", 8.5f);
            btnReload.Click += delegate { LoadCoursesAsync(true); LoadTodayAsync(); };
            cCourse.Controls.Add(btnReload);

            chkAdv = new CheckBox(); chkAdv.Text = "手填 ID";
            chkAdv.SetBounds(548, 38, 96, 22); chkAdv.ForeColor = Muted;
            chkAdv.CheckedChanged += delegate { ToggleAdvanced(); };
            cCourse.Controls.Add(chkAdv);

            // 三个 ID 输入框：默认隐藏（勾「手填 ID」才可填），值由下拉框自动写入
            advLabels = new Label[3];
            advLabels[0] = FldLabel("课程ID", 16, 100); cCourse.Controls.Add(advLabels[0]);
            txtCid = Fld(70, 96, 90); txtCid.Visible = false; cCourse.Controls.Add(txtCid);
            advLabels[1] = FldLabel("班级ID", 168, 100); cCourse.Controls.Add(advLabels[1]);
            txtClz = Fld(222, 96, 90); txtClz.Visible = false; cCourse.Controls.Add(txtClz);
            advLabels[2] = FldLabel("人名ID", 320, 100); cCourse.Controls.Add(advLabels[2]);
            txtCpi = Fld(374, 96, 90); txtCpi.Visible = false; cCourse.Controls.Add(txtCpi);

            cCourse.Controls.Add(FldLabel("倍速", 16, 72));
            txtRate = Fld(56, 68, 46); txtRate.Text = "1"; cCourse.Controls.Add(txtRate);
            cCourse.Controls.Add(FldLabel("达标比例", 112, 72));
            txtRatio = Fld(168, 68, 46); txtRatio.Text = "1"; cCourse.Controls.Add(txtRatio);

            chkMute = new CheckBox(); chkMute.Text = "静音（后台挂课不吵）"; chkMute.Checked = true;
            chkMute.SetBounds(228, 70, 180, 22); chkMute.ForeColor = Ink; cCourse.Controls.Add(chkMute);
            chkHeaded = new CheckBox(); chkHeaded.Text = "显示窗口（--headed）";
            chkHeaded.SetBounds(420, 70, 170, 22); chkHeaded.ForeColor = Ink; cCourse.Controls.Add(chkHeaded);

            /* ---------------- 守护状态 ---------------- */
            var cStatus = new Card();
            cStatus.SetBounds(20, 404, 660, 112);
            Controls.Add(cStatus);
            cStatus.Controls.Add(CardTitle("守护状态"));

            lblStatus = new Label(); lblStatus.Text = "状态: -"; lblStatus.ForeColor = Muted;
            lblStatus.SetBounds(16, 36, 250, 18); cStatus.Controls.Add(lblStatus);
            lblPid = new Label(); lblPid.Text = "PID: -"; lblPid.ForeColor = Muted;
            lblPid.SetBounds(300, 36, 260, 18); cStatus.Controls.Add(lblPid);
            lblChapter = new Label(); lblChapter.Text = "当前章节: -"; lblChapter.ForeColor = Ink;
            lblChapter.SetBounds(16, 58, 628, 18); cStatus.Controls.Add(lblChapter);
            lblProgress = new Label(); lblProgress.Text = "进度: -"; lblProgress.ForeColor = Ink;
            lblProgress.SetBounds(16, 78, 628, 18); cStatus.Controls.Add(lblProgress);

            lblPort = new Label();
            lblPort.Text = "本机状态接口: 未启动";
            lblPort.SetBounds(16, 96, 430, 14);
            lblPort.ForeColor = Muted;
            cStatus.Controls.Add(lblPort);

            var btnCopyJson = Btn("复制状态给 AI", 480, 90, 160, 22, false);
            btnCopyJson.Font = new Font("Microsoft YaHei UI", 8f);
            btnCopyJson.Click += delegate { Clipboard.SetText(statusJson); SetLog("状态 JSON 已复制到剪贴板。"); };
            cStatus.Controls.Add(btnCopyJson);

            /* ---------------- 操作 ---------------- */
            var cActions = new Card();
            cActions.SetBounds(20, 528, 660, 48);
            Controls.Add(cActions);

            var btnStart = Btn("开始挂课", 12, 4, 150, 38, true);
            btnStart.Font = new Font("Microsoft YaHei UI", 9.5f, FontStyle.Bold);
            btnStart.Click += delegate { StartWatch(); };
            cActions.Controls.Add(btnStart);

            var btnStop = Btn("停止", 170, 4, 96, 38, false);
            btnStop.Click += delegate { StopWatch(); };
            cActions.Controls.Add(btnStop);

            var btnRefresh = Btn("刷新状态", 274, 4, 110, 38, false);
            btnRefresh.Click += delegate { RefreshState(); };
            cActions.Controls.Add(btnRefresh);

            /* ---------------- 日志 ---------------- */
            var cLog = new Card();
            cLog.SetBounds(20, 584, 660, 128);
            Controls.Add(cLog);
            cLog.Controls.Add(CardTitle("运行日志"));

            log = new TextBox();
            log.Multiline = true; log.ScrollBars = ScrollBars.Vertical; log.ReadOnly = true;
            log.BorderStyle = BorderStyle.None;
            log.BackColor = Color.FromArgb(250, 252, 255);
            log.ForeColor = Color.FromArgb(51, 65, 85);
            log.Font = new Font("Consolas", 8.5f);
            log.SetBounds(12, 34, 430, 84);
            cLog.Controls.Add(log);

            emptyState = new PictureBox();
            emptyState.SetBounds(460, 6, 180, 116);
            emptyState.SizeMode = PictureBoxSizeMode.Zoom;
            emptyState.BackColor = Color.Transparent;
            emptyState.Image = LoadAsset("empty.jpg");
            cLog.Controls.Add(emptyState);

            /* ---------------- 右侧栏 ---------------- */
            var side = new Panel();
            side.SetBounds(692, 112, 288, 560);
            side.BackColor = Color.Transparent;
            Controls.Add(side);

            var cMascot = new Card();
            cMascot.SetBounds(0, 0, 288, 220);
            side.Controls.Add(cMascot);
            cMascot.Controls.Add(CardTitle("学习助手"));

            var mascot = new PictureBox();
            mascot.SetBounds(99, 20, 90, 120);
            mascot.SizeMode = PictureBoxSizeMode.Zoom;
            mascot.BackColor = Color.Transparent;
            mascot.Image = LoadAsset("mascot.png");
            cMascot.Controls.Add(mascot);

            var lblMascot = new Label();
            lblMascot.Text = "小星";
            lblMascot.Font = new Font("Microsoft YaHei UI", 13f, FontStyle.Bold);
            lblMascot.ForeColor = Ink;
            lblMascot.SetBounds(16, 144, 256, 26);
            cMascot.Controls.Add(lblMascot);

            var lblMascotSub = new Label();
            lblMascotSub.Text = "自动连播 · 自动跳过 · 自动记账";
            lblMascotSub.ForeColor = Muted;
            lblMascotSub.SetBounds(16, 172, 256, 18);
            cMascot.Controls.Add(lblMascotSub);

            var lblMascotTip = new Label();
            lblMascotTip.Text = "扩展更新后自动刷新已打开的学习通页面。";
            lblMascotTip.ForeColor = Accent;
            lblMascotTip.SetBounds(16, 194, 256, 18);
            cMascot.Controls.Add(lblMascotTip);

            var cQuick = new Card();
            cQuick.SetBounds(0, 232, 288, 190);
            side.Controls.Add(cQuick);
            cQuick.Controls.Add(CardTitle("快捷入口"));

            var btnFeature2 = Btn("功能中心", 16, 40, 256, 40, false);
            btnFeature2.Glyph = LoadAsset("ic-today.png");
            btnFeature2.Click += delegate
            {
                try { using (var fc = new FeatureCenter(this)) fc.ShowDialog(this); }
                catch (Exception ex) { SetLog("功能中心打开失败: " + ex.Message); }
            };
            cQuick.Controls.Add(btnFeature2);

            var btnExt = Btn("装 / 重载扩展", 16, 86, 256, 40, false);
            btnExt.Glyph = LoadAsset("ic-ext.png");
            btnExt.Click += delegate { ShowExtensionHelp(); };
            cQuick.Controls.Add(btnExt);

            var btnOpen = Btn("打开数据目录", 16, 132, 256, 40, false);
            btnOpen.Glyph = LoadAsset("ic-course.png");
            btnOpen.Click += delegate { OpenDataDir(); };
            cQuick.Controls.Add(btnOpen);

            var cSideInfo = new Card();
            cSideInfo.SetBounds(0, 434, 288, 126);
            side.Controls.Add(cSideInfo);
            cSideInfo.Controls.Add(CardTitle("状态一览"));

            lblExtStatus = new Label();
            lblExtStatus.Text = "● 扩展 " + BundledExtensionVersion();
            lblExtStatus.ForeColor = OkGreen;
            lblExtStatus.SetBounds(16, 38, 256, 18);
            cSideInfo.Controls.Add(lblExtStatus);

            var lblSide2 = new Label();
            lblSide2.Text = "● Windows 安装包 · " + version;
            lblSide2.ForeColor = OkGreen;
            lblSide2.SetBounds(16, 60, 256, 18);
            cSideInfo.Controls.Add(lblSide2);

            var lblSide3 = new Label();
            lblSide3.Text = "● 签名流程已接入（有证书才签）";
            lblSide3.ForeColor = Muted;
            lblSide3.SetBounds(16, 82, 256, 18);
            cSideInfo.Controls.Add(lblSide3);

            var lblSide4 = new Label();
            lblSide4.Text = "● 数据只存本机，不上传";
            lblSide4.ForeColor = Muted;
            lblSide4.SetBounds(16, 104, 256, 18);
            cSideInfo.Controls.Add(lblSide4);

            LoadConfig();
            ShowFirstRunGuide();
            ToggleAdvanced(); // 让「手填 ID」三个小标签也按开关初始隐藏，不留空标签
            cmbCourse.SelectedIndexChanged += delegate { ApplyCourseSelection(); };
            LoadCoursesAsync(false);
            LoadTodayAsync(); // 首屏就是今天的课与到期待办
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
            float ui = UiScale();
            ClientSize = new Size((int)(1000 * ui), (int)(720 * ui));
            ScaleLayout(this, ui);
        }

        static float UiScale()
        {
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) return g.DpiX / 96f;
        }

        // 手动按 DPI 放大所有控件的坐标与尺寸；字号用 point，GDI 自己会按 DPI 放大。
        // 不这样做的话，WinForms 只放大字、不放大控件框，文字会互相压住。
        static void ScaleLayout(Control parent, float f)
        {
            if (f <= 1.01f) return;
            foreach (Control c in parent.Controls)
            {
                var b = c.Bounds;
                c.Bounds = new Rectangle((int)Math.Round(b.X * f), (int)Math.Round(b.Y * f),
                                         (int)Math.Round(b.Width * f), (int)Math.Round(b.Height * f));
                if (c.Controls.Count > 0) ScaleLayout(c, f);
            }
        }

        // WinForms 只放大子控件、不放大窗体本身（没有设计器 AutoScaleDimensions 时），
        // 高 DPI 下窗口会比内容窄一圈。这里在自动缩放完成后按实际控件外框把窗体补到同尺寸。
        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            FitWindowToContent();
            // 高 DPI 下 WinForms 的 Font 自动缩放可能晚于 Shown 一拍，再补一次
            var t = new System.Windows.Forms.Timer();
            t.Interval = 400;
            t.Tick += delegate
            {
                t.Stop(); t.Dispose();
                FitWindowToContent();
            };
            t.Start();
            LoadExtensionStatusAsync();
        }

        void FitWindowToContent()
        {
            var wa = Screen.FromControl(this).WorkingArea;
            Location = new Point(wa.Left + Math.Max(0, (wa.Width - Width) / 2),
                                 wa.Top + Math.Max(0, (wa.Height - Height) / 2));
        }

        /* 给「功能中心」用的上下文：当前选中的课 */
        public string Cid { get { return txtCid.Text.Trim(); } }
        public string Clz { get { return txtClz.Text.Trim(); } }
        public string Cpi { get { return txtCpi.Text.Trim(); } }
        public string AppVersion { get { return version; } }
        public string EventsPath { get { return eventsPath; } }
        public string PushUrl { get { return pushUrl; } }

        /// <summary>测试按钮用：不管状态有没有变，强制记一条并（若已配置）推送一次。</summary>
        public void EmitTestEvent()
        {
            var st = new Dictionary<string, object>();
            st["status"] = "test";
            st["done"] = "0";
            st["totalDone"] = "0";
            st["courseId"] = txtCid.Text.Trim();
            lastEventKey = "";
            RecordEvent(st);
            SetLog(pushUrl == "" ? "已写一条测试事件（未配置回传地址，只落本地文件）。" : "已写一条测试事件并尝试 POST 到回传地址。");
        }

        /// <summary>设置/清空 webhook 回传地址；空字符串 = 关闭推送（事件仍写本地 jsonl）。</summary>
        public void SetPushUrl(string u)
        {
            string err = TrySetPushUrl(u);
            if (err != "") MessageBox.Show(this, err, "地址不对", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }

        /// <summary>
        /// 给 AI/CLI 用的同一套设置逻辑：不弹窗，返回 "" 表示成功，否则是错误文案。
        /// 这样「对方的 AI」可以自己把地址配好，不用人去点界面。
        /// </summary>
        public string TrySetPushUrl(string u)
        {
            u = (u ?? "").Trim();
            if (u != "" && !(u.StartsWith("http://") || u.StartsWith("https://")))
                return "回传地址必须以 http:// 或 https:// 开头。";
            if (u != "")
            {
                Uri parsed;
                if (!Uri.TryCreate(u, UriKind.Absolute, out parsed) || string.IsNullOrEmpty(parsed.Host))
                    return "回传地址不是合法 URL（缺少主机名）。";
            }
            pushUrl = u;
            SaveConfig();
            SetLog(u == "" ? "已关闭主动推送（本地事件照常记录）。" : "已开启主动推送：" + PushHost());
            WriteReport();
            return "";
        }

        /// <summary>只回主机名给外部看：带 token 的路径不回显，避免摊到对话/日志里。</summary>
        public string PushHost()
        {
            try { return pushUrl == "" ? "" : new Uri(pushUrl).Authority; }
            catch { return ""; }
        }
        public string CourseName
        {
            get
            {
                string t = cmbCourse.Text;
                int i = t.IndexOf(" · ");
                return i > 0 ? t.Substring(0, i).Trim() : t.Trim();
            }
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

        /// <summary>读嵌入资源里的美术素材；缺图不崩，返回 null 让控件退回纯色。</summary>
        Image LoadAsset(string name)
        {
            try
            {
                using (var st = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
                    return st == null ? null : new Bitmap(st);
            }
            catch { return null; }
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

        /// <summary>
        /// 把旧数据目录（%LOCALAPPDATA%\cxstudy）里**属于本客户端**的文件搬到新目录。
        ///
        /// 三条铁律：
        ///   1. 只搬白名单里的文件（launcher.json / events / report / status / watch/）；
        ///   2. 新目录已有同名文件就不覆盖（新的优先）；
        ///   3. 旧目录一个文件都不删 —— 那里同时是官方「学习通」客户端的数据目录（实测 853MB），
        ///      删它会破坏别人的东西。只在旧目录留一个 .migrated-to-* 说明。
        /// 失败不阻断启动：迁移是尽力而为，配置丢了用户还能重新填。
        /// </summary>
        static void MigrateLegacyDataDir(string newDir)
        {
            try
            {
                string baseDir = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                string oldDir = Path.Combine(baseDir, "cxstudy");
                if (string.Equals(Path.GetFullPath(oldDir), Path.GetFullPath(newDir), StringComparison.OrdinalIgnoreCase)) return;
                if (!Directory.Exists(oldDir)) return;

                Directory.CreateDirectory(newDir);
                string[] files = { "launcher.json", "launcher-events.jsonl", "launcher-report.json", "launcher-status.json" };
                foreach (string f in files)
                {
                    string s = Path.Combine(oldDir, f), d = Path.Combine(newDir, f);
                    if (File.Exists(s) && !File.Exists(d)) File.Copy(s, d, false);
                }

                string oldWatch = Path.Combine(oldDir, "watch"), newWatch = Path.Combine(newDir, "watch");
                if (Directory.Exists(oldWatch))
                {
                    Directory.CreateDirectory(newWatch);
                    foreach (string s in Directory.GetFiles(oldWatch))
                    {
                        string d = Path.Combine(newWatch, Path.GetFileName(s));
                        if (!File.Exists(d)) File.Copy(s, d, false);
                    }
                }

                string marker = Path.Combine(oldDir, ".migrated-to-" + "cxstudy-assistant");
                if (!File.Exists(marker))
                    File.WriteAllText(marker,
                        "本目录里属于「超星小助手」的配置已迁移到：\r\n" + newDir + "\r\n\r\n" +
                        "注意：本目录同时是官方「学习通」桌面客户端的数据目录，\r\n" +
                        "其余文件（latest/ latest_old/ RKCloudSDK/ 等）属于它，请不要删。\r\n");
            }
            catch
            {
                // 迁移失败不影响启动；旧配置还在旧目录里，用户重填一次即可
            }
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

        /// <summary>
        /// 读一次 `cxa today`，把「今天几节课 / 到期待办」写进日志框。
        /// 为什么不用新控件：布局只有一行空间（见 --uicheck 的 overflow=0），
        /// 而日志框本来就在首屏可见——先让人一打开就看到今天要干什么。
        /// </summary>
        void LoadTodayAsync()
        {
            var t = new System.Threading.Thread(delegate ()
            {
                string err;
                string outp = RunCliOut("today", 180000, out err);
                try
                {
                    BeginInvoke((Action)delegate
                    {
                        if (!string.IsNullOrEmpty(outp) && outp.Trim().Length > 0)
                        {
                            SetLog("=== 今日一屏（启动时读一次；点「刷新课程」会一并刷新）===");
                            foreach (string ln in outp.Replace("\r", "").Split('\n'))
                            {
                                if (ln.Trim().Length > 0) SetLog(ln);
                            }
                        }
                        else
                        {
                            SetLog("今日一屏：没读到（" + (err ?? "").Trim() + "）。先点「登录」授权一次。");
                        }
                    });
                }
                catch { }
            });
            t.IsBackground = true;
            t.Start();
        }


        /// <summary>
        /// 首启引导：第一次启动且没配回传地址时问一次，只问一次。
        /// 为什么要问：分发版装完是空白能力，不提示的话用户根本不知道有「回传」这件事；
        /// 但也不能强制——选「以后再说」就写 firstRunDone，不再打扰。
        /// </summary>
        void ShowFirstRunGuide()
        {
            try
            {
                if (firstRunDone) return;
                // 静默安装/自动化测试不该弹窗：命令行 --no-firstrun 或环境变量 CXP_NO_FIRSTRUN=1
                bool noGuide = Environment.GetEnvironmentVariable("CXP_NO_FIRSTRUN") == "1";
                foreach (string a in Environment.GetCommandLineArgs()) if (a == "--no-firstrun") noGuide = true;
                if (noGuide) { firstRunDone = true; try { SaveConfig(); } catch { } return; }
                if (pushUrl != "")
                {
                    firstRunDone = true; SaveConfig(); return;
                }
                var r = MessageBox.Show(
                    "要不要现在配置「回传」地址？\n\n" +
                    "配了之后，本客户端每次开始/停止/换课/进度变化都会 POST 一条 JSON 到你填的地址，\n" +
                    "AI 就能知道你这边在干什么。\n\n" +
                    "不配也能用：事件照常写到本机 launcher-events.jsonl，AI 读文件同样能拿到。\n" +
                    "地址只存本机，不进报告、不跟包走。",
                    "首次使用 · 回传（可选）",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);
                firstRunDone = true;
                SaveConfig();
                if (r == DialogResult.Yes)
                {
                    SetLog("首启引导：在「全部功能 → 回传」里填 http(s) 地址即可，或让 AI 跑 cxa push set <url>。");
                    MessageBox.Show(
                        "在「全部功能 → 回传」页填写地址并保存；\n" +
                        "也可以直接让 AI 执行：cxa push set <你的地址>\n\n" +
                        "只想本地留痕：什么都不用做。",
                        "怎么配",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                }
                else SetLog("首启引导：跳过（以后可在「全部功能 → 回传」里配置，或让 AI 跑 cxa push set）。");
            }
            catch (Exception ex) { try { SetLog("首启引导失败：" + ex.Message); } catch { } }
        }

        void SetLog(string s)
        {
            string line = "[" + DateTime.Now.ToString("HH:mm:ss") + "] " + s + Environment.NewLine;
            if (emptyState != null && emptyState.Visible) emptyState.Visible = false;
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

        /// <summary>同 RunCli，但把 stdout / stderr 分开返回（读课程列表要纯 stdout，报错要 stderr）。</summary>
        string RunCliOut(string args, int timeoutMs, out string err)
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
            err = (p.StandardError.ReadToEnd() ?? "").Trim();
            if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } err = "TIMEOUT"; return ""; }
            return o;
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
                r["eventsPath"] = eventsPath;
                r["pushEnabled"] = pushUrl != "";
                File.WriteAllText(reportPath, new JavaScriptSerializer().Serialize(r), Encoding.UTF8);
                RecordEvent(st);
            }
            catch (Exception ex) { try { SetLog("报告写入失败: " + ex.Message); } catch { } }
        }

        /// <summary>
        /// 事件队列：动作/状态变了才追加一行，AI 可以直接 tail 这个 jsonl，
        /// 不依赖定时任务、也不依赖某台机器的会话。分发时默认就有。
        /// </summary>
        void RecordEvent(Dictionary<string, object> st)
        {
            try
            {
                string key = lastAction + "|" + S(st, "status") + "|" + S(st, "done");
                bool changed = key != lastEventKey;
                // 进度心跳：**正在播放**且距上次事件已过 heartbeatMin 分钟时，
                // 即使 done 没变化也补一条（kind=progress），让 AI 知道"还在跑、没卡死"。
                // 为什么按时间而不是按 done：长视频几分钟才涨 1 个百分点，
                // 只按 done 去重会让外界半小时收不到任何消息，看起来像挂了。
                bool heartbeat = false;
                if (!changed && heartbeatMin > 0 && S(st, "status") == "playing")
                {
                    heartbeat = lastEventAt == DateTime.MinValue
                        || (DateTime.Now - lastEventAt).TotalMinutes >= heartbeatMin;
                }
                if (!changed && !heartbeat) return;
                if (changed) lastEventKey = key;

                var ev = new Dictionary<string, object>();
                ev["schema"] = 1;
                ev["source"] = "cxstudy-launcher";
                ev["ts"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
                ev["version"] = version;
                ev["machine"] = Environment.MachineName;
                ev["action"] = lastAction;
                ev["watchStatus"] = S(st, "status");
                ev["done"] = S(st, "done");
                ev["total"] = S(st, "totalDone");
                ev["courseId"] = S(st, "courseId");
                ev["pushEnabled"] = pushUrl != "";
                ev["kind"] = heartbeat && !changed ? "progress" : "state";
                string line = new JavaScriptSerializer().Serialize(ev) + "\n";

                Directory.CreateDirectory(Path.GetDirectoryName(eventsPath));
                if (File.Exists(eventsPath) && new FileInfo(eventsPath).Length > 2 * 1024 * 1024)
                    File.WriteAllText(eventsPath, "", Encoding.UTF8); // 超 2MB 直接重开，事件不是账本
                File.AppendAllText(eventsPath, line, Encoding.UTF8);

                lastEventAt = DateTime.Now;
                if (pushUrl != "") PushEvent(ev);
            }
            catch (Exception ex) { try { SetLog("事件写入失败: " + ex.Message); } catch { } }
        }

        /// <summary>可选的 webhook 推送：只发事件，不重试、不阻塞 UI；失败写日志，下次事件再发。</summary>
        void PushEvent(Dictionary<string, object> ev)
        {
            if (pushBusy) return; // 上一个还没回，跳过这一条，不堆线程
            pushBusy = true;
            string url = pushUrl;
            string body = new JavaScriptSerializer().Serialize(ev);
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    var req = (HttpWebRequest)WebRequest.Create(url);
                    req.Method = "POST";
                    req.ContentType = "application/json; charset=utf-8";
                    req.Timeout = 5000;
                    req.ReadWriteTimeout = 5000;
                    req.UserAgent = "cxstudy-launcher/" + version;
                    byte[] data = Encoding.UTF8.GetBytes(body);
                    req.ContentLength = data.Length;
                    using (var s = req.GetRequestStream()) s.Write(data, 0, data.Length);
                    using (var resp = req.GetResponse()) { }
                }
                catch (Exception ex)
                {
                    try { BeginInvoke(new Action(delegate { SetLog("回传失败: " + ex.Message); })); } catch { }
                }
                finally { pushBusy = false; }
            });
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
                pushUrl = S(d, "pushUrl");
                int hb; if (int.TryParse(S(d, "heartbeatMin"), out hb)) heartbeatMin = hb;
                firstRunDone = S(d, "firstRunDone") == "1";
                SyncLoginMode();
            }
            catch { }
        }

        /// <summary>
        /// 读课程列表填下拉框。**用 `courses --plain`（一行一课）而不是 --json**：
        /// 启动器只为一个下拉框，不值得把嵌套 JSON 再解一遍；字段里的 | 已在 CLI 侧换成 ／。
        /// 登录态失效时会读到空——此时明确说「先登录」，而不是给个空下拉框让用户以为没课。
        /// </summary>
        void LoadCoursesAsync(bool fromUser)
        {
            if (loadingCourses) return;
            loadingCourses = true;
            if (fromUser) SetLog("正在读取课程列表…");
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                string outp = "";
                string err = "";
                try { outp = RunCliOut("courses --plain", 90000, out err); }
                catch (Exception ex) { err = ex.Message; }
                var rows = new System.Collections.Generic.List<string[]>();
                foreach (string raw in (outp ?? "").Split('\n'))
                {
                    string line = raw.Trim();
                    if (line == "") continue;
                    string[] parts = line.Split('|');
                    if (parts.Length < 4) continue;
                    rows.Add(parts);
                }
                // 旧版 CLI 没有 --plain（装的还是 0.22.6 之前的包时会这样）。
                // 这时退到 --json 再解一遍：不能让「命令不认」被显示成「你没登录」——那是假诊断。
                string fallbackNote = "";
                if (rows.Count == 0)
                {
                    string j = "";
                    try { j = RunCliOut("courses --json", 90000, out err); } catch (Exception ex) { err = ex.Message; }
                    rows = ParseCoursesJson(j);
                    if (rows.Count > 0) fallbackNote = "（当前是旧版 CLI，已按 --json 读取）";
                }
                try
                {
                    BeginInvoke((Action)delegate
                    {
                        loadingCourses = false;
                        courseRows.Clear();
                        cmbCourse.Items.Clear();
                        if (rows.Count == 0)
                        {
                            string why = (err ?? "").Trim();
                            if (why == "") why = "命令没返回任何课程";
                            SetLog("读不到课程列表：" + why + "。先点「登录」授权一次，再点「刷新课程」。");
                            return;
                        }
                        courseRows.AddRange(rows);
                        cmbCourse.Items.Add("— 点这里选课（共 " + rows.Count + " 门）—");
                        foreach (string[] p in rows)
                        {
                            string label = p[3];
                            if (p.Length > 4 && p[4] != "") label += " · " + p[4];
                            cmbCourse.Items.Add(label);
                        }
                        cmbCourse.SelectedIndex = 0;
                        PreselectSavedCourse();
                        if (fromUser) SetLog("读到 " + courseRows.Count + " 门课，点下拉框选一门就开始。" + fallbackNote);
                    });
                }
                catch { loadingCourses = false; }
            });
        }

        /// <summary>
        /// 兜底解析 `courses --json`（旧版 CLI 没有 --plain 时用）。
        /// 只取四个字段；解析不出来就返回空列表——**不猜**，让上层说「读不到」而不是显示半截课。
        /// </summary>
        System.Collections.Generic.List<string[]> ParseCoursesJson(string json)
        {
            var rows = new System.Collections.Generic.List<string[]>();
            if (string.IsNullOrWhiteSpace(json)) return rows;
            try
            {
                var ser = new JavaScriptSerializer();
                ser.MaxJsonLength = 8 * 1024 * 1024;
                var doc = ser.DeserializeObject(json) as Dictionary<string, object>;
                if (doc == null || !doc.ContainsKey("courses")) return rows;
                // JavaScriptSerializer 把 JSON 数组反序列化成 ArrayList（ICollection），
                // 不是 object[]；`as object[]` 在这里恒为 null，课程列表就永远读成 0 门。
                var list = doc["courses"] as System.Collections.IEnumerable;
                if (list == null) return rows;
                foreach (object it in list)
                {
                    var c = it as Dictionary<string, object>;
                    if (c == null) continue;
                    // csc v4 只支持 C# 5，**没有局部函数**（写成 string F(k){} 会报 CS1513）——只能用委托变量。
                    Func<string, string> F = delegate(string k)
                    {
                        return c.ContainsKey(k) && c[k] != null ? Convert.ToString(c[k]) : "";
                    };
                    string name = F("name");
                    if (name == "") continue;
                    rows.Add(new string[] { F("courseId"), F("classId"), F("personId"), name, F("teacher") });
                }
            }
            catch { rows.Clear(); }
            return rows;
        }

        /// <summary>把已保存的 cid 在下拉框里选中（重启后不用重选）。</summary>
        void PreselectSavedCourse()
        {
            string want = txtCid.Text.Trim();
            if (want == "") return;
            for (int i = 0; i < courseRows.Count; i++)
            {
                if (courseRows[i][0] == want) { cmbCourse.SelectedIndex = i + 1; return; }
            }
        }

        /// <summary>
        /// 不开窗跑一遍「读课程列表」并写证据文件，返回读到的课程数。
        /// 走的是和下拉框**同一条**路径（同一个 RunCliOut / 同一个解析），所以它绿 = 下拉框也不空。
        /// </summary>
        public int DumpCourses(string outPath, StringBuilder sb)
        {
            string err;
            string plain = RunCliOut("courses --plain", 90000, out err);
            sb.AppendLine("cmd: courses --plain");
            sb.AppendLine("stdout_lines: " + (plain ?? "").Split('\n').Length);
            sb.AppendLine("stderr: " + (err ?? "").Trim());
            var rows = new System.Collections.Generic.List<string[]>();
            foreach (string raw in (plain ?? "").Split('\n'))
            {
                string line = raw.Trim();
                if (line == "") continue;
                string[] q = line.Split('|');
                if (q.Length < 4) continue;
                rows.Add(q);
            }
            string how = "plain";
            if (rows.Count == 0)
            {
                string j = RunCliOut("courses --json", 90000, out err);
                rows = ParseCoursesJson(j);
                how = "json-fallback";
                sb.AppendLine("json_stderr: " + (err ?? "").Trim());
            }
            sb.AppendLine("parsed_by: " + how);
            sb.AppendLine("courses: " + rows.Count);
            for (int i = 0; i < rows.Count; i++)
            {
                string[] q = rows[i];
                sb.AppendLine((i + 1) + ". " + q[3] + " | cid=" + q[0] + " clz=" + q[1] + " cpi=" + q[2]);
            }
            return rows.Count;
        }

        void ApplyCourseSelection()
        {
            int i = cmbCourse.SelectedIndex;
            // 第 0 项是「点这里选课」占位，不指向任何课程
            if (i <= 0 || i - 1 >= courseRows.Count) return;
            string[] p = courseRows[i - 1];
            txtCid.Text = p[0];
            txtClz.Text = p[1];
            txtCpi.Text = p[2];
            SaveConfig();
        }

        void ToggleAdvanced()
        {
            bool on = chkAdv.Checked;
            txtCid.Visible = on; txtClz.Visible = on; txtCpi.Visible = on;
            if (advLabels != null) foreach (Label l in advLabels) if (l != null) l.Visible = on;
            if (on) SetLog("已展开手填 ID（一般不需要：课程下拉框会自动带）。");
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
                d["pushUrl"] = pushUrl;
                d["heartbeatMin"] = heartbeatMin.ToString();
                d["firstRunDone"] = firstRunDone ? "1" : "0";
                File.WriteAllText(cfgPath, new JavaScriptSerializer().Serialize(d), Encoding.UTF8);
            }
            catch (Exception ex) { SetLog("保存失败: " + ex.Message); }
        }

        void StartWatch()
        {
            if (txtCid.Text.Trim() == "" || txtClz.Text.Trim() == "" || txtCpi.Text.Trim() == "")
            { SetLog("还没选课：上面「课程 / 播放」里点开下拉框选一门（没有列表就点「刷新课程」）。"); return; }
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
            // 给 AI 的回传里带上「这客户端用哪个 node / 哪个 cli 脚本」，
            // 出问题时不用反问用户装在哪、跑的是哪份代码。
            d["node"] = nodeExe;
            d["cli"] = cliPath;
            d["dataDir"] = DataRoot;
            d["eventsPath"] = eventsPath;
            d["pushEnabled"] = pushUrl != "";
            // 只给主机名，不给完整地址（地址里可能带 token）；AI 排障够用
            d["pushHost"] = PushHost();
            // 告诉对方的 AI「这个口子能自己配」，省得人去点界面
            d["pushApi"] = "POST /push {\"url\":\"https://...\"} | POST /push {\"url\":\"\"} 关闭 | POST /push/test";
            d["pushCli"] = "cxa push set <url> | cxa push off | cxa push test";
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
                string path = Path.Combine(DataRoot, "launcher-status.json");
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
                        // 先读到空行，再按 Content-Length 读完 body（POST /push 要用）
                        var ms = new MemoryStream();
                        var buf = new byte[4096];
                        int contentLength = 0;
                        bool headerDone = false;
                        while (true)
                        {
                            int n = s.Read(buf, 0, buf.Length);
                            if (n <= 0) break;
                            ms.Write(buf, 0, n);
                            if (!headerDone)
                            {
                                string headText = Encoding.ASCII.GetString(ms.ToArray());
                                int idx = headText.IndexOf("\r\n\r\n");
                                if (idx >= 0)
                                {
                                    headerDone = true;
                                    var mlen = Regex.Match(headText, "(?i)^Content-Length:\\s*(\\d+)", RegexOptions.Multiline);
                                    if (mlen.Success) contentLength = int.Parse(mlen.Groups[1].Value);
                                    // 头已完整：body 已到的部分留在 ms 里，继续读够
                                    if (ms.Length - (idx + 4) >= contentLength) break;
                                }
                            }
                            else if (ms.Length >= contentLength) break;
                        }
                        byte[] all = ms.ToArray();
                        string req = Encoding.UTF8.GetString(all);
                        int hend = req.IndexOf("\r\n\r\n");
                        string head = hend >= 0 ? req.Substring(0, hend) : req;
                        string body = hend >= 0 ? req.Substring(hend + 4) : "";
                        string method = "GET";
                        string path = "/";
                        var m = Regex.Match(head, "^(GET|POST)\\s+(\\S+)");
                        if (m.Success) { method = m.Groups[1].Value; path = m.Groups[2].Value; }

                        if (path.StartsWith("/log"))
                        {
                            string bodyText;
                            lock (logBuf) { bodyText = logBuf.ToString(); }
                            Respond(s, "text/plain; charset=utf-8", bodyText);
                        }
                        else if (path.StartsWith("/push"))
                        {
                            RespondPush(s, method, path, body);
                        }
                        else if (path.StartsWith("/status"))
                        {
                            WriteStatus();
                            Respond(s, "application/json; charset=utf-8", statusJson);
                        }
                        else
                        {
                            Respond(s, "text/plain; charset=utf-8", "超星小助手\nGET /status\nGET /log\nGET /push\nPOST /push {url}\nPOST /push/test\n");
                        }
                    }
                }
                catch { Thread.Sleep(500); }
            }
        }

        /// <summary>
        /// 本机控制口：让「对方的 AI」自己配置回传，不用人点界面。
        /// 只监听 127.0.0.1，只能改这一项（不暴露挂课/登录等能力）。
        /// </summary>
        void RespondPush(Stream s, string method, string path, string body)
        {
            var r = new Dictionary<string, object>();
            try
            {
                if (path.StartsWith("/push/test"))
                {
                    BeginInvoke(new Action(delegate { EmitTestEvent(); }));
                    r["ok"] = true; r["accepted"] = "test";
                }
                else if (method == "POST")
                {
                    var d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(string.IsNullOrEmpty(body) ? "{}" : body);
                    string action = S(d, "action");
                    string url = S(d, "url");
                    if (action == "status")
                    {
                        r["ok"] = true;
                    }
                    else
                    {
                        // 必须回 UI 线程改（要写配置、刷新界面、写报告）
                        object res = Invoke(new Func<string, string>(TrySetPushUrl), url);
                        string err = res == null ? "" : res.ToString();
                        if (err != "") { r["ok"] = false; r["error"] = err; }
                        else { r["ok"] = true; r["urlChanged"] = true; }
                    }
                }
                else
                {
                    r["ok"] = true;
                }
                r["pushEnabled"] = pushUrl != "";
                r["pushHost"] = PushHost();
                r["eventsPath"] = eventsPath;
                r["version"] = version;
            }
            catch (Exception ex)
            {
                r["ok"] = false; r["error"] = ex.Message;
            }
            Respond(s, "application/json; charset=utf-8", new JavaScriptSerializer().Serialize(r));
        }

        void Respond(Stream s, string type, string body)
        {
            var bytes = Encoding.UTF8.GetBytes(body);
            string head = "HTTP/1.1 200 OK\r\nContent-Type: " + type + "\r\nContent-Length: " + bytes.Length + "\r\nConnection: close\r\n\r\n";
            s.Write(Encoding.ASCII.GetBytes(head), 0, head.Length);
            s.Write(bytes, 0, bytes.Length);
        }

        /// <summary>
        /// 扩真实目录：新布局在 toolkit\extension（cliPath 也带 toolkit 这一层），
        /// 旧布局在 appDir\extension —— 两个都认，都不在就如实说。
        /// </summary>
        string FindExtensionDir()
        {
            string a = Path.Combine(appDir, "toolkit", "extension");
            if (Directory.Exists(a) && File.Exists(Path.Combine(a, "manifest.json"))) return a;
            string b = Path.Combine(appDir, "extension");
            if (Directory.Exists(b) && File.Exists(Path.Combine(b, "manifest.json"))) return b;
            return null;
        }

        /// <summary>找本机真装的 Chrome / Edge；都没有返回 null（不再假装能启动豆包）。</summary>
        string FindBrowser()
        {
            string[] exeNames = { "chrome.exe", "msedge.exe" };
            string[] regRoots = {
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe",
                @"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe",
            };
            foreach (var sub in regRoots)
            {
                foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
                {
                    try
                    {
                        using (var k = RegistryKey.OpenBaseKey(hive, RegistryView.Default).OpenSubKey(sub))
                        {
                            var v = k == null ? null : k.GetValue(null) as string;
                            if (!string.IsNullOrEmpty(v) && File.Exists(v)) return v;
                        }
                    }
                    catch { }
                }
            }
            string[] common = {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
            };
            foreach (var p in common) if (File.Exists(p)) return p;
            foreach (var exe in exeNames)
            {
                try
                {
                    var p = Environment.GetEnvironmentVariable("PATH") ?? "";
                    foreach (var dir in p.Split(';'))
                    {
                        if (string.IsNullOrWhiteSpace(dir)) continue;
                        var cand = Path.Combine(dir.Trim(), exe);
                        if (File.Exists(cand)) return cand;
                    }
                }
                catch { }
            }
            return null;
        }

        string BundledExtensionVersion()
        {
            try
            {
                string dir = FindExtensionDir();
                if (dir == null) return "?";
                string mf = Path.Combine(dir, "manifest.json");
                if (!File.Exists(mf)) return "?";
                var m = Regex.Match(File.ReadAllText(mf), "\"version\"\\s*:\\s*\"([0-9.]+)\"");
                return m.Success ? m.Groups[1].Value : "?";
            }
            catch { return "?"; }
        }

        /// <summary>
        /// 读 cxa ext status，显示浏览器实际加载的扩展版本。
        /// 目的：同学把新包覆盖到磁盘后，Chrome 仍跑旧 content script；这里直接判红，
        /// 让他看到「Chrome 仍加载 0.3.3」而不是继续等一个永远不会跳的页面。
        /// </summary>
        void LoadExtensionStatusAsync()
        {
            var th = new Thread(delegate()
            {
                string outp = "", err = "";
                try { outp = RunCliOut("ext status", 20000, out err); }
                catch (Exception ex) { err = ex.Message; }
                string loaded = "";
                try
                {
                    var m = Regex.Match(outp ?? "", "超星自动连播[^\r\n]*?v([0-9]+\\.[0-9]+\\.[0-9]+)");
                    if (m.Success) loaded = m.Groups[1].Value;
                }
                catch { }
                try
                {
                    BeginInvoke(new Action(delegate()
                    {
                        if (lblExtStatus == null) return;
                        string disk = BundledExtensionVersion();
                        if (loaded.Length == 0)
                        {
                            lblExtStatus.Text = "● 扩展 " + disk + " · 浏览器未检测到";
                            lblExtStatus.ForeColor = Muted;
                        }
                        else if (disk != "?" && disk != loaded)
                        {
                            lblExtStatus.Text = "● 扩展旧版 " + loaded + " · 请点重载";
                            lblExtStatus.ForeColor = BadRed;
                        }
                        else
                        {
                            lblExtStatus.Text = "● 扩展 " + loaded + " · 已是最新";
                            lblExtStatus.ForeColor = OkGreen;
                        }
                    }));
                }
                catch { }
            });
            th.IsBackground = true;
            th.Start();
        }
        void ShowExtensionHelp()
        {
            SaveConfig();
            string path = FindExtensionDir();
            if (path == null)
            {
                MessageBox.Show(
                    "没找到扩展目录（应该在安装目录的 toolkit\\extension 里）。\n\n" +
                    "安装目录：" + appDir + "\n\n" +
                    "这通常说明安装不完整：重新跑一次 setup.exe 即可（登录态不会丢）。",
                    "装 / 重载扩展", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return;
            }
            Clipboard.SetText(path);
            string browser = FindBrowser();
            var r = MessageBox.Show(
                "浏览器扩展目录（已复制到剪贴板）：\n" + path + "\n\n" +
                "装法（Chrome / Edge 里一次性）：\n" +
                "1. 地址栏打开 chrome://extensions（Edge 也是这个地址）\n" +
                "2. 打开右上角“开发者模式”\n" +
                "3. 点“加载已解压的扩展程序”，选上面这个目录\n\n" +
                "更新时：在 chrome://extensions 里找到“超星自动连播”，点一次“重新加载”。\n" +
                "Chrome 不会自动替换内存里的旧扩展；不点重载，页面还在跑旧版，表现就是“还是不自动跳”。\n\n" +
                (browser == null
                    ? "注意：没在这台机器上找到 Chrome / Edge，请先装其中一个，或手动打开浏览器扩展页。"
                    : "要现在打开浏览器吗？"),
                "装 / 重载扩展", browser == null ? MessageBoxButtons.OK : MessageBoxButtons.YesNo, MessageBoxIcon.Information);
            if (browser != null && r == DialogResult.Yes)
            {
                try { Process.Start(browser, "chrome://extensions"); }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "打开浏览器失败：" + ex.Message + "\n\n" +
                        "手动打开也可以：地址栏输入 chrome://extensions，\n" +
                        "路径已复制，直接粘进“加载已解压的扩展程序”。",
                        "装 / 重载扩展", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
            }
        }

        void OpenDataDir()
        {
            string dir = DataRoot;
            Directory.CreateDirectory(dir);
            Process.Start("explorer.exe", dir);
        }
    }

    static class Program
    {
        [DllImport("user32.dll")]
        static extern bool SetProcessDPIAware();

        [STAThread]
        static void Main(string[] args)
        {
            // 先声明 DPI 感知：否则 150% 缩放下 Windows 会把窗口坐标虚拟化，
            // 窗口按 100% 尺寸创建、控件却按 150% 绘制，右侧和底部会被裁掉。
            try { SetProcessDPIAware(); } catch { }
            bool selftest = false;
            bool uicheck = false;
            foreach (string a in args) if (a == "--selftest") selftest = true;
            else if (a == "--uicheck") uicheck = true;

            // --courses-dump <file>：不开窗跑一遍「读课程列表」，把解析结果写文件（可判定证据）。
            int dumpIdx = Array.IndexOf(args, "--courses-dump");
            if (dumpIdx >= 0 && dumpIdx + 1 < args.Length)
            {
                string outPath = args[dumpIdx + 1];
                var sb2 = new StringBuilder();
                int code2 = 0;
                try
                {
                    using (var f = new MainForm())
                    {
                        f.CreateControl();
                        int n = f.DumpCourses(outPath, sb2);
                        if (n <= 0) code2 = 1;
                    }
                }
                catch (Exception ex) { sb2.AppendLine("EXCEPTION " + ex.Message); code2 = 2; }
                try { File.WriteAllText(outPath, sb2.ToString(), new UTF8Encoding(false)); } catch { }
                Environment.Exit(code2);
            }

            if (uicheck)
            {
                // 数据根：与主窗口同一规则（CXA_LAUNCHER_HOME > %LOCALAPPDATA%\cxstudy-assistant）
                string uRoot = Environment.GetEnvironmentVariable("CXA_LAUNCHER_HOME");
                if (string.IsNullOrWhiteSpace(uRoot))
                {
                    uRoot = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy-assistant");
                }
                string outFile = Path.Combine(uRoot, "launcher-uicheck.txt");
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
                // 数据根：与主窗口同一规则（CXA_LAUNCHER_HOME > %LOCALAPPDATA%\cxstudy-assistant）
                string selfRoot = Environment.GetEnvironmentVariable("CXA_LAUNCHER_HOME");
                if (string.IsNullOrWhiteSpace(selfRoot))
                {
                    selfRoot = Path.Combine(
                        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "cxstudy-assistant");
                }
                string node = Path.Combine(dir, "runtime", "node.exe");
                string cli = Path.Combine(dir, "toolkit", "src", "cli.mjs");
                sb.AppendLine("dir=" + dir);
                sb.AppendLine("node=" + (File.Exists(node) ? node : "MISSING(use PATH)"));
                sb.AppendLine("cli=" + (File.Exists(cli) ? cli : "MISSING"));
                string state = Path.Combine(selfRoot, "watch", "state.json");
                sb.AppendLine("state=" + (File.Exists(state) ? state : "MISSING"));
                try
                {
                    var psi = new ProcessStartInfo(node, "\"" + cli + "\" watch status --json");
                    psi.UseShellExecute = false; psi.CreateNoWindow = true; psi.RedirectStandardOutput = true; psi.RedirectStandardError = true; psi.StandardOutputEncoding = Encoding.UTF8;
                    var pr = Process.Start(psi); string o = pr.StandardOutput.ReadToEnd(); pr.WaitForExit(15000);
                    sb.AppendLine("watch=" + o.Trim());
                }
                catch (Exception ex) { sb.AppendLine("watch=ERROR " + ex.Message); }
                string outFile = Path.Combine(selfRoot, "launcher-selftest.txt");
                Directory.CreateDirectory(Path.GetDirectoryName(outFile));
                File.WriteAllText(outFile, sb.ToString(), Encoding.UTF8);
                Environment.Exit(0);
            }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            // 0.24.0：UI 线程异常先落盘再提示，别只弹一个没有上下文的「内存不足」。
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, ThreadExceptionEventArgs e)
            {
                try
                {
                    File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "launcher-ui-error.log"), e.Exception.ToString());
                }
                catch { }
                MessageBox.Show(e.Exception.Message + "\n\n详细信息已写入 launcher-ui-error.log",
                    "超星小助手 · 界面异常", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };
            Application.Run(new MainForm());
        }
    }
}








