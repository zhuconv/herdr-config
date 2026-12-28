# herdr-config

[English](README.md) | 中文

**我的 [Herdr](https://herdr.dev) 桌面工作台配置——在多台 Mac、Linux 服务器与 Slurm 集群上同时并行跑 Claude Code (`cc`)、Codex 和 Antigravity (`agy`)。**

一个 Project 可跨机器、跨目录；顶部栏一次只聚焦当前 Project 的标签页（按目录分组），配合统一的跨 Agent 钩子、快捷键与远程协同 Skill 把所有会话串成一个整体。新机器上一条命令装齐，改完配置一条命令存回仓库。

![装好这套配置的 Herdr：左边是 Projects 面板，顶部是当前 project 按目录分组的 tab，左下是 Agents 列表](docs/herdr-demo.png)

> **在浏览器里直接试交互模型：** [zhuconv.github.io/herdr-config](https://zhuconv.github.io/herdr-config/) —— 支持拖动合并分屏、点击 Project 的 **+**、右键标签页和窗格体验完整交互。

---

## 五端 Agent 支持一览

| 能力 | Claude Code (`cc`) | Codex | Antigravity (`agy`) | Pi | oh-my-pi (`omp`) |
|---|:---:|:---:|:---:|:---:|:---:|
| 标签页、窗格标题栏与 Agents 列表实时显示对话名 | ✅（Haiku 自动起名） | ✅（自动剥离目录后缀） | ✅（`agy-title` 钩子） | ✅（Haiku 自动起名，剥掉 `π` 和目录） | ✅（Haiku 自动起名，替换它自带的标题；剥掉 `π`、状态和图标） |
| 双击改 Tab 名 → 自动同步修改底层对话名 | ✅ | 仅改 Tab 标签 | ✅ | ✅（`/name`） | ✅（`/rename`） |
| `⌃Tab` 切换卡片预览最近一轮 Prompt 与回复 | ✅ | ✅（含待审批命令提示） | ✅ | ✅（`agent-note` 扩展） | ✅（`agent-note` 扩展） |
| 完成 / 等待输入响铃弹窗 + 全局 `⌘G` 跳转 | ✅（含 `claude attach`） | ✅ | ✅ | ✅（自身上报状态） | ✅（自身上报状态） |
| `⌘⇧T` 恢复已关标签页并接回退出的对话 | ✅（`--resume`） | 恢复 Tab | ✅（`--conversation`） | ✅（`--session`） | ✅（`--resume`） |
| 窗格头一键 Fork 对话 | ✅ | ✅ | ✅ | ✅（`--fork`） | ✅（`--fork`） |
| `./install.sh --remote` 远程服务器一键部署 | ✅ | ✅（`--no-daemon` + 自动信任） | ✅ | ✅（装了 Pi 的机器） | ✅（装了 omp 的机器） |
| 统一 Artifact 作品空间（自建的 [Yours / `artifact-site`](https://github.com/lexmount/artifact-site)） | ✅（全 `/auth` 轮换号互通） | ✅ | ✅ | ✅ | ✅ |
| 状态栏：模型 · 上下文用量 · 目录与 git · effort · 套餐用量 | ✅（`statusline.sh`，周额度） | ✅（内置项目 + Catppuccin Mocha 主题） | ✅（`statusline.sh`，周额度） | 自带 footer | 自带状态栏 |

---

## 功能概览（What It Does）

### 1. 跨机项目、标签栏与分屏布局

| 功能 | 作用与体验 |
|---|---|
| **跨机器 Projects 面板** | 每个 Project 由若干「机器 · 目录」组成（子目录自动继承父目录，未归类目录进 *Unsorted*）。点击折叠项目、点目录胶囊展开对话，直接拖拽胶囊即可跨 Project 移动。上下拖动 Project 可调整顺序：被拖的那一行浮起，其余各行让出位置。 |
| **单项目聚焦顶部栏** | 顶部栏只展示当前 Project 在所有 Space 与机器上的标签页，按目录聚合（同目录多标签带色点与底线标记），左侧序号直接对应 `⌘1–⌘9`。 |
| **拖拽合成分屏与拆分** | 把一个 Tab 拖到另一个上即左右分屏（按住 `⌥` 为上下分屏），拖到边缘可排序；从分屏 Tab 拖出名字、右键或点窗格右上角按钮即可拆回独立 Tab。 |
| **在任意机器新建目录** | 点击 Project 行右侧 **+**（或右键 → *New directory…*），选机器并输入路径（支持远程目录实时 Tab 补全），自动建好远程目录、归入当前 Project 并启动 Agent。 |
| **ActivityWatch 自动计时** | 将系统窗口标题设为 `Herdr — <project> · <对话> · <程序>`，每个 Project 只需一条正则（`^Herdr — paper( ·\|$)`）即可精确统计实际投入时长。 |

### 2. 多端统一的会话交互体验（`cc` · `Codex` · `agy` · Pi · `omp`）

| 功能 | 作用与体验 |
|---|---|
| **一个 Agent 一个名字** | 窗格头、Tab、Agents 列表、`⌃Tab` 与系统通知统一显示真实会话名。改单 Agent Tab 名会自动同步修改 Claude / `agy` / Pi / `omp` 会话名；新的 Claude、Codex、`agy`、Pi、`omp` 会话都会得到 2–5 个小写英文词、用连字符相连的名字（Claude、Pi、`omp` 取自第一条消息；Codex、`agy` 取各家自己起的标题，中文或太长的标题交给 Haiku 翻译、缩短，多为 2–3 个词）。 |
| **`⌃Tab` 上下文预览卡片** | 按最近访问顺序在所有窗格（前台 Agent、后台会话、Shell、分屏另一半）间切换，卡片实时展示最近一条 Prompt、回复结尾及 Codex 待批准动作。 |
| **全局 `⌘G` 跳转与边框光晕** | 配合 Raycast 在任意 App 按 `⌘G` 直达最近响铃的窗格；目标窗格边框外亮起同色呼吸光晕后淡出，在多分屏里也能一眼定位。 |
| **安静的 Agent（Bg 分组）** | 点 Agents 列表某一行上的铃铛，就把这个 Agent 放进底部的 *Bg* 分组：状态照常更新，但它完成时不响铃、不弹通知、不推送到手机，`⌘G` 也跳过它；只有它需要你时照常响铃，并移到 *Needs you*。 |
| **Pinned 拖动排序** | 在 Agents 列表里上下拖动置顶的 Agent，就能调整 *Pinned* 的顺序，手感和拖动 Project 一样；此后不论状态怎么变，顺序都不动，所有 Herdr 客户端看到的一样，新置顶的排在最后。 |
| **退出后原位接回（`⌘⇧T`）** | 独占窗格的 Agent 退出（`Ctrl+C`、`/exit`、崩溃）时自动收起窗格；按 `⌘⇧T` 直接在原位置接回对话（`claude --resume`、`agy --conversation`、`pi --session`、`omp --resume`），若已在别处运行则直接跳转不重开。用 `⌘W` 关掉的窗格也回到分屏里原来的位置和大小，关掉的分屏 Tab 连同分屏一起恢复。 |
| **一键 Fork（含 Slurm 节点）** | 鼠标悬停 Claude 窗格头点 **Fork right** 或 **Fork below**（`--resume <id> --fork-session`）即可在右侧或下方分出 `<名字> (fork)` 副本——`claude attach` 后台会话及 Slurm 计算节点上的会话同样支持（副本自动开在同一计算节点上）。Codex、`agy`、Pi（`--fork` 后 `/name`）和 `omp`（`--fork` 后 `/rename`）也一样能 Fork。 |
| **划选一段话来解释** | 在 Claude Code 窗格里按住左键划过一段话，再点右键，选 **Explain in codex** 或 **Explain in agy**（装了 Pi / `omp` 的话还有 **in pi** / **in omp**）：对应的 Agent 作为这个 Claude 的子会话启动，并立刻弹出 Peek 窗口，收到的第一条消息是 `Read <机器>/<终端> session, named <会话名>. explain "<选中的话>"`。它没有标签页（点 *keep* 才会变成标签页），和那个 Claude 在同一台机器、同一个目录里运行，在 Agents 列表里挂在它下面，点一下可以再次 Peek；退出 Agent 或那个 Claude 结束时它就结束，会话名是 `explain-<会话名>`。 |
| **后台会话感知与静默压缩** | `claude attach` 会话在 Mac 和服务器上均同步显示 *工作中 / 需要你 / 已完成* 并支持 `⌘G`；空闲自动压缩与 `/compact` 自动清掉瞬态标记，绝不误报“已完成”通知。 |
| **三端一致的状态栏** | Claude Code 和 `agy` 在输入框下显示同一行：模型（Claude 用它的陶土橙，`agy` 用蓝色）、上下文用了多少、目录与 git 分支（有改动时带 `*`）、会话时长、effort，以及套餐的周用量和重置时间（`agy` 显示当前模型那一组的：Gemini，或 Claude 和 GPT）。目录前的 ⚡ 表示跳过了权限确认。Codex 用它自带的状态栏项目，顺序相同，带颜色，主题是 Catppuccin Mocha。 |

### 3. 多机 Worker 编排与远程集群控制（`hc`）

| 功能 | 作用与体验 |
|---|---|
| **跨机器派发 Worker（`hc-workers`）** | 你对话的 Claude、Codex、`agy`、Pi 或 `omp` 都可作为 Manager，通过 `hc run` 在多台服务器或集群节点拉起并指挥这几种 Worker、处理确认提示并汇总汇报，在 Agents 列表自动挂载到 Manager 名下。 |
| **留成 Tab、Peek 与送回** | 在 Agents 列表或 Peek 预览栏点 *Keep as tab*，即可在 Manager 标签旁把远程 Worker 展开成它所在机器的独立 Tab；关掉该 Tab（`⌘W`）或点 *Send back* 只收回列表不中断运行。 |
| **关闭 Manager 前防误杀确认** | 关闭带有运行中 `hc` 子终端的窗格/Tab/Space 时自动弹窗确认，悬停按钮即标红显示哪些 Worker 会被一并终止（*Close* 保留运行 vs *End all* 连同子代一起结束，关 Tab 留宽限期可 `⌘⇧T` 撤回）。 |
| **每台机器都能用 Typort（`typort-link`）** | 在任意终端（本机或服务器上）`⌘`+点击一个文件路径，文件就在 Mac 上的 [Typort](https://github.com/zhuconv/Typort) Desktop 里打开（Markdown 所见即所得，代码用 Monaco，HTML 可预览），改动直接存回原文件；Agent 打印的编辑器文件链接（`vscode://file/…`、`cursor://…`）也这样打开，在那台机器上输入 `typort <文件>` 也一样。点击会在那台机器上用一个独立的 `hc` 终端运行 `typort`，文件在 Typort 里关掉后终端随之结束。`typort-link` 是一个 launchd 常驻程序：给 `hc` 经 ssh 连上的每台机器单独开一条只转 Typort 端口的 ssh 连接。`hc` 新加的机器 15 秒内就连上；端口没拿到就每轮重新申请；对面还占着端口的死连接会被结束；Typort Desktop 的 token 写进那台机器的 `~/.typort/token`（`0600`）。文件夹和二进制文件照旧交给 Herdr 自己处理。`typort-link status` 显示每台机器的连接状态和最近几次 ⌘+点击。 |
| **按名字跨机查会话（`hc-find`）** | 让 Agent 按 Tab 名、会话标题、`hc` 地址或 ID 前缀在所有可达机器中定位任意 Claude、Codex、`agy`、Pi 或 `omp` 会话，直接读取其当前屏幕或最近几轮对话记录。 |

### 4. 多号轮换、统一 Artifact 库与升级护航

| 功能 | 作用与体验 |
|---|---|
| **Claude 会话级 / 整机账号切换** | `/auth <别名>` 仅切换当前会话及其 Subagent 使用的 `cswap` 账号（不影响同机其他会话）。Claude Code 约 2.1.347 起，Mod 改不了运行中会话的模型请求，`/auth` 就改成重开会话：在 hc 终端里，`reopen` 关掉会话，运行 `cswap run <槽位> --share-history -- --resume <会话 id>`，以该账号重新打开对话；Claude Code 接着问的信任目录、"Copy to … and continue"、Continue 由你自己点。不在 hc 终端里时，`/auth` 给出这条命令。这样换过号的会话，Herdr 照样认得：**Fork**、`⌘⇧T`、*Copy link* 和手机上的 Fork、Restore 都能用，分出的副本和重新打开的会话也用同一个账号；电脑重启或崩溃后自动恢复的会话也一样。哪些版本不能原地切换，Mod 在每个版本的第一轮对话结束时自己判断。`/auth-all <别名>` 切换整机；`~/.claude/mods/accounts/signin` 一键补登缺失或过期账号（账号表存于仓库外的 `~/.config/claude-accounts/accounts.json`）。 |
| **多端共用 Artifact 空间（`Yours`）与 `diagram-design`** | Claude（所有 `/auth` 账号）、Codex、`agy`、Pi 与 `omp` 通过 `~/.config/artifact-site`（不进仓库，`--remote` 以 `0600` 同步）读写同一个 [Yours (`artifact-site`)](https://github.com/lexmount/artifact-site) 作品库（我们自己部署的这个开源项目，地址和 token 都在 `~/.config/artifact-site` 里），同时禁用 Claude 内置的官方 `Artifact` 工具，换号不再丢失页面写权限。三个 agent 都照内置工具的做法发布：做完的、给别人看的东西，以及本来就是拿来看、拿来用的东西，不等你开口就发成私有页面并给出链接（规则照内置工具的发布策略，用我们自己的话写）。画图统一改用 [`cathrynlavery/diagram-design`](https://github.com/cathrynlavery/diagram-design)（由 `install.sh` 通过 `npx skills` 装入 `~/.agents/skills/diagram-design` 并软链给 Claude 和 `agy`，顶替 Claude Code 内置的 `artifact-diagramming`）；Claude Code 自带的 `artifact-design` 改成同名 Yours 版供三端共用，同时通过 `skillOverrides` 关掉 `artifact-capabilities` 与内置 `artifact-diagramming`。配套 `artifact-md` 将 Markdown（GFM、提示框、Mermaid、KaTeX、代码高亮）一键渲染发布或同链接原位更新。 |
| **Claude 快捷短命令** | `/ren`（`/rename`）、`/u`（`/usage`）、`/m`（`/model`）、`/st`（`/status`）敲空格即展开为完整命令，或直接回车执行。 |
| **Antigravity (`agy`) 编辑护栏** | 通过 `PreToolUse` 钩子（`agy-edit-guard`）给 `agy` 补齐 Claude Code 的 `str_replace` 安全语义：`edit_file` 的 `Target` 必须唯一匹配（拦截静默全替），临时区（`/tmp`、`$TMPDIR`、agy 的 brain 目录、`~/.cache/workers`）之外已存在的非空文件禁止用 `write_file` 整文件覆写。它的放行规则（`add-permissions.py`）让 `hc`（包括 worker 汇报用的 `hc send … "$(cat <文件>)"`）、Yours（`artifact-site`、`artifact-md` 和 artifact-site MCP 工具）以及 hc-find、diagram-design 的脚本直接运行；改作品访问权限或删除作品仍要确认。 |
| **Herdr 更新前后自动体检** | Herdr 下载新版本后标签栏自动运行 `herdr-update-check` 检查内部 API、布局格式与远程 `herdr-core` 补丁兼容性并弹通知；重启后再自检所有 Mod 是否正常加载。 |

---

## 快捷键速查

| 按键 | 作用 |
|---|---|
| `⌥1–⌥9` | 切换到第 *N* 个 Project 的标签栏（按住 `⌥` 显示编号） |
| `⌘1–⌘8`、`⌘9` | 跳到顶部栏第 *N* 个 Tab（`⌘9` 为最后一个） |
| `⌃Tab`、`⌃⇧Tab` | 按最近使用顺序在窗格间切换（带 Prompt / 回复预览卡片） |
| `⌘G` | 跳到最近响铃的 Agent（配合 Raycast 支持全局任意 App 触发） |
| `⌘`+点击文件路径 | 在 Typort Desktop 里打开（本机或任意服务器上的终端都行） |
| `⌘W` / `⌘⇧T` (`⌘⇧W`) | 依次关闭窗格 → Tab → Space / 在原位恢复刚关项并接回已退出 Agent |
| `⌘T` | 在当前 Space 新建 Tab |
| `⌘H` `⌘J` `⌘K` `⌘L` | 在分屏窗格间左 / 下 / 上 / 右移动焦点 |

> 若当前机器暂不可达（如等待 MFA 登录），`⌘T` 与 `⌘W` 会自动改为打开本机终端并在右下角提示登录命令。

---

## 快速安装与使用

### 环境要求

- **macOS**，已安装并至少打开过一次 [Herdr](https://herdr.dev)
- **Xcode Command Line Tools**（`clang`，用于编译两个轻量快捷键/修饰键辅助程序）
- **Python 3** + 你在用的任意 Agent CLI：[Claude Code](https://claude.com/claude-code)、[Codex](https://github.com/openai/codex)、Antigravity (`agy`)
- **jq**（Claude Code 和 `agy` 的状态栏要用，macOS 15 起自带）
- *可选：* **Node.js / `npx`**（Node 24+ 供本机 `@artifact-site/cli` 使用，无 Node 环境自动走内置 Python HTTP 回退；[`cathrynlavery/diagram-design`](https://github.com/cathrynlavery/diagram-design) 由 [`zhuconv/viberesearch`](https://github.com/zhuconv/viberesearch) 的安装脚本统一安装，不由本仓库安装）、`cswap`（`uv tool install claude-swap`，供 `/auth` 切号用）、[Raycast](https://www.raycast.com)（供全局 `⌘G` 用）、[Typort](https://github.com/zhuconv/Typort) Desktop（供 `⌘`+点击打开文件用）

### 1. 在新 Mac 上安装

```sh
git clone https://github.com/zhuconv/herdr-config.git ~/herdr-config
~/herdr-config/install.sh
```

被替换的文件会先备份到 `~/.config/herdr-app.backup-<时间>/`，脚本支持反复幂等执行。装完只需做两步一次性系统设置：

1. **Raycast → Settings → Extensions：** 点 **+ → Add Script Directory** 添加 `~/raycast-scripts`，给 *Go to Waiting Agent* 绑定快捷键 `⌘G`。
2. **系统设置 → 隐私与安全性 → 辅助功能：** 允许 **Raycast**（确保在 VS Code 内按 `⌘G` 依然正常触发“查找下一个”）。

### 2. 部署到远程服务器 / 集群（`hc`）

一条命令将各端 `agent-note` 钩子（`cc`、Codex `--no-daemon` 与钩子信任、`agy`，以及装了 Pi / `omp` 的机器上的扩展）、缺少时连 Antigravity CLI 本身（第一次启动时登录）、共享 Skill（`hc-workers`、`hc-find`、`artifact-site`）、本机有的 Skill（`zhuconv/viberesearch` 的安装脚本装的那些，包括 `diagram-design`，再加 `zenius` 的 Skill；跑不了这个安装脚本的机器，比如没有 Node 24、或者登录节点限制线程数，就拷本机的）、Claude 短命令与 `/auth` Mod、三端的状态栏（连同 Codex 的主题）、Typort 的远端程序（本机的 `typort`，装在有 Node 18+ 的机器上）、本机私有的 `~/.config/claude-accounts` 和 `~/.config/artifact-site` 凭证（`0600` 权限），以及 Herdr 终端的 Warp 风格 shell 层（`herdr-shell/`，连同 starship、Atuin 和 zsh 插件）同步到远程机器，最后把那台机器和本机核对一遍：

```sh
./install.sh --remote <机器名>      # 机器名来自 `hc machine ls`（远端需要 python3；shell 层还需要 zsh 5.8+）
./install.sh --remote --all          # 先更新本机的 Skill，再装每台连着的机器：Skill 或配置更新后跑它
```

在 Slurm 集群上，计算节点里的钩子会通过 SSH（`$HC_VIA` 或 `$SLURM_SUBMIT_HOST`）把会话节点信息传回登录节点，因此直接点窗格头部的 **Fork** 也能在同一个计算节点上拉起副本。

只改了 shell 层、只想把它发出去时，直接跑它自己的安装脚本（`--remote` 调用的也是它）：

```sh
~/.config/herdr-shell/install-server <machine>...
```

### 3. 保存与多 Mac 同步

```sh
# 在修改过配置的 Mac 上：
./save.sh                  # 将本机运行配置同步回仓库并自动 commit + push

# 在其他 Mac 上：
git pull && ./install.sh
```

### 4. 手动运行 Herdr 升级检查

除标签栏自动触发外，也可随时在终端手动检查：

```sh
herdr-update-check                 # 点 Restart 前检查待装新版本是否兼容
herdr-update-check --after         # 重启后检查所有 Mod 与远程机器状态
herdr-update-check --show before   # 查看最近一次升级前（或 `after`）完整报告
herdr-update-check --from 0.1.16 --to 0.1.17
```

---

## 目录与模块说明（What's Inside）

### Herdr 桌面端布局与 Mod（`herdr-app/`）

| 路径 | 职责说明 |
|---|---|
| `herdr-app/keys.json`、`settings.json`、`programs.json`、`themes/` | 快捷键、字体/缩放/主题（开启 `option_as_alt: "on"` 避免中文输入法拦截 `⌥1–⌥9`）及 Codex 等自定义图标。 |
| `herdr-app/fonts/` | `settings.json` 指定的终端字体 Hack 3.003（MIT 与 Bitstream Vera 许可，见 `Hack-LICENSE.md`）。macOS 和 Herdr 都不自带它；缺了它，Herdr 会改用自带的 JetBrains Mono。 |
| `herdr-app/layouts/my-main.json` | 主布局 *my-main*：灰蓝焦点框、精简侧边栏（`my-chrome` → `my-projects` → `my-agents`）、自定义窗格头与右键菜单。 |
| `herdr-app/mods/my-projects/` | 跨机器 Projects 面板、`optwatch.c`（`⌥` 键编号提示辅助程序）、`title.js`（ActivityWatch 窗口标题同步）及 `sortable.js`（拖动排序，*Pinned* 共用）。 |
| `herdr-app/mods/my-tabs/` | 单项目标签栏、无闪烁合并分屏（`layoutdoc.js`）、Tab 改名同步会话名（`rename.js`）、关闭恢复与退出重连（`reopen.js`）、关闭 Manager 确认（`ask.js`、`workers.js`）、划选解释（`explain.js`）、`⌘G` 定位计算（`waiting.js`、`glow.js`）、后台任务监听（`jobs.js`）及升级自检（`updatecheck.js`）。 |
| `herdr-app/mods/my-agents/`、`my-peek/` | Agents 列表（`agent · space`、Worker 树状挂载、机器标识、悬停 *Keep as tab*、安静的 *Bg* 分组、可拖动排序的 *Pinned*）及支持跨机器的 Worker Peek 顶栏。 |
| `herdr-app/mods/my-pane/`、`my-menu/` | 悬停显示 **Fork right** / **Fork below**（支持本机与 Slurm 计算节点）和 **Move to new tab** 的窗格头，以及分屏/Worker 右键菜单；在 Claude 窗格里选中文字时，菜单里多出 Explain（`selected.js`）。 |
| `herdr-app/mods/my-glow/`、`my-toast/`、`my-chrome/` | `⌘G` 窗格外框呼吸光晕、带真实会话名的右下角通知（完成提示音也由它播放：Herdr 自己的设成了静音文件，*Bg* 分组的 Agent 因此不响）、去 Logo 的紧凑侧栏顶条。 |
| `herdr-app/mods/my-typort/` | `⌘`+点击处理（`link.js`）：经 `hc` 在被点终端所在的机器上运行 `typort <文件>`（`open.js`：在那边跑的脚本和取路径的逻辑）。 |
| `herdr-app/mods/my-files/`、`my-changes/` | Herdr 自带 Files 和 Changes 面板的副本（Herdr 每次启动都会恢复它自己的版本）。只改了一处：在用 `hcs` 连到另一台机器 shell 的 pane 里，面板显示那台机器上的目录而不是本机的，Changes 也在那边提交。 |
| `herdr-app/mods/my-new-menu/`、`herdr-app/bin/hcs-open` | Herdr 标签栏 **+** 菜单的副本；以及命令版的 `hcs`（`hcs` shell 函数就是调用它）：在另一台 `hc` 机器的指定目录开一个 shell，可以先在那边启动一个程序，再连到当前 pane。在用 `hcs` 连到另一台机器 shell 的 pane 里，`⌘T`、`⌘D` / `⌘⇧D`、菜单里的 *Split* 和 *New tab*、**+** 菜单（终端、agent、worktree）、**Fork** 和 `⌘⇧W` 都通过它开，所以会开在那台机器的那个目录，和在那边直接开的 pane 一样。 |
| `herdr-app/mods/agent-switcher/` | `⌃Tab` / `⌃⇧Tab` 最近窗格切换弹窗（展示最近 Prompt 与回复卡片）。 |
| `herdr-app/mods/agent-deck-*` | Overview 总览面板，来自 [zztalker/herdr-agent-deck](https://github.com/zztalker/herdr-agent-deck)。 |
| `herdr-app/links/` | 指向 Claude 会话的链接。Overview 卡片上的 *Copy link* 复制出 `herdr-resume://<机器>/<会话 id>`；在这台 Mac 的任何地方点它，Herdr 就跳到那个会话，会话已经关了就在新标签页里重新打开，目录和账号都不变。`install-mac` 生成 `~/Applications/Herdr Links.app` 来接收链接，其余由 `mods/my-tabs/link.js` 完成。不想要就删掉这个 app。 |

### 跨 Agent 钩子、Mod 与共享 Skill（`agent-plugin/`）

| 路径 | 职责说明 |
|---|---|
| `agent-plugin/shared/agent-note` | **Claude Code**、**Codex**（`agent-note codex`）与 **Antigravity**（`agent-note antigravity` + `agent-note agy-title`）共用的核心钩子：维护 `⌃Tab` 卡片、给新会话起简短英文名（Claude 的经由 `agent-note claude-name`：一个回答即会话名的 `UserPromptSubmit` 钩子；启动时带 `note.name` 标签的 Codex、`agy` 直接用标签里的名字）、追踪 `claude attach` 后台状态、记录计算节点主机名供 Fork 使用，并屏蔽空闲压缩假提醒。 |
| `agent-plugin/shared/artifact-site-mcp`、`artifact-md`、`add-artifact-site.py` | 各端共用的自建 [Yours (`artifact-site`)](https://github.com/lexmount/artifact-site) 接入（代码里不写死地址：每台机器从 `~/.config/artifact-site/config.json` 读，没配置就报错，不会退回任何托管服务）：本地 stdio MCP 启动器（优先调 Node 24 CLI，无 Node 服务器自动回退纯 Python 3.9+ HTTP 转发）、Markdown/Mermaid/KaTeX 单页渲染发布器（`artifact-md`），以及幂等的各端配置脚本（MCP、写进各家全局规则的发布与 `diagram-design` 画图路由规则、禁用内置 `Artifact` 工具并隐藏 `artifact-capabilities` 与内置 `artifact-diagramming`）。 |
| `agent-plugin/shared/hcme` | 打印所在终端的 `hc` 地址（如 `mba/t5c`）。它是 `~/.local/bin` 里的命令而不是 shell 函数，所以 agent 的 `!` 和 shell 工具里也能用；`install.sh` 配置的每台机器都会装上。 |
| `agent-plugin/shared/skills/hc-workers/`、`hc-find/` | 跨机器 Worker 调度（含 Slurm 集群指南 `vista.md`）与按名查找会话/读取记录的共享 Skill，统一装入 `~/.agents/skills/` 并软链至 `~/.claude/skills/`（Codex 与 `agy` 直接读取 `~/.agents/skills/`，无需链接）。 |
| `agent-plugin/claude/` | Claude Code `short-names` Mod（短命令别名）、`accounts` Mod（`/auth`、`/auth-all`、`signin`、`#acct=` 链接标）、状态栏脚本 `statusline.sh`（Claude Code 没传用量时，最多一分钟问一次 Anthropic 的用量接口）及 `settings.json` 安装脚本（状态栏那个会保留你自己设的状态栏）。`builtin-skills/` 是私有子模块：Claude Code 自带 `artifact-design` skill 的 Yours 版，改编自 [Piebald-AI/claude-code-system-prompts](https://github.com/Piebald-AI/claude-code-system-prompts) 提取的原文；因为文字是 Anthropic 的，所以不公开。拉得到这个子模块的机器上，`install.sh` 会把它链接给三个 agent，拉不到时 Claude Code 用它自带的。 |
| `agent-plugin/codex/` | Herdr 终端内自动加 `--no-daemon` 的 Shell 包装（`codex.sh`）、钩子注册与 `codex-hooks-trust` 自动信任工具。`tui.toml` 存它的状态栏项目和主题：`add-statusline.py` 把它们写进 `~/.codex/config.toml` 的 `[tui]`（`install.sh`），也抄回仓库（`save.sh`），这个文件的其余内容不进仓库。 |
| `agent-plugin/antigravity/` | 为 `agy` 自动配置 `~/.gemini` 下的 `agent-note` 钩子、`PreToolUse` 编辑安全护栏（`edit-guard.py` / `add-edit-guard.py`）、常用工具的放行与确认规则（`add-permissions.py`）、会话名终端标题命令与状态栏（`statusline.sh`，由 `add-statusline.py` 设置）。 |
| `agent-plugin/pi/` | Pi 和 `omp` 共用的一个扩展（`agent-note.js`，放在 `~/.local/share/agent-note`）：在会话开始、每次提问和每轮结束时运行 `agent-note pi`，供 `⌃Tab` 卡片、Fork、`⌘⇧T` 和会话短名使用。`add-agent-note.py` 把它链接进跑过 Pi / `omp` 的 `~/.pi/agent/extensions`、`~/.omp/agent/extensions`；`omp` 只靠 shell 启动文件进 `PATH` 时，再把它链接进 `~/.local/bin`，让 `hc` 也能启动它。 |

### Herdr 终端的 Shell 层（`herdr-shell/`）

| 路径 | 作用 |
|---|---|
| `herdr-shell/` | Mac 和每台服务器上 Herdr 终端的 Warp 风格 zsh 层（服务器上 bash 会把 Herdr pane 交给它）：Warp 配色和图标的 starship 提示行、命令在下一行，自动建议、语法高亮、补全、Atuin 的 Ctrl+R，还有 `ask.zsh`（在提示符下打的问题直接问 Claude，仅 Mac）。`install.sh` 通过 `install-mac` 把它装到 Mac 上（在 `~/.zshrc` 末尾加上它那几行，缺 starship、Atuin 或 zsh 插件时一并装上）；`./install.sh --remote <machine>` 会（通过 `install-server`）把它装到服务器上。详见 `herdr-shell/README.md`。 |

### 安装同步与辅助脚本

| 路径 | 职责说明 |
|---|---|
| `install.sh`、`save.sh`、`paths.sh` | 本机与 `--remote <机器>` / `--remote --all` 幂等安装脚本、配置回写推送脚本及同步清单（Herdr 运行态 `shared.json`/`view.json`/`data/`、机器连接以及私有账号/Token 均留在仓库外）。 |
| `update-check.py` | `herdr-update-check`：对比当前与待更新 Herdr 版本的源码及远程 `herdr-core` 兼容性。 |
| `typort/` | `typort-link`（装到 `~/.local/bin`）：给 `hc` 经 ssh 连上的每台机器开通 Typort Desktop 的端口并同步 token；`install-mac` 把它注册成 launchd 常驻程序（`dev.herdr.typort-link`）。 |
| `raycast/` | 全局 `⌘G` 跳转脚本与 `postkey.c`（在 VS Code 内把 `⌘G` 原样透传给“查找下一个”）。 |
| `docs/`、`tests/` | GitHub Pages 在线交互模型（[zhuconv.github.io/herdr-config](https://zhuconv.github.io/herdr-config/)）与 Node / Python 自动化测试集。 |

---

## 致谢

Project 图标来自 [Lucide](https://lucide.dev)（ISC 许可，见 `herdr-app/mods/my-projects/icons/LICENSE-lucide.txt`）。Overview 面板来自 zztalker 的 [herdr-agent-deck](https://github.com/zztalker/herdr-agent-deck)；打开会话链接的小程序参照了该项目的 `resume-link`（链接格式出自 Martin Krcho）。浏览器交互模型基于 [Preact](https://preactjs.com)（MIT 许可，见 `docs/LICENSE-preact.txt`）。
