# workbuddy/ · 《守护盐都》项目 Review 与改进指导工作区

> 建立时间：2026-12-23 10:19 (+0800)
> 角色：项目 Reviewer / 改进意见提出者（为承担开发工作的 豆包 work 提供审阅意见与下一步工作指导）
> 仓库：<https://github.com/SchwarzerRammuse/ZG_DEF_DEMO>（提交走本地 SSH key：`git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`）

## 1. 项目核心目标（评审一切工作的最高准绳）

1. **第一目标：还原自贡市，尤其是核心城区的地形地貌与城市风景。**
   - 地形：山城台地、釜溪河 / 旭水河河谷与岸线、坡坎石梯、贡井—自流井的真实高差。
   - 城市风景：真实路网之上的连续街面、街区密度、城市地表铺装、盐运 / 灯会 / 恐龙等自贡符号、可步行可辨认的街景。
2. **第二目标：在可信的城市底子之上做沙盒向游戏内容**（破坏、驾驶、收集、守城、自贡特色活动等）。
3. **灵感来源**：《守护软件园》（Wreck Chengdu，<https://shrjy.pangruitao.com/> ，开源 <https://github.com/Raytto/shrjy> ，MIT）。只借鉴思路与体验标准，不拷贝代码与素材。
4. **评审原则**：先看"整体城市底子"，再看"单点地标样板间"；先看可量化指标（覆盖率、压平率、帧率、启动时间），再看截图观感；每个意见必须给出证据、优先级、验收标准。

## 2. 工作流（每个 session 必须遵守）

1. **审阅**：读项目源码、`tools/`、`data/game-data.json`、`守护盐都-README.md`、`下一步开发计划.md`、预览图，必要时跑 `npm run smoke` / 无头探针，量化取证。
2. **先列给用户审阅**：任何"评审意见 / 改进指导"写入文件之前，必须先在对话里把要写的内容列出来给用户审阅，得到明确同意后再写入。
3. **写入**：意见落到 `workbuddy/reviews/评审意见_YYYY-MM-DD.md`（或按轮次编号 `R01_...md`）；同一轮需要给开发者的"可执行清单"单独放 `workbuddy/reviews/指导_豆包work_YYYY-MM-DD.md`，与评审正文分开。
4. **记录**：本地写 `.workbuddy/memory/YYYY-MM-DD.md`（只追加）与 `workbuddy/进度主文件.md`（带时间戳）。
5. **提交 GitHub**：每次修改后 `git add → git commit → git push origin main`，使用本地 SSH key（见第 5 节）。提交信息用 `docs(review): ...` / `chore(workbuddy): ...`。
6. **同步在线资料库**：把 `workbuddy/进度主文件.md` 与 WorkBuddy 在线资料库里的主文件互相同步——先比较两边谁更新（在线文档的 `update_time` / version 与本地文件时间戳），以较新者为基底追加本轮记录，再覆盖上传并回写本地镜像。**在线文档只允许用 `document.py create --node-id ... --content-file <本地 md>` 整篇覆盖，禁止把正文塞进命令行参数或 JSON 字符串**（历史上出现过反斜杠转义膨胀把正文冲坏的事故）。

## 3. 目录结构

```
workbuddy/
  README.md                 本文件：角色、目标、流程、交接说明
  SKILLS.md                 本项目引入的技能清单与使用约定
  环境问题排查_鼠标接管_2026-12-23.md  鼠标被限制在矩形区域的排查（根因：游戏 autostart 的 requestPointerLock 在无头 Chrome 触发 ClipCursor；含历史误判留档）
  skills/                   技能副本（随工程入库，便于其他 session 接替）
    ssh-passwordless/       SSH 免密登录配置（含 scripts/ references/）
    github-manage/          GitHub 管理（提交、推送、排错规范）
  进度主文件.md              本地进度主文件（与在线资料库主文件同步的镜像）
  reviews/
    评审意见_YYYY-MM-DD.md   每轮评审正文（先经用户审阅批准后写入）
    指导_豆包work_YYYY-MM-DD.md  给开发者的可执行任务清单（可选拆分）
```

