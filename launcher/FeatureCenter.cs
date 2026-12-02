using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace CxStudyLauncher
{
    /// <summary>
    /// 功能中心：把 cxa 的全部只读能力（今日/进度/作业/考试/资料/签到/体检）和 MCP 注册信息
    /// 都摆到一个窗口里，不用记命令。写操作（发帖/交卷/改配置）不进这里，避免误点。
    /// </summary>
    public class FeatureCenter : Form
    {
        class Item
        {
            public string Title, Desc, Cmd;
            public bool NeedCourse;
            public string FolderKind; // digest / handout：先选目录再拼命令
            public Item(string t, string d, string c) { Title = t; Desc = d; Cmd = c; }
        }

        MainForm host;
        string appDir, nodeExe, cliPath;
        TextBox output;
        Label lblStatus, lblCtx;
        TabControl tabs;
        bool busy;

        Color Ink = Color.FromArgb(15, 23, 42);
        Color Muted = Color.FromArgb(100, 116, 139);
        Color Bg = Color.FromArgb(244, 247, 252);

        public FeatureCenter(MainForm h)
        {
            host = h;
            appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            nodeExe = Path.Combine(appDir, "runtime", "node.exe");
            if (!File.Exists(nodeExe)) nodeExe = "node";
            cliPath = Path.Combine(appDir, "toolkit", "src", "cli.mjs");

            Text = "功能中心 · 超星小助手 " + host.AppVersion;
            AutoScaleMode = AutoScaleMode.None;
            ClientSize = new Size(1080, 680);
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Bg;
            Font = new Font("Microsoft YaHei UI", 9f);
            MinimumSize = new Size(880, 560);

            var head = new Panel();
            head.Dock = DockStyle.Top;
            head.Height = 112;
            head.BackColor = Color.White;
            head.Paint += delegate(object s, PaintEventArgs e)
            {
                e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                using (var hero = LoadAsset("feature-hero.jpg"))
                {
                    if (hero != null)
                    {
                        int hw = 440;
                        var dst = new Rectangle(head.Width - hw, 0, hw, head.Height);
                        e.Graphics.DrawImage(hero, dst);
                        using (var lg = new LinearGradientBrush(
                            new Rectangle(dst.X, 0, 90, dst.Height),
                            Color.White, Color.FromArgb(0, 255, 255, 255),
                            LinearGradientMode.Horizontal))
                            e.Graphics.FillRectangle(lg, dst.X, 0, 90, dst.Height);
                    }
                }
                using (var p = new Pen(Color.FromArgb(226, 232, 240))) e.Graphics.DrawLine(p, 0, head.Height - 1, head.Width, head.Height - 1);
            };
            Controls.Add(head);

            var t = new Label();
            t.Text = "功能中心";
            t.Font = new Font("Microsoft YaHei UI", 18f, FontStyle.Bold);
            t.ForeColor = Ink;
            t.SetBounds(24, 18, 240, 34);
            head.Controls.Add(t);

            var sub = new Label();
            sub.Text = "项目里的只读能力都在这：今日、进度、作业考试、资料复习、签到提醒、体检工具、MCP。";
            sub.ForeColor = Muted;
            sub.SetBounds(26, 54, 600, 20);
            head.Controls.Add(sub);

            lblCtx = new Label();
            lblCtx.ForeColor = Color.FromArgb(37, 99, 235);
            lblCtx.SetBounds(24, 80, 580, 18);
            head.Controls.Add(lblCtx);

            var btnSync = new RoundButton();
            btnSync.Text = "同步当前课程";
            btnSync.SetBounds(880, 20, 140, 32);
            btnSync.Click += delegate { UpdateCtx(); };
            head.Controls.Add(btnSync);

            var bottom = new Panel();
            bottom.Dock = DockStyle.Bottom;
            bottom.Height = 214;
            bottom.BackColor = Color.White;
            bottom.Paint += delegate(object s, PaintEventArgs e)
            {
                using (var p = new Pen(Color.FromArgb(226, 232, 240))) e.Graphics.DrawLine(p, 0, 0, bottom.Width, 0);
            };
            Controls.Add(bottom);

            output = new TextBox();
            output.Multiline = true;
            output.ReadOnly = true;
            output.ScrollBars = ScrollBars.Vertical;
            output.BackColor = Color.FromArgb(250, 252, 255);
            output.ForeColor = Color.FromArgb(30, 41, 59);
            output.Font = new Font("Consolas", 9f);
            output.SetBounds(18, 40, 1044, 160);
            bottom.Controls.Add(output);

            lblStatus = new Label();
            lblStatus.Text = "就绪。所有命令都是只读查询；不会替你发帖、交卷、改配置。";
            lblStatus.ForeColor = Muted;
            lblStatus.SetBounds(18, 12, 560, 18);
            bottom.Controls.Add(lblStatus);

            var btnCopy = new RoundButton();
            btnCopy.Text = "复制输出";
            btnCopy.SetBounds(800, 6, 110, 26);
            btnCopy.Click += delegate { if (output.Text != "") Clipboard.SetText(output.Text); };
            bottom.Controls.Add(btnCopy);

            var btnClear = new RoundButton();
            btnClear.Text = "清空";
            btnClear.SetBounds(920, 6, 80, 26);
            btnClear.Click += delegate { output.Clear(); };
            bottom.Controls.Add(btnClear);

            tabs = new TabControl();
            tabs.Dock = DockStyle.Fill;
            tabs.Font = new Font("Microsoft YaHei UI", 9f);
            tabs.Multiline = false;
            tabs.SizeMode = TabSizeMode.Fixed;
            tabs.ItemSize = new Size(96, 26);
            Controls.Add(tabs);
            tabs.BringToFront();

            BuildTabs();
            UpdateCtx();

            float ui;
            using (var g = Graphics.FromHwnd(IntPtr.Zero)) ui = g.DpiX / 96f;
            if (ui > 1.01f)
            {
                ClientSize = new Size((int)(1080 * ui), (int)(680 * ui));
                ScaleLayoutFC(this, ui);
            }
        }

        static void ScaleLayoutFC(Control parent, float f)
        {
            foreach (Control c in parent.Controls)
            {
                if (c is TabPage) { ScaleLayoutFC(c, f); continue; }
                if (c.Dock == DockStyle.Top || c.Dock == DockStyle.Bottom)
                {
                    c.Height = (int)Math.Round(c.Height * f);
                }
                else if (c.Dock == DockStyle.None)
                {
                    var b = c.Bounds;
                    c.Bounds = new Rectangle((int)Math.Round(b.X * f), (int)Math.Round(b.Y * f),
                                             (int)Math.Round(b.Width * f), (int)Math.Round(b.Height * f));
                }
                if (c is TabControl)
                {
                    var tc = (TabControl)c;
                    tc.ItemSize = new Size((int)Math.Round(tc.ItemSize.Width * f), (int)Math.Round(tc.ItemSize.Height * f));
                }
                if (c.Controls.Count > 0) ScaleLayoutFC(c, f);
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            FitDpi();
            var t = new System.Windows.Forms.Timer();
            t.Interval = 400;
            t.Tick += delegate { t.Stop(); t.Dispose(); FitDpi(); };
            t.Start();
        }

        void FitDpi()
        {
            var wa = Screen.FromControl(this).WorkingArea;
            Location = new Point(wa.Left + Math.Max(0, (wa.Width - Width) / 2),
                                 wa.Top + Math.Max(0, (wa.Height - Height) / 2));
        }

        Image LoadAsset(string name)
        {
            try
            {
                using (var st = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
                    return st == null ? null : new Bitmap(st);
            }
            catch { return null; }
        }

        void BuildTabs()
        {
            AddPage("今日", new Item[] {
                new Item("今日聚合", "今天课表 + 最近考试 + 待办（一次看完）", "today"),
                new Item("今日 + 快到期作业", "按截止时间算还剩几小时（--urgent）", "today --urgent"),
                new Item("全部课进度一屏", "每门课 已完成/总数，剩余多的排前面", "dash --all"),
                new Item("未来 7 天安排", "课 + 作业截止 + 考试 + 空闲", "plan --days 7"),
                new Item("未来 14 天安排", "同上，拉长到两周", "plan --days 14"),
                new Item("生成 Markdown 简报", "粘给豆包/千问/WorkBuddy 用", "brief --days 7"),
                new Item("待办提醒", "未来 7 天要做什么（只读，不装计划任务）", "remind --days 7"),
                new Item("今日课表", "今天上什么课 + 教室", "schedule --today"),
                new Item("明日课表", "明天上什么课 + 空闲", "schedule --tomorrow"),
            });

            AddPage("课程", new Item[] {
                CourseItemNew("课程章节与进度", "章节 + 知识点 + 已完成", "chapters"),
                CourseItemNew("课程统计", "排名 / 任务完成数 / 讨论数 / 学习天数", "stats"),
                CourseItemNew("任务点全景", "每个任务点类型 + 能不能自动过", "jobs"),
                CourseItemNew("成绩汇总", "作业分 + 考试分（不编绩点）", "score"),
                CourseItemNew("分组任务 PBL", "分组任务列表（只读）", "pbl"),
                CourseItemNew("讨论区（只读）", "判空 / 取条目区原文，不发帖", "discuss"),
                CourseItemNew("课程作业列表", "状态 / 分数 / 截止时间", "work"),
                CourseItemNew("课程考试列表", "状态 / 时间 / 分数", "examlist"),
                CourseItemNew("签到 / 活动状态", "只读查询，不代签", "signin"),
            });

            AddPage("作业考试", new Item[] {
                new Item("跨课待处理作业", "默认扫 5 门，优先有作业通知的课", "work --all"),
                new Item("跨课待处理考试", "默认扫 5 门，优先有考试通知的课", "examlist --all"),
                new Item("跨课成绩总览", "作业分 + 考试分，按课汇总", "score --all --limit 5"),
                new Item("作业/考试通知", "通知中心，只看作业与考试入口", "notices --work"),
                new Item("全部考试安排", "含历史考试（--all）", "exams --all"),
                new Item("错题本：今天该看", "Leitner 1/3/7/15/30 天排期", "wrongs due"),
                new Item("错题本统计", "各掌握等级分布", "wrongs stats"),
                new Item("收件箱 / 站内信", "标题 / 时间 / 发件人 / 已读统计", "inbox"),
                new Item("收件箱 JSON", "给 AI 机器可读", "inbox --json"),
                // 给「AI 小白」的那一格：点一下就把「该跟 AI 说什么」复制走（内容含真实本机路径与版本）
                new Item("复制给 AI 的一段话", "粘进豆包/千问/WorkBuddy/Claude 就能用", "ai-card"),
            });

            var pageData = new TabPage("资料复习");
            pageData.BackColor = Color.White;
            tabs.TabPages.Add(pageData);
            AddItems(pageData, new Item[] {
                NameItem("课程资料区", "列资料区根目录", "materials --course {course}"),
                new Item("云盘根目录", "需要浏览器，约 8 秒（服务端签名）", "pan"),
                NameItem("备考档案", "课件/考试/作业/通知聚合成 Markdown", "exam --course {course}"),
                new Item("错题本：全部列表", "看全部错题", "wrongs list"),
                new Item("错题本：复习计划", "按天排的复习队列", "wrongs review"),
            });
            AddFolderItem(pageData, "课件正文 → 复习手册", "选 _text 目录，切页/归章/抽题/题密度", "digest");
            AddFolderItem(pageData, "课件 → 给 AI 的材料包", "选 _text 目录，生成可粘贴的材料包", "handout");

            AddPage("签到提醒", new Item[] {
                new Item("签到时间窗（按课表）", "算出今天哪些时段值得查签到，不开浏览器", "signin --next"),
                new Item("课表本周", "本周课表", "schedule --week 1"),
                new Item("通知通道状态", "企业微信/飞书/钉钉/Server酱/PushPlus 配没配", "notify status"),
                new Item("回传状态（AI 可自查）", "本地事件队列 + webhook 开没开；地址不回显", "push status"),
                new Item("我的笔记（最近 10 条）", "笔记动态页：标题/摘要/时间，只读", "notes --limit 10"),
                new Item("会话保活（查一次）", "只读鉴权接口；失效时提示要重登", "auth keepalive --once"),
                CourseItemNew("签到状态（本课）", "只读；不会替你签", "signin"),
            });

            AddPage("资料扩展", new Item[] {
                CourseItemNew("资料区（列 / 搜）", "课件、讲义、压缩包；按关键词递归搜", "materials --find "),
                CourseItemNew("章节测验取题", "把题目抓出来给 AI 看（不自动作答）", "quiz"),
                CourseItemNew("备考档案", "课件按章归组 + 证据分级 + 倒计时", "exam"),
                                new Item("客户端状态（版本/已选课/播放）", "就是 AI 读到的同一份，含 pid 与刷新时间", "agent"),
new Item("四六级 / 考研 / 考公资讯", "报名、时间、政策（只读）", "info"),
                new Item("学校数据源（图书馆等）", "查馆藏 / 校园服务入口", "library"),
                new Item("自愈预演（不碰文件）", "探测能修的问题，先看计划", "heal"),
                new Item("标注用得对 / 错", "给下一次迭代留反馈", "feedback --help"),
                new Item("环境与登录向导", "第一次用：按步骤装好跑通", "setup"),
                new Item("MCP 接入命令", "给 Claude/Cursor 等客户端的配置", "mcp"),
                new Item("重装 / 修复扩展", "CLI·扩展·技能 一键修（需解压包）", "install"),
            });
            // 这两项要先选目录（_text），所以用 AddFolderItem：点下去先弹目录框
            AddFolderItem(tabs.TabPages[tabs.TabPages.Count - 1], "课件 → 复习手册", "选 _text 目录，抽出题目与要点", "digest");
            AddFolderItem(tabs.TabPages[tabs.TabPages.Count - 1], "课件 → 讲义大纲", "选 _text 目录，生成备课 / 复习大纲", "handout");

            AddPage("体检", new Item[] {
                new Item("能力自检", "登录/课程/章节/统计/签到各跑一次真实请求", "doctor"),
                new Item("能力自检（全量）", "再加 pbl / inbox / today，约多 60 秒", "doctor --full"),
                new Item("判据门", "跑项目自检判据", "check"),
                new Item("交付面审计", "文档数字/清单/过时结论 vs 实现", "audit"),
                new Item("登录态", "cookie 数 + 鉴权接口真实返回", "auth status"),
                new Item("扩展状态", "Chrome/Edge 各 profile 装没装", "ext status"),
                new Item("扩展心跳", "扩展在跑吗 + 当前页路径", "ext alive"),
                new Item("已保存账号", "只显示掩码，不打印密码", "auth credential"),
                new Item("接入我的 AI", "生成 Claude Desktop / Cursor / VS Code / WorkBuddy / 千问 的 MCP 配置（只打印，不写你的配置文件）", "mcp-config"),
                new Item("我的资产库", "学分表 / 绩点公式 / 学校差异（用户 AI 攒的，只读列表）", "assets"),
            });

            BuildPushPage();
            BuildMcpPage();
        }

        Item CourseItemNew(string t, string d, string baseCmd)
        {
            var it = new Item(t, d, baseCmd + " --cid {cid} --clz {clz}");
            it.NeedCourse = true;
            return it;
        }

        Item NameItem(string t, string d, string cmdTemplate)
        {
            var it = new Item(t, d, cmdTemplate);
            it.NeedCourse = true;
            return it;
        }

        void AddPage(string title, Item[] items)
        {
            var page = new TabPage(title);
            page.BackColor = Color.White;
            tabs.TabPages.Add(page);
            AddItems(page, items);
        }

        void AddItems(TabPage page, Item[] items)
        {
            var panel = new Panel();
            panel.Dock = DockStyle.Fill;
            panel.AutoScroll = true;
            panel.BackColor = Color.White;
            page.Controls.Add(panel);

            int x = 16, y = 16, col = 0;
            foreach (var it in items)
            {
                var b = new RoundButton();
                b.Text = it.Title;
                b.Primary = false;
                b.Font = new Font("Microsoft YaHei UI", 9.5f);
                b.SetBounds(x + col * 452, y, 436, 40);
                var tip = new ToolTip();
                tip.SetToolTip(b, it.Desc);
                var captured = it;
                b.Click += delegate { RunItem(captured); };
                panel.Controls.Add(b);

                var d = new Label();
                d.Text = it.Desc;
                d.ForeColor = Muted;
                d.Font = new Font("Microsoft YaHei UI", 8f);
                d.SetBounds(x + col * 452 + 4, y + 42, 428, 18);
                panel.Controls.Add(d);

                col++;
                if (col == 2) { col = 0; y += 68; }
            }
        }

        void AddFolderItem(TabPage page, string title, string desc, string kind)
        {
            var it = new Item(title, desc, "");
            it.FolderKind = kind;
            var panel = (Panel)page.Controls[0];
            int top = panel.Controls.Count == 0 ? 16 : 16;
            foreach (Control c in panel.Controls) if (c.Top + c.Height > top) top = c.Top + c.Height;
            var b = new RoundButton();
            b.Text = title;
            b.SetBounds(16, top + 6, 436, 40);
            var tip = new ToolTip(); tip.SetToolTip(b, desc);
            b.Click += delegate { RunItem(it); };
            panel.Controls.Add(b);
            var d = new Label();
            d.Text = desc; d.ForeColor = Muted; d.Font = new Font("Microsoft YaHei UI", 8f);
            d.SetBounds(20, top + 48, 428, 18);
            panel.Controls.Add(d);
        }

        void BuildPushPage()
        {
            var page = new TabPage("回传");
            page.BackColor = Color.White;
            tabs.TabPages.Add(page);

            var p = new Panel(); p.Dock = DockStyle.Fill; page.Controls.Add(p);

            var l1 = new Label();
            l1.Text = "AI 回传：本地事件队列 + 可选 webhook 推送";
            l1.Font = new Font("Microsoft YaHei UI", 10.5f, FontStyle.Bold);
            l1.ForeColor = Ink;
            l1.SetBounds(18, 14, 700, 24);
            p.Controls.Add(l1);

            var l2 = new Label();
            l2.Text = "分发版默认只写本地 launcher-events.jsonl（任何 AI 客户端都能读）；填了地址才额外 POST 一条 JSON。\n地址由每个用户自己填，不内置、不共享，换机器也不会串。";
            l2.ForeColor = Muted;
            l2.SetBounds(18, 44, 900, 40);
            p.Controls.Add(l2);

            var tl = new Label();
            tl.Text = "Webhook 地址（留空 = 只写本地事件）";
            tl.ForeColor = Muted;
            tl.SetBounds(18, 96, 400, 18);
            p.Controls.Add(tl);

            var tb = new TextBox();
            tb.Text = host.PushUrl;
            tb.Font = new Font("Consolas", 9f);
            tb.SetBounds(18, 118, 620, 26);
            p.Controls.Add(tb);

            var bSave = new RoundButton(); bSave.Text = "保存并开启";
            bSave.SetBounds(652, 116, 130, 30);
            bSave.Click += delegate
            {
                host.SetPushUrl(tb.Text.Trim());
                tb.Text = host.PushUrl;
                SetStatus(host.PushUrl == "" ? "已保存：只写本地事件。" : "已保存：事件会 POST 到该地址。");
            };
            p.Controls.Add(bSave);

            var bOff = new RoundButton(); bOff.Text = "关闭推送";
            bOff.SetBounds(794, 116, 130, 30);
            bOff.Click += delegate { tb.Text = ""; host.SetPushUrl(""); SetStatus("已关闭推送，本地事件照常记录。"); };
            p.Controls.Add(bOff);

            var bTest = new RoundButton(); bTest.Text = "发一条测试事件";
            bTest.SetBounds(18, 158, 180, 34);
            bTest.Click += delegate { host.EmitTestEvent(); SetStatus("已触发测试事件，看主界面日志里的结果。"); };
            p.Controls.Add(bTest);

            var ev = new Label();
            ev.Text = "本地事件文件：" + host.EventsPath;
            ev.ForeColor = Muted;
            ev.SetBounds(18, 206, 900, 18);
            p.Controls.Add(ev);

            var bOpen = new RoundButton(); bOpen.Text = "打开事件文件";
            bOpen.SetBounds(18, 232, 150, 32);
            bOpen.Click += delegate { if (File.Exists(host.EventsPath)) Process.Start("notepad.exe", host.EventsPath); else SetStatus("还没有事件文件（触发一次动作后生成）。"); };
            p.Controls.Add(bOpen);

            var bTail = new RoundButton(); bTail.Text = "看最近 10 条";
            bTail.SetBounds(184, 232, 150, 32);
            bTail.Click += delegate
            {
                try
                {
                    if (!File.Exists(host.EventsPath)) { SetStatus("还没有事件文件。"); return; }
                    var lines = File.ReadAllText(host.EventsPath, Encoding.UTF8).Trim().Split('\n');
                    int take = Math.Min(10, lines.Length);
                    var sb = new StringBuilder("最近 " + take + " 条事件：\n");
                    for (int i = lines.Length - take; i < lines.Length; i++) if (i >= 0) sb.AppendLine(lines[i].Trim());
                    Append(sb.ToString() + Environment.NewLine);
                    SetStatus("已读取事件尾部。");
                }
                catch (Exception ex) { SetStatus("读事件失败: " + ex.Message); }
            };
            p.Controls.Add(bTail);

            var bCopy = new RoundButton(); bCopy.Text = "复制事件路径";
            bCopy.SetBounds(350, 232, 150, 32);
            bCopy.Click += delegate { Clipboard.SetText(host.EventsPath); SetStatus("事件文件路径已复制。"); };
            p.Controls.Add(bCopy);

            var l3 = new Label();
            l3.Text = "给 AI 的固定入口：cxa agent --json 看现状；launcher-events.jsonl 看变化；MCP 工具 cx_launcher。\n不收凭据：URL 可能带 token，只在本机 launcher.json 里，不进报告与事件。";
            l3.ForeColor = Muted;
            l3.SetBounds(18, 282, 920, 44);
            p.Controls.Add(l3);
        }

        void BuildMcpPage()
        {
            var page = new TabPage("MCP");
            page.BackColor = Color.White;
            tabs.TabPages.Add(page);

            var p = new Panel(); p.Dock = DockStyle.Fill; p.AccessibleName = "mcp"; page.Controls.Add(p);

            var l1 = new Label();
            l1.Text = "MCP 服务（stdio）：让 DSH / WorkBuddy / Claude 直接把学习通当工具用。";
            l1.Font = new Font("Microsoft YaHei UI", 10.5f, FontStyle.Bold);
            l1.ForeColor = Ink;
            l1.SetBounds(18, 16, 820, 24);
            p.Controls.Add(l1);

            var l2 = new Label();
            l2.Text = "服务文件: " + Path.Combine(appDir, "toolkit", "mcp", "server.mjs");
            l2.ForeColor = Muted;
            l2.SetBounds(18, 46, 900, 18);
            p.Controls.Add(l2);

            var l3 = new Label();
            l3.Text = "MCP 是 stdio 协议，必须由宿主（DSH/WorkBuddy）拉起；本客户端负责给出正确路径和注册 JSON，并检查工具清单。";
            l3.ForeColor = Muted;
            l3.SetBounds(18, 68, 900, 18);
            p.Controls.Add(l3);

            var b1 = new RoundButton(); b1.Text = "检查 MCP 工具清单";
            b1.SetBounds(18, 100, 220, 38);
            b1.Click += delegate { RunMcpTools(); };
            p.Controls.Add(b1);

            var b2 = new RoundButton(); b2.Text = "复制 MCP 注册 JSON";
            b2.SetBounds(254, 100, 220, 38);
            b2.Click += delegate { Clipboard.SetText(McpConfigJson()); SetStatus("MCP 注册 JSON 已复制。"); };
            p.Controls.Add(b2);

            var b3 = new RoundButton(); b3.Text = "复制 server 路径";
            b3.SetBounds(490, 100, 200, 38);
            b3.Click += delegate { Clipboard.SetText(Path.Combine(appDir, "toolkit", "mcp", "server.mjs")); SetStatus("server.mjs 路径已复制。"); };
            p.Controls.Add(b3);

            var b4 = new RoundButton(); b4.Text = "打开 MCP 目录";
            b4.SetBounds(706, 100, 180, 38);
            b4.Click += delegate { Process.Start("explorer.exe", Path.Combine(appDir, "toolkit", "mcp")); };
            p.Controls.Add(b4);

            var box = new TextBox();
            box.Multiline = true; box.ReadOnly = true; box.ScrollBars = ScrollBars.Vertical;
            box.Font = new Font("Consolas", 9f);
            box.BackColor = Color.FromArgb(250, 252, 255);
            box.SetBounds(18, 156, 928, 220);
            box.Text = McpConfigJson();
            p.Controls.Add(box);
        }

        string McpConfigJson()
        {
            var d = new Dictionary<string, object>();
            var srv = new Dictionary<string, object>();
            srv["command"] = nodeExe;
            srv["args"] = new object[] { Path.Combine(appDir, "toolkit", "mcp", "server.mjs") };
            var all = new Dictionary<string, object>();
            all["cxstudy"] = srv;
            d["mcpServers"] = all;
            return new JavaScriptSerializer().Serialize(d);
        }

        void UpdateCtx()
        {
            string c = host.Cid == "" ? "未选课程" : (host.CourseName + "（cid " + host.Cid + " / clz " + host.Clz + "）");
            lblCtx.Text = "当前课程：" + c + "    账号 cpi：" + (host.Cpi == "" ? "-" : host.Cpi);
        }

        void RunItem(Item it)
        {
            if (busy) { SetStatus("上一条还在跑，等它结束。"); return; }

            string cmd = it.Cmd;
            if (it.FolderKind != null)
            {
                var dlg = new FolderBrowserDialog();
                dlg.Description = "选择课件正文目录（_text）";
                if (dlg.ShowDialog(this) != DialogResult.OK) return;
                cmd = it.FolderKind + " --dir \"" + dlg.SelectedPath + "\"";
                if (host.CourseName != "" && host.CourseName.IndexOf("点这里选课") < 0) cmd += " --course \"" + host.CourseName + "\"";
            }
            else
            {
                if (it.NeedCourse && host.Cid == "")
                {
                    MessageBox.Show(this, "先在主界面「课程 / 播放」里选一门课（或勾手填 ID 填三个 ID）。", "还没选课", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                cmd = cmd.Replace("{cid}", host.Cid).Replace("{clz}", host.Clz).Replace("{course}", host.CourseName);
            }

            // 特殊命令：不能盲跑，要么先问参数，要么只给指引（避免把写操作一键点下去 / 把 stdio server 挂死）
            if (it.Cmd == "mcp")
            {
                Clipboard.SetText(McpConfigJson());
                Append("MCP 注册 JSON 已复制到剪贴板，粘到宿主的 MCP 配置里即可（服务由宿主拉起，不在客户端常驻）。" + Environment.NewLine);
                SetStatus("已复制 MCP 注册 JSON。");
                return;
            }
            if (it.Cmd == "setup" || it.Cmd == "install")
            {
                MessageBox.Show(this, "这是会改本机文件的安装/修复动作，不在功能中心一键执行。\n需要时在终端手动跑：cxa " + it.Cmd, "写操作", MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            if (cmd.Trim() == "materials --find")
            {
                string kw = InputDlg.Ask(this, "递归搜课件", "输入关键词（会匹配完整路径，例如：课件 / 第三章 / PDF）", "");
                if (kw == null || kw.Trim() == "") return;
                cmd = "materials --find \"" + kw.Trim() + "\" --course \"" + host.CourseName + "\"";
            }
            if (cmd.StartsWith("quiz --cid"))
            {
                string kid = InputDlg.Ask(this, "章节测验取题", "输入知识点 ID（kid，从「课程章节与进度」输出里找 kid）", "");
                if (kid == null || kid.Trim() == "") return;
                if (!Regex.IsMatch(kid.Trim(), "^[0-9]+$")) { SetStatus("kid 必须是数字。"); return; }
                cmd += " --kid " + kid.Trim() + " --dump";
            }

            if (cmd.IndexOf("{") >= 0) { SetStatus("这条命令缺参数，先在主界面补齐。"); return; }
            RunCmd(it.Title, "cxa " + cmd, cmd);
        }

        void RunCmd(string label, string shown, string args)
        {
            busy = true;
            SetStatus("正在运行：" + label + " …");
            Append("> " + shown + Environment.NewLine);
            ThreadPool.QueueUserWorkItem(delegate
            {
                string outp = RunCli(args, 240000);
                try
                {
                    BeginInvoke(new Action(delegate
                    {
                        Append(outp + Environment.NewLine);
                        SetStatus("完成：" + label + "  " + DateTime.Now.ToString("HH:mm:ss"));
                        busy = false;
                    }));
                }
                catch { busy = false; }
            });
        }

        string RunCli(string args, int timeoutMs)
        {
            try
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
                var p = new Process(); p.StartInfo = psi; p.Start();
                string o = p.StandardOutput.ReadToEnd();
                string e = p.StandardError.ReadToEnd();
                if (!p.WaitForExit(timeoutMs)) { try { p.Kill(); } catch { } return "TIMEOUT（超过 " + (timeoutMs / 1000) + " 秒）"; }
                return (o + "\n" + e).Trim();
            }
            catch (Exception ex) { return "ERROR: " + ex.Message; }
        }

        void Append(string s)
        {
            if (s == null) return;
            if (output.Text.Length > 120000) output.Text = output.Text.Substring(output.Text.Length - 80000);
            output.AppendText(s);
        }

        void SetStatus(string s)
        {
            lblStatus.Text = s;
        }

        /* ---------------------------- MCP 工具清单 ---------------------------- */

        void RunMcpTools()
        {
            if (busy) { SetStatus("上一条还在跑，等它结束。"); return; }
            string server = Path.Combine(appDir, "toolkit", "mcp", "server.mjs");
            if (!File.Exists(server))
            {
                Append("找不到 MCP 服务文件：" + server + Environment.NewLine + "（这个安装包没带 mcp 目录，重新装 0.22.9 之后的版本）");
                return;
            }
            busy = true;
            SetStatus("正在向 MCP 服务请求 tools/list …");
            ThreadPool.QueueUserWorkItem(delegate
            {
                string list = McpTools(server);
                try { BeginInvoke(new Action(delegate { Append(list + Environment.NewLine); SetStatus("MCP 工具清单已返回。"); busy = false; })); }
                catch { busy = false; }
            });
        }

        string McpTools(string server)
        {
            Process p = null;
            try
            {
                var psi = new ProcessStartInfo();
                psi.FileName = nodeExe;
                psi.Arguments = "\"" + server + "\"";
                psi.WorkingDirectory = Path.GetDirectoryName(server);
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardInput = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = Encoding.UTF8;

                var got = new ManualResetEvent(false);
                var holder = new string[1];
                p = new Process();
                p.StartInfo = psi;
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data == null) return;
                    if (e.Data.IndexOf("\"id\":2") >= 0) { lock (holder) holder[0] = e.Data; got.Set(); }
                };
                p.ErrorDataReceived += delegate { };
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();

                p.StandardInput.WriteLine("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"2024-11-05\",\"capabilities\":{},\"clientInfo\":{\"name\":\"cxstudy-launcher\",\"version\":\"1\"}}}");
                p.StandardInput.WriteLine("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}");
                p.StandardInput.WriteLine("{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\"}");
                p.StandardInput.Flush();

                got.WaitOne(15000);
                string line = holder[0];
                if (line == null) return "MCP 没返回工具清单（15 秒内无响应）。server=" + server;

                var doc = new JavaScriptSerializer().DeserializeObject(line) as Dictionary<string, object>;
                object res; if (doc == null || !doc.TryGetValue("result", out res)) return "MCP 返回格式异常：" + line.Substring(0, Math.Min(200, line.Length));
                var rd = res as Dictionary<string, object>;
                object tools; if (rd == null || !rd.TryGetValue("tools", out tools)) return "MCP 返回里没有 tools 字段";

                var sb = new StringBuilder();
                var names = new List<string>();
                foreach (object o in (System.Collections.IEnumerable)tools)
                {
                    var td = o as Dictionary<string, object>;
                    if (td == null) continue;
                    object nm; string name = td.TryGetValue("name", out nm) ? Convert.ToString(nm) : "";
                    object ds; string desc = td.TryGetValue("description", out ds) ? Convert.ToString(ds) : "";
                    if (name == "") continue;
                    names.Add(name);
                    sb.AppendLine(names.Count + ". " + name + "  —  " + (desc.Length > 90 ? desc.Substring(0, 90) + "…" : desc));
                }
                if (names.Count == 0) return "MCP 返回了空工具清单";
                return "MCP 工具 " + names.Count + " 个：" + Environment.NewLine + sb.ToString();
            }
            catch (Exception ex) { return "MCP 调用失败: " + ex.Message; }
            finally { if (p != null) { try { p.Kill(); } catch { } } }
        }
    }

    /// <summary>一个小的输入框，用来补 --find 关键词 / kid 这类单个参数。</summary>
    public class InputDlg : Form
    {
        TextBox box;
        string value;

        InputDlg(string title, string label, string def)
        {
            Text = title;
            ClientSize = new Size(420, 150);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterParent;
            BackColor = Color.White;
            Font = new Font("Microsoft YaHei UI", 9f);

            var l = new Label();
            l.Text = label;
            l.ForeColor = Color.FromArgb(71, 85, 105);
            l.SetBounds(18, 14, 384, 40);
            Controls.Add(l);

            box = new TextBox();
            box.Text = def;
            box.SetBounds(18, 58, 384, 26);
            Controls.Add(box);

            var ok = new Button();
            ok.Text = "确定";
            ok.SetBounds(232, 100, 80, 28);
            ok.Click += delegate { value = box.Text; DialogResult = DialogResult.OK; Close(); };
            Controls.Add(ok);

            var cancel = new Button();
            cancel.Text = "取消";
            cancel.SetBounds(322, 100, 80, 28);
            cancel.Click += delegate { DialogResult = DialogResult.Cancel; Close(); };
            Controls.Add(cancel);

            AcceptButton = ok;
            CancelButton = cancel;
        }

        public static string Ask(IWin32Window owner, string title, string label, string def)
        {
            using (var d = new InputDlg(title, label, def))
                return d.ShowDialog(owner) == DialogResult.OK ? d.value : null;
        }
    }
}

