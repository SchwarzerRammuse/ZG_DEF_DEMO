# workbuddy/ · 本项目引入的技能清单

> 记录时间：2026-12-23 10:19 (+0800)
> 说明：本项目 Reviewer / 指导工作固定使用以下技能；技能副本随工程入库到 `workbuddy/skills/`，其他 session 接替时直接读本文件即可。

## 1. 已引入技能

| 技能 | 来源 | 工程内位置 | 用途（本项目内） |
| --- | --- | --- | --- |
| **ssh-passwordless**（SSH 免密登录配置） | `~/.workbuddy/skills/ssh-passwordless`（skill id `skill_2117601644285767680`） | `workbuddy/skills/ssh-passwordless/`（含 `SKILL.md`、`scripts/`、`references/`） | 维护 / 核对 GitHub 推送用的 SSH 免密配置：检查 `~/.ssh/config`、`known_hosts`、密钥权限；用 `scripts/ssh_passwordless.py doctor / verify / list` 做体检；出现认证失败时按 `references/troubleshooting.md` 排查。**铁律：密码不进对话/命令行/文件；不复用或覆盖 `id_rsa`；不关闭主机指纹校验；不用 `StrictHostKeyChecking=no`。** |
| **github-manage**（GitHub 管理） | `~/.workbuddy/skills/github-manage`（skill id `skill_2128035685178224640`） | `workbuddy/skills/github-manage/`（`SKILL.md`） | 每次修改后的 `git pull --rebase → git add → git commit → git push origin main` 流程；提交信息规范（`docs(review): ...`、`chore(workbuddy): ...`）；分支 / 冲突 / 推送失败排错；仓库结构与 `.gitignore` 维护。禁止 `push --force`、禁止改写 main 历史。 |
| **library**（WorkBuddy 资料库，内置） | WorkBuddy 内置技能 | 未复制（内置，随客户端提供） | 在线资料库主文件同步：`library_search` 定位 `守护盐都_工作进度主文件_2026-12-23`；`doc/scripts/document.py create --node-id <id> --content-file <本地 md>` 整篇覆盖上传；首次用 `--title` 新建到个人空间 `yLX7B8BQY18UfTrvwLD6AX`。禁止把正文塞进命令行参数（防止转义膨胀）。 |

## 2. 本 session 使用记录

- 2026-12-23 10:11：加载 `ssh-passwordless`、`github-manage`、`library` 三个技能。
- 2026-12-23 10:13：`ssh -T git@github.com` 自检通过（`Hi SchwarzerRammuse!`），`git ls-remote origin` 可读远端 `main`。
- 2026-12-23 10:19：技能副本复制到 `workbuddy/skills/` 并随工程入库。
- 后续每次修改后：按 `github-manage` 流程提交推送；按 `library` 流程同步在线主文件。

## 3. 调用方式（新 session）

1. 读 `workbuddy/skills/ssh-passwordless/SKILL.md` 与 `workbuddy/skills/github-manage/SKILL.md`。
2. 推送前自检：`ssh -T git@github.com`；异常时 `python workbuddy/skills/ssh-passwordless/scripts/ssh_passwordless.py doctor` / `verify`。
3. 提交前：`git -C <repo> pull --rebase && git status`。
4. 同步在线主文件：用 `library` 技能的 `library_search` 查标题，再 `document.py` 覆盖上传。

## 4. 备注

- 本清单只记录"项目实际需要"的技能：GitHub SSH 提交 + 资料库同步。其余内置技能（如 office 类）本项目不需要，不引入。
- `ssh-passwordless` 的脚本面向 Linux 服务器免密配置；本项目只使用其体检 / 验证 / 排错能力，**不要**用它去改动已工作的 GitHub SSH 配置（`ssh -T` 已通过即保持现状）。
