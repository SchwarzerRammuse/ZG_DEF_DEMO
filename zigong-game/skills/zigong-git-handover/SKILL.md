---
name: zigong-git-handover
description: 《守护盐都》开发本的 Git/SSH 推送、换电脑接手与协作纪律（含 WorkBuddy Reviewer 协作、每次任务后必须更新的 md 文档清单、提交信息规范、这台机器 git 的已知怪癖与修法）。接新 session、拉代码、提交推送、写文档时读。
---

# 守护盐都 · 交接与 Git 纪律

## 仓库

- 远端：`git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git`，分支 `main`，**只用 SSH，不要改 HTTPS**。
- 工程：`<repo>/zigong-game/`；文档：`<repo>/守护盐都-README.md`（按版本倒序的详细改动史）、`<repo>/下一步开发计划.md`（顶部「最新现状总览」+「下一阶段计划」，末尾「进度更新 N」）、`<repo>/README.md`（GitHub 首页展示用）、`<repo>/workbuddy/`（Reviewer 工作区，只读不改，除非用户要求）。
- 提交信息风格：`V3.x 一句话标题`（开发提交）；文档/技能类可用 `docs(skills): ...`。
- 推送命令：`git add -A; git -c commit.gpgsign=false commit -m "..."; git push origin main`。

## 本机（Windows，用户 laiju）已知配置与怪癖

- `~/.ssh/config` 里 `github.com` 的 `ProxyCommand`（`connect.exe -S 127.0.0.1:7897`）常用时失效 → 仓库局部配置了 `git config core.sshCommand "ssh -o ProxyCommand=none"`，直连 SSH 可用。自检：`ssh -o ProxyCommand=none -T git@github.com` 应返回 `Hi SchwarzerRammuse!`。
- 新 clone 若未带该配置，进目录后执行：`git config core.sshCommand "ssh -o ProxyCommand=none"`。
- 桌面目录下 git 偶发 rename/unlink 失败（"Access is denied / Invalid argument"），命令失败**先重试一次**；仍失败时：删锁 `cmd /c del /f /q .git\*.lock`、删除文件用 `cmd /c del /f /q`、删目录用 `cmd /c rmdir /s /q`。`.git` 彻底损坏时：`cmd /c rmdir /s /q .git` → `git init -q -b main` → `git remote add origin git@github.com:SchwarzerRammuse/ZG_DEF_DEMO.git` → 设 `core.sshCommand` → `git fetch origin main` → `git reset --hard FETCH_HEAD` → `git branch -u origin/main main`（工作区未提交改动会丢，先确认干净）。
- 环境：PowerShell 7、node v22、Chrome 在 `C:\Program Files\Google\Chrome\Application\chrome.exe`；进 `zigong-game` 后先 `npm install`。
- 换电脑后 `data/` 只有东块 OSM 原始文件（无 `tile_w_*.json` 等），**不要直接跑 `tools/build-data.mjs`**，详见技能 `zigong-data-pipeline`。

## 每次任务收尾必做（用户硬性要求）

1. 回写文档：`守护盐都-README.md` 新版本章节（若有功能改动）、`下一步开发计划.md` 追加「进度更新 N（V…）」并更新顶部现状总览数字、`zigong-game/src/index.html` 页脚版本号；涉及 GitHub 首页信息时更新根 `README.md`。
2. `node --check src/game.js` → `npm run build:all` → `npm run smoke`（2/2）。
3. 清理临时脚本 / 临时截图（`_*.png`、`tools/_*.mjs`），预览图按 `preview_v<版本>_<名>.png` 命名入库。
4. `git add -A` → commit → push；回复里给出提交 hash、改动表、实测数字与遗留问题。

## 与 WorkBuddy Reviewer 的协作

- `workbuddy/` 由 Review 助手（WorkBuddy）维护：`reviews/评审意见_YYYY-MM-DD.md`、`reviews/指导_豆包work_YYYY-MM-DD.md`、`进度主文件.md`、`skills/`。
- 制定下一步计划前先读 `workbuddy/reviews/` 最新一份评审与指导，把其中可执行的条目合并进 `下一步开发计划.md`；开发完成后在下一次回复里说明哪些已落实、哪些暂缓及理由。
- 不要修改 `workbuddy/` 下的文件（除非用户明确要求）；`workbuddy/skills/` 是 Reviewer 的技能（github-manage、ssh-passwordless），开发侧不必调用。
- 开发侧技能在 `zigong-game/skills/`：本目录（自有）+ `external/`（引入的开源技能，来源与版本见 `zigong-game/skills/SKILLS.md`）。