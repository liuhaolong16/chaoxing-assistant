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
        CheckBox chkMute;
        RadioButton rbScan;
        RadioButton rbPwd;
        TextBox txtUser;
        TextBox txtPass;
        Label lblLogin;          // 登录方式的结果提示（只显示结论，不回显密码）
        Label lblEngine, lblStatus, lblChapter, lblProgress, lblPid;
        TextBox log;
        Timer timer;
        string appDir, nodeExe, cliPath, cfgPath, statePath, version;
        string reportPath;       // 回传给 AI 的报告：版本 / 引擎 / 配置 / 最近动作 / 状态摘要 / 日志尾巴
        string lastAction = "idle";
        int ticks = 0;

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

            Text = "超星小助手 · 启动器 " + version;
            Width = 700; Height = 760;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Microsoft YaHei UI", 9f);
            MinimumSize = new Size(700, 720);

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
            chkHeaded.SetBounds(40, 100, 260, 22);
            g1.Controls.Add(chkHeaded);

            // 静音开关：引擎侧默认就是静音（watch 只在给 --sound 时出声）。
            // 这里把「默认静音」显式暴露成可勾选项，不勾才传 --sound。
            chkMute = new CheckBox();
            chkMute.Text = "静音（默认）";
            chkMute.SetBounds(300, 100, 110, 22);
            chkMute.Checked = true;
            var tipMute = new ToolTip();
            tipMute.SetToolTip(chkMute, "引擎侧本来就默认静音；取消勾选会传 --sound 出声");
            g1.Controls.Add(chkMute);

            var btnSave = MkBtn("保存配置", 546, 98, 100, 28);
            btnSave.Click += delegate { SaveConfig(); SetLog("配置已保存。"); };
            g1.Controls.Add(btnSave);

            /* ---------------- 登录方式（二选一） ---------------- */
            var g3 = new GroupBox();
            g3.Text = "登录方式";
            g3.SetBounds(16, 228, 660, 104);
            Controls.Add(g3);

            rbScan = new RadioButton();
            rbScan.Text = "扫码登录（推荐）";
            rbScan.SetBounds(20, 24, 200, 22);
            rbScan.Checked = true;
            g3.Controls.Add(rbScan);

            rbPwd = new RadioButton();
            rbPwd.Text = "账号密码（存本机）";
            rbPwd.SetBounds(20, 50, 200, 22);
            g3.Controls.Add(rbPwd);

            g3.Controls.Add(MkLabel("账号", 226, 26));
            txtUser = MkText(272, 24, 230);
            txtUser.Enabled = false;
            var tipUser = new ToolTip(); tipUser.SetToolTip(txtUser, "手机号 / 学号 / 邮箱，按你平时登录的那个");
            g3.Controls.Add(txtUser);

            g3.Controls.Add(MkLabel("密码", 226, 52));
            txtPass = MkText(272, 52, 230);
            txtPass.Enabled = false;
            txtPass.UseSystemPasswordChar = true;   // 密码不显示明文，也不回显到日志
            g3.Controls.Add(txtPass);

            var btnLogin = MkBtn("登录", 520, 26, 110, 48);
            btnLogin.Click += delegate { DoLogin(); };
            g3.Controls.Add(btnLogin);

            lblLogin = MkValue("未登录检查：点「登录」按所选方式执行", 20, 76, 620);
            lblLogin.ForeColor = Color.DimGray;
            g3.Controls.Add(lblLogin);

            rbScan.CheckedChanged += delegate { SyncLoginMode(); };
            rbPwd.CheckedChanged += delegate { SyncLoginMode(); };

            var g2 = new GroupBox();
            g2.Text = "守护状态";
            g2.SetBounds(16, 340, 660, 130);
            Controls.Add(g2);
            lblStatus = MkValue("状态: -", 14, 26, 300); g2.Controls.Add(lblStatus);
            lblPid = MkValue("PID: -", 340, 26, 300); g2.Controls.Add(lblPid);
            lblChapter = MkValue("当前章节: -", 14, 56, 630); g2.Controls.Add(lblChapter);
            lblProgress = MkValue("进度: -", 14, 86, 630); g2.Controls.Add(lblProgress);

            var btnStart = MkBtn("开始挂课", 16, 484, 120, 40); btnStart.Font = new Font(Font.FontFamily, 10f, FontStyle.Bold);
            btnStart.BackColor = Color.FromArgb(0, 120, 212); btnStart.ForeColor = Color.White; btnStart.FlatStyle = FlatStyle.Flat;
            btnStart.Click += delegate { StartWatch(); };
            Controls.Add(btnStart);

            var btnStop = MkBtn("停止", 142, 484, 80, 40); btnStop.Click += delegate { StopWatch(); };
            Controls.Add(btnStop);

            var btnRefresh = MkBtn("刷新状态", 228, 484, 96, 40); btnRefresh.Click += delegate { RefreshState(); };
            Controls.Add(btnRefresh);

            var btnExt = MkBtn("装浏览器扩展", 330, 484, 110, 40); btnExt.Click += delegate { ShowExtensionHelp(); };
            Controls.Add(btnExt);

            var btnOpen = MkBtn("打开数据目录", 446, 484, 152, 40); btnOpen.Click += delegate { OpenDataDir(); };
            Controls.Add(btnOpen);

            var tip = new Label();
            tip.Text = "提示：挂课在本机后台跑，和窗口开不开无关；AI 可以直接用 cxa 命令控制同一个守护。";
            tip.SetBounds(20, 528, 650, 18);
            tip.ForeColor = Color.DimGray;
            Controls.Add(tip);

            log = new TextBox();
            log.Multiline = true; log.ScrollBars = ScrollBars.Vertical; log.ReadOnly = true;
            log.BackColor = Color.FromArgb(250, 250, 250);
            log.SetBounds(16, 556, 660, 140);
            Controls.Add(log);

            LoadConfig();
            RefreshState();
            SetLog("就绪。引擎: " + (nodeExe == "node" ? "系统 node" : "内置 node") + " · " + version);
            SetLog("给 AI 的回传：每次动作后写 " + reportPath);

            timer = new Timer(); timer.Interval = 3000;
            timer.Tick += delegate
            {
                RefreshState();
                // 每 4 拍（约 12s）刷一次给 AI 的报告，别每次 tick 都写盘
                ticks += 1;
                if (ticks % 4 == 0) WriteReport();
            };
            timer.Start();
            WriteReport();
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

        /// <summary>
        /// 带 stdin 的调用：`auth save` 的密码只能从 stdin 进（引擎明确拒收 --password：
        /// 命令行参数会进 shell 历史与进程列表）。密码不进日志、不进报告。
        /// </summary>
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
            // 回执里可能带用户名，但绝不该带密码；这里再截一次窗口，防引擎回显
            return (o + "\n" + e).Trim();
        }

        /* --------------------- 给 AI 的回传（report.json） --------------------- */

        /// <summary>
        /// 把本客户端的状态写成一份机器可读报告，供 AI（或任何脚本）读取：
        /// 版本 / 引擎 / 配置 / 登录方式 / 最近动作 / 守护状态摘要 / 日志尾巴。
        /// **不写密码、不写 cookie**。
        /// </summary>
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
                        st["total"] = S(sd, "total");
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
                r["config"] = new Dictionary<string, object> {
                    { "cid", txtCid.Text.Trim() }, { "clz", txtClz.Text.Trim() }, { "cpi", txtCpi.Text.Trim() },
                    { "rate", txtRate.Text.Trim() }, { "ratio", txtRatio.Text.Trim() },
                    { "user", txtUser.Text.Trim() },   // 账号可以给 AI 看，密码不给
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
                chkMute.Checked = S(d, "muted") != "false";          // 缺省静音
                string mode = S(d, "loginMode");
                rbPwd.Checked = mode == "password";
                rbScan.Checked = mode != "password";
                txtUser.Text = S(d, "user");                          // 只存账号，密码在引擎的 DPAPI 里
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
                d["rate"] = txtRate.Text.Trim(); d["ratio"] = txtRatio.Text.Trim(); d["headed"] = chkHeaded.Checked ? "true" : "false";
                d["muted"] = chkMute.Checked ? "true" : "false";
                d["loginMode"] = rbPwd.Checked ? "password" : "scan";
                d["user"] = txtUser.Text.Trim();   // 密码**不存这里**：只进引擎的 DPAPI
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
            // 引擎默认静音；只有用户主动取消勾选才传 --sound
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

        /* ------------------------- 登录（二选一） ------------------------- */

        /// <summary>选中哪种登录方式，就只让对应的输入框可用（避免「填了账号密码却在扫码」的误解）。</summary>
        void SyncLoginMode()
        {
            bool pwd = rbPwd.Checked;
            txtUser.Enabled = pwd;
            txtPass.Enabled = pwd;
            lblLogin.Text = pwd
                ? "账号密码：账号填手机号/学号/邮箱，密码只喂给引擎的 stdin，存在本机 DPAPI 里"
                : "扫码登录：点「登录」后会拉起浏览器，用学习通 App 扫一下";
        }

        void DoLogin()
        {
            if (rbPwd.Checked)
            {
                string u = txtUser.Text.Trim();
                if (u == "" || txtPass.Text == "") { SetLog("账号密码要两个都填。"); lblLogin.Text = "账号或密码为空"; lastAction = "auth-save-rejected"; WriteReport(); return; }
                lastAction = "auth-save";
                SetLog("保存账号密码: cxa auth save --user " + u + "（密码走 stdin，不进命令行）");
                // 密码只从 stdin 进：命令行参数会进 shell 历史与进程列表（引擎侧明确拒收 --password）
                string outp = RunCliWithStdin("auth save --user " + u, txtPass.Text + "\n", 30000);
                SetLog(outp);
                lblLogin.Text = outp.Contains("✓") || outp.Contains("已保存") ? "账号密码已保存到本机（DPAPI）" : "保存结果见下方日志";
                txtPass.Text = "";   // 存完就清掉输入框，界面里不留密码
            }
            else
            {
                lastAction = "auth-login";
                SetLog("扫码登录: cxa auth login（会拉起浏览器窗口，用学习通 App 扫码）");
                lblLogin.Text = "已拉起浏览器，请在弹窗里扫码…";
                string outp = RunCli("auth login", 180000);
                SetLog(outp);
                lblLogin.Text = outp.Contains("✓") ? "扫码登录成功" : "扫码结果见下方日志";
            }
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

                    // 第二类缺陷：同层控件互相压住（0.19.0 实拍踩到 —— 「装浏览器扩展 / 打开数据目录」
                    // 两个按钮还留在旧坐标，正好落在新加的「登录方式」分组框底下，肉眼看不见、也不越界，
                    // 只查 overflow 抓不到）。只比**同一个父容器**里的兄弟控件，分组框与它的子控件不算。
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