> 说明：`reviews/` 下已有五轮评审（均经用户审阅批准后写入）：
> - 第 1 轮（V3.6）：`reviews/评审意见_2026-12-23.md`、`reviews/指导_豆包work_2026-12-23.md`
> - 第 2 轮（V3.7，`b117107`）：`reviews/评审意见_2026-12-23_R2.md`、`reviews/指导_豆包work_2026-12-23_R2.md`（验收核对 + 四不压/水面埋没等 P0 缺陷 + V3.8 修订建议）
> - 第 3 轮（V3.8 前置修复，`60172d5`）：`reviews/评审意见_2026-12-23_R3.md`、`reviews/指导_豆包work_2026-12-23_R3.md`（水掩膜过度/地标台地破坏/压平率口径失真 + **性能专项 P0：Mesh 20,382、draw calls 13,117、老街 11,666 个 Mesh、HUD 20 fps 封顶** + 地形三修与性能修复包验收门槛）
> - 第 4 轮（V3.8.1，`ba7b62a`）：`reviews/评审意见_2026-12-23_R4.md`、`reviews/指导_豆包work_2026-12-23_R4.md`（性能修复确认有效；地形三修 P0 返工：BASE_DROP=7 全图抬升、0 m 干地 99.6% 在贡井/艾叶、0.8 m 平台带 10,791 节点、7 处地标 0 m 圆盘、桥中跨被埋 35.4%；P1：tailMat 共享改坏车头灯、运行时画质不重建、无头 Pointer Lock 触发 ClipCursor、perf 门槛/CI）
> - 第 5 轮（V3.8.2，`6cfb642` / `7739d28` / `86b6cb9`）：`reviews/评审意见_2026-12-24_R5.md`、`reviews/指导_豆包work_2026-12-24_R5.md`（C 包与 S1 远景闪烁、S2 共形确认保留；**S2 运行时台地削山为唯一 P0**：444 节点被改、最大 −62.8 m、7 处地标 0 m 圆盘更大、数据侧/运行时两套地形口径；P1：水面两层重叠 25.8% 与 ribbon 47.6% 被埋、闪烁探针口径需 v3、门禁/文档）
> - 差异报告复核（豆包 work `47a38f0`《差异报告_守护盐都_vs_守护软件园_2026-12-24.md》）：`reviews/差异报告复核_2026-12-24.md`（报告方向成立；**5 处事实修正**：剔除实为 25 处显式 false+1 true 且对方同样关剔除改自建可见性、r128 有 `WebGLMultisampleRenderTarget`、对方 0 处 `compileAsync` 实为轮询 KHR 扩展、r128 已有 `updateRange` 与 `shadow.autoUpdate/needsUpdate`、统计口径小差；**路线由串行五阶段改为三轨并行 + 引擎升级延后**，补「地形单一数据源」为独立地基项，建筑数据提前并行；阶段 1 验收补 4 条）
> - 重构整改计划 V4.0 复核（豆包 work `db5983e`《重构整改计划_V4.0_2026-12-24.md》，状态"待评审"）：`reviews/重构整改计划V4.0复核_2026-12-24.md`（方向认可可开工；街区数据复算：建筑/地形/道路条数一致，**铁路 3.31 km 实为 0.34 km（高估 9.7 倍）**、道路 21.16→15.20 km、公园/绿地/林地/湖塘为全幅口径（圈内实际 16.98/0.99/1.61/10.97 ha）、坡度算法口径差；**新增街区用地账**：已占用 53.1%、剩余空地 39.80 ha、覆盖率上限 52.2%；11 处技术断言核验 9 成立 / 1 小差（机位 7 个非 6）/ 1 冲突（A2 禁 `localStorage` 会打断画质记忆）；**7 条补充，3 条 P0**：A3 漏桥面绝对高程（`game.js:1432`，191 条桥受影响）、门禁未接 npm/CI、基线须用 V3.8.2 而非入库的 V3.8.1；P1："红圈"与 `ZILIUJING_ZONE` 重名、C 验收复用 `check-ground` 阈值、`localStorage` 豁免、机位 7 个；6 个拍板问题逐条给利弊与建议）
> - 复核意见调整（V4.1 阶段，豆包已出 V4.1 并**已在实施 A3**）：`reviews/复核意见调整_V4.1_2026-12-24.md`（只增补不推翻 V4.0 复核；**"半刹"口径**：该停的是"在错误地形上精修"而非"增加城市密度"，三轨并行、只停阶段 C 模范街区精修；**数据源顺序**：扩源必须排在 A3 之后（落地高程运行时从 `TERR.h` 采），A7 拆"评估可并行 / 接入等 A3"两段，三个瓶颈（ODbL 衍生数据库条款影响单文件产物发布方式、成都阈值需自贡重标定且分两种缺法、逐栋可追溯 `hsrc`）；**A3 实施期 3 条，2 条 P0**：`baseline/v382` 已被 A3 改动污染（33.2/33.5/38.0/37.2 fps vs R5 的 46.1/49.3/32.5/32.8，同样 1929 Mesh 差 13 点，须干净工作区重采）、7 处 `pad:false` 地标 `base=0` 撞 `??` 语义陷阱（`game.js:2308`，0 m 圆盘从"运行时削"变成"数据侧写"）、`padStats` changed 121/maxCut 3.3 与实测 `hb` 119 节点/最大差 14.5 m 差 3 倍需解释（好消息：`cutOver10m: 0`，削山在数据侧口径下基本消失）；V4.1 的 7 条补充 + 6 个拍板全部落地确认；4 条残留：A7"沿路铺满"与定案冲突、A7"可并行"需限定、`tmp-pad-probe.mjs` 建议改名入库、`check-stats` 标头写死 V3.8.1）

## 4. 新 session 接替指引（Handover）

1. 先读本文件 → `SKILLS.md` → `进度主文件.md` 最新一条 → `reviews/` 里最近一份评审意见。
2. 核对仓库最新提交与 `下一步开发计划.md` 顶部「最新现状总览」，确认当前版本号与开发进度（豆包 work 可能已推进若干版本）。
3. 需要 SSH 推送时：`ssh -T git@github.com` 自检（应返回 `Hi SchwarzerRammuse!`），远端必须是 `git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`，**不要改用 HTTPS**。
4. 在线资料库：主文件标题 `守护盐都_工作进度主文件_2026-12-23`，在个人空间 `yLX7B8BQY18UfTrvwLD6AX` 下，链接 <https://www.workbuddy.cn/space/d/R19F732FxRdJVdojhEwuWg>（nodeBlockId `R19F732FxRdJVdojhEwuWg`）；用 `library_search` 找到 nodeId 后按第 2 节第 6 条同步。
5. 遵循「先列给用户审阅、再写入」的硬规则；不要直接改 `src/game.js` 等开发代码（Reviewer 只提意见；用户明确要求修改时除外）。

## 5. Git / SSH 约定

- 远端：`origin git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`，主分支 `main`。
- 本机 `~/.ssh/config` 已配好：`Host github.com` → `HostName ssh.github.com`、`Port 443`、`User git`、`IdentityFile ~/.ssh/id_rsa`、`IdentitiesOnly yes`、经本地代理 `127.0.0.1:7897`。
- 已验证：`ssh -T git@github.com` 返回 `Hi SchwarzerRammuse! You've successfully authenticated`。
- 提交前先 `git status` / `git pull --rebase`（如远端有新提交）；不 `--force` 推送 main；不改写已有历史。
- 详细规范见 `skills/github-manage/SKILL.md`；SSH 排错见 `skills/ssh-passwordless/SKILL.md`。

## 6. 评审产出约定

- 每条问题：`编号 · 现象（证据/数据/截图）→ 影响（对照核心目标）→ 建议（可执行）→ 优先级（P0/P1/P2）→ 验收标准`。
- 每轮评审结尾给出「下一阶段版本计划修订表」与「给豆包 work 的 1–3 天任务清单」。
- 结论必须可被复核：给出复现命令、数据统计口径或截图文件名。
