# AGENTS.md — 本仓的工作规则（给在本仓工作的 AI 代理）

> **给 AI 代理的操作规则**，不是项目介绍：README 面向用户（能力 / 用法 / 装法 / 变更史），过程纪律与内部裁定放这里与 `docs/`。
> 已入库（同日）：别的 agent 与会话都能读到，也随仓库一起有远端备份。

## 一、三条验证纪律（2026-09-27 立；由两批实测事故逼出来）

1. **每条「有断言」的声称，必须附可 grep 到的断言名；每条读数必须附命令与原文。**
   起因：A 批交付声称「三态都有断言」，而 grep 无法计算 host-half.test.mjs 命中 0 —— 声称比实测多走了一步；
   而恒真或不存在的断言永远是绿的，测试自己看不见。
2. **声称要带范围，复核要区分「活声称」与「更正注记」。**
   起因（双向）：一边写「本档零命中」实为「能力矩阵那一行零命中」；另一边复核放宽范围时差点把更正注记当成没改。
3. **「0 命中」这类结论，必须用真能区分的检查得出。**
   起因：用 Select-String -SimpleMatch 配竖线分隔的模式去查残留 = 搜一个含竖线的字面量，报出假的「0 残留」；
   换成程序化逐行扫描后立刻抓出两处真残留。

## 二、文档分层（别把对内的账写进对外的门面）

- **README.md = 给用户看的项目介绍**：能力、怎么用、怎么装、变更史。我们自己的过程纪律、事故复盘、内部裁定一律不写进去。
- **内部过程 → 工作文档**：`docs/verification-log.md`（证据账本，只追加）、各批 `docs/*-design-*.md`（设计与裁定）、本文件（规则）。
- 视觉产物（海报/图）改动后要**自己**渲染回读；调视觉工具只用于逐字 OCR 与精确坐标，且工具读数必须与事实源对账，源里没有的内容一律当编造丢弃。

## 三、怎么跑测试（本仓）

    node host-half.test.mjs      # 宿主套件
    node client-half.test.mjs    # 客户端套件

不要用 `node --test`（沙箱下 spawn EPERM）。修复必须给「修复前必红 / 修复后全绿」两次实测读数。

## 四、部署（改完代码怎么让它生效）

**接线 = `link:`（目录链接直指本仓目录）**：desktop profile 的 `package.json` 写
`"dsh-team-link": "link:D:/workspace/dsh-plugins/dsh-team-link"`，且 `<profile>/node_modules/dsh-team-link`
是指向本仓的目录链接（本机实测为符号链接 `SymbolicLink`：`fsutil reparsepoint query` → reparse tag
`0xA000000C`；旧措辞的 `junction` 即指这条链接）⇒ **改完代码重启即生效**，没有拷贝步骤。

**不要再退回 `file:`**：那是 pnpm 硬拷贝，DSH 加载的是 `.pnpm` 里那份拷贝，「改代码 → 重启」**看着正常但跑旧版**
（本项目真机踩过：连重启两次没生效，靠 sha256 比对才揪出来）。历史脚本 `deploy-desktop.ps1` 已随该接线退役删除。

宿主包（`@deepseek-ai/dsh-tools` / `dsh-session-reference`）由宿主提供，不需要在本仓 node_modules 里解析。

**宿主换代必复核 peer 区间（2026-09-29 立）**：DSH **0.2.0-rc.1** 起，加载器在挂载任何插件**之前**先跑一道兼容性闸门
（`@deepseek-ai/dsh-app-boot` 的 `evaluatePluginCompatibility()`；桌面宿主由 `dsh-desktop-host/lib/index.js` 的
`loadProfileDirectory()` 逐 bundle 调用）：对 `peerDependencies` 里**每一个** `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*`
条目做 `semver.satisfies(运行时版本, 区间, { includePrerelease: true })`，**任一条不满足就把整个 bundle 静默丢弃**
—— 只往宿主 stderr 打一行（`reportSkippedBundles()`），**GUI 零提示**，症状是「插件的工具凭空消失」。
运行时版本取 `@deepseek-ai/dsh-app-boot/package.json` 的 `version`（**不是**桌面壳自己的版本号）。
⇒ **宿主小版本换代（0.1 → 0.2 → …）之后必须复核 `package.json` 的 peer 区间并补上新分支**，否则升级即静默下线。
判据与读数见 [`docs/verification-log.md`](docs/verification-log.md) 的「2026-09-29 DSH 0.2.0-rc.1 兼容性闸门」一节；
用户面的支持矩阵见 [`README.md`](README.md) 的「宿主版本支持」一节。

**宿主换代还必复核运行时 API 面（2026-09-29 同日补立）**：peer 区间过闸只证明「装得上」，**不证明「用得了」**——
同一次 0.2.0-rc.1 换代还把 `agentPresets` 的 preset pin 方法从 `standingKeyFor` 改名成了 `acquireScope`（对宿主
`app.asar` 文本检索 `standingKeyFor` 零命中），闸门全绿、工具全在，`/team_session` 却在创建第一个 worker 时以
`agentPresets.standingKeyFor is not a function` 失败（真机两次，团队零落地）。⇒ 换代复核必须**同时**静态核对
本仓实际调用的宿主服务方法名（创建路径的模板时序尤其如此），且**测试桩不得只镜像自家实现的调用面**——桩只提供
插件正在调的方法，就把「宿主已改名」这层断层永久挡在套件外面（本次即如此）。判据与读数见
[`docs/verification-log.md`](docs/verification-log.md) 的「2026-09-29 DSH 0.2.0-rc.1 preset pin 换代」一节。

**宿主换代还必复核动态运行时上下文两面（2026-10-10 批 C 补立，与上面那条 preset pin 并列）**：批 C 起，资源行不再挂在
`systemPrompt.section()` 上，而是挂在宿主的**动态运行时上下文**通道 `systemPrompt.context()`（`name="team-link:resources"`、
`order=130` 裸常量）⇒ 换代复核的**静态核对清单里必须点名这两个名字：`context` 与 `getContextOrder`**。
**为什么泛化句抓不到它**：上面那条纪律只说「静态核对本仓实际调用的宿主服务方法名」，而**本仓并不调用 `getContextOrder`**
（`order` 走的是契约允许的任意有限常量）—— 按「实际调用面」核对，这个名字永远不会进清单；而宿主一旦把它改名或移走，
`context` 这一面就会静默降级（段不受牵连、资源行退到状态卡第 ⑧ 段与工作台摘要脚注那两处兜底出口）。
⇒ 复核方式：对宿主 `app.asar` 文本检索 `getContextOrder` 与 `context(`，并确认 `CONTEXT_ORDERS` 的三键闭集
（`SANDBOX_POLICY 110` / `APPROVAL_POLICY 115` / `SUBAGENT_DELEGATION 120`）与 130 未被占用。
判据与读数见 [`docs/verification-log.md`](docs/verification-log.md) 的「2026-10-10 批 C」与其分歧修复轮两节。

**宿主换代还必复核「HTTP 读路由的准入面」与「agentTeams 读面」（2026-11-19 0.6.2 补立；2026-12-08 按真机读数**改写**，与上面三条并列）**：两条读路由（`GET /team-link/export`、`GET /team-link/panel`）的准入**只能由本插件自己在 handler 里向 `connection` 服务要**，不能假设平台代劳。**0.6.2 曾写反过**：它断言「0.2.2-rc.2 删了 `connection.requestRejection`、改由平台在 handler 之前准入并把 `peer` 作第三参数交进来」—— 2026-12-08 对 0.2.2-rc.5 桌面版逐条复核，**两半都不成立**：`requestRejection` 仍在（`dsh-client-connection/lib/index.js:737`，是 `admit` 的一层薄包装，`admit` 在 `:742`），而 `WebRoute` **没有 `auth` 字段**、handler 只有两个参数（`dsh-host-webserver/src/index.ts:52-57`；调用点 `lib/index.js:471` 是 `await responder.handler(req, res)`）。后果是面板恒回 **503**（真机症状：「⚠ 面板数据不可用：面板路由返回 HTTP 503」），0.6.3 才修好。
⇒ 换代复核的静态清单必须点名三处，且**每处都要有源档读数**（不许拿「升级指南说」当证据）：① 宿主 `@deepseek-ai/dsh-host-webserver` 的 `WebRoute` 是否新增了 `auth` 或第三个 `peer` 参数（`src/index.ts` 的接口定义 ＋ `lib/index.js` 的调用点**两处都要看**，只看其一必错）；② `@deepseek-ai/dsh-client-connection` 的 `connection` 服务是否仍提供 `admit(request)` / `requestRejection(request)`，以及 `admit` 返回的形状（`{ peer }` 还是 `{ rejection }`）；③ `agentTeams` 服务的公开面有没有再变（0.6.2 的读数是：`tryMembership` / `listMembers` 已被删除，名册改由 `subagentCatalog` 投影给出 —— 该读数**本轮未复核**，换代时要自己重取）。
**动态判据（必做，静态读数不足以证明路由可用）**：重启后 `curl` 两条路由各一次 —— 没有浏览器 cookie 时**必须回 401**（`connection.admit` 的裁决），回 503 就说明「准入没问出结论」，回 404 就说明路由没挂上。401/503/404 三态各自指向不同的断层，本仓 2026-12-08 正是靠这条区分出「路由在了但裁决没走通」。夹具侧对应两条 `U2（★ 适配回归锁）`（`omitConnection` / `connectionWithoutRejection` 下都要求**路由存在**）与两条 handler 级判据（只有两个参数时：已认证 ⇒ 200、`connection` 缺席 ⇒ 503）。读数见 `docs/verification-log.md` 的 2026-11-19 与 2026-12-08 两节。

**宿主换代还必复核 `agent/pre-step` 事件面（2026-10-11 批 D 补立，与上面四条并列）**：批 D 起，段/上下文注册的可达性依赖 `ctx.on("agent/pre-step", …)`（本插件用它做「名册想要、但还没挂上」的自愈）。⇒ 换代复核时**静态检索宿主 app.asar 里的 `agent/pre-step`**，确认事件名与载荷形状（`{ agent, turn, step, signal }`）仍在；若宿主改名或改形状，自愈会**静默失效**（退回「重启后不自动补挂」的旧行为，不是更差），判据见 docs/verification-log.md 的批 D 各节。

**本仓文本产物的零残留纪律（2026-10-11 批 E 补立，与上面五条并列）**：DeepSeek 的框定 token（全角竖线 U+FF5C 包夹的包裹结构）是**特殊 token** —— 把它**逐字**写进源码 / 测试 / 文档 / 脚本 / 工具参数，会提高「写这一动作本身」被判 `MALFORMED_RESPONSE` 的概率（2026-10-11 父侧因此自伤三次）。⇒ **构造它必须用码点**（`String.fromCharCode(0xFF5C)`），**体检/消毒工具的输出也必须遮蔽**（打印时替换成 `[BARS]`）。工具：`node .investigations/token-sanitize-2026-10-11/scripts/scrub-sources.mjs . [--write]`（默认体检、零写入）。**`--write` 的拒写口径（交付评审 #5 修复）**：同一个**代码**文件里 ≥2 处命中、或**任何 `.md` 文档 / 非代码文件**命中，一律**拒绝写入**（旧实现在同文件里插两遍 `const BAR` ⇒ 被改文件 `SyntaxError`；`.md` 则会被注进 JS 代码行）—— 拒写时退出码 1、逐处遮蔽打印请人工处理；`--selftest` 就地自检这两条（夹具只写系统临时目录，仓库零落盘）。判据：全仓用码点拼的匹配式扫描 **0 命中**（＋ `--selftest` PASS）。

## 五、网络与推送

- GitHub 直连常报 Recv failure: Connection was reset；本机代理可用时按命令临时指定（**不改全局配置**）：
  `git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push origin main`
- 部署不依赖 GitHub（走本地路径），推送失败不阻塞交付。

## 六、写文件的纪律（Windows 编码坑，2026-09-27 立）

- **绝不用 Windows PowerShell 5.1 的 `Set-Content` / `Out-File -Encoding utf8` 写配置或源码** —— 它写出来的是**带 BOM** 的 UTF-8（`EF BB BF`）。BOM 会污染 JSON / YAML / 脚本 / git 规则：JSON.parse 可能失败、PowerShell 自己解析脚本报错、git exclude 首行失效。
- **正确做法**：Node `fs.writeFileSync(p, text, "utf8")`，或 **pwsh 7 的 `-Encoding utf8NoBOM`**（本机未装 pwsh 7 ⇒ 走 Node）。改**仓库内**文件优先用 write / edit 编辑工具，不要用 shell 拼字符串重写整档。
- **事故（2026-09-27）**：用 `Set-Content -Encoding utf8` 写了 desktop profile 的 `package.json` ⇒ 带 BOM ⇒ 被另一会话发现修复（`link:` 声明本身正确，原样保留）；同日 `.git/info/exclude` 也被这样写进 BOM。
- **收尾动作**：任何配置文件写完后**回读前 3 字节**确认不是 `EF BB BF`；写 `*.json` 的另要求 `JSON.parse` 通过。

## 七、状态的落点（settings ↔ 插件自己的文件）

- **一个时刻只写一处**：`settings`（命名空间 `team-link`）在场时状态**只在 settings 里**，插件一个字节都不碰文件；
  `settings` 不在场时，同一份状态原子写到 `<DSH_HOME 或 ~/.dsh>/team-link/policy.json`。**不要改成双写** —— 设计档
  [`docs/policy-persistence-design-2026-09-27.md`](docs/policy-persistence-design-2026-09-27.md) §7 已把双写列为明确不做。
- **落点可核是红线**：`team_link_roster action=get` 与 `team_link_status` 的**首行**必须继续给出三态之一
  （`存储：设置服务（team-link 命名空间）` / `存储：文件 <绝对路径>` / `⚠ 存储：仅进程内存（重启即失）—— 原因：…`）。
  改读面时**先确认首行还在**：它是「状态此刻存在哪」唯一的用户可见出口。
- **损坏档 = 插件不覆盖、落内存、如实报因（代码评审修复轮 🟡#1）**：`policy.json` 读不出 / 非法 JSON / 没有 `policy`
  对象时，插件**一律不覆盖**那份文件（每一次写都直接在留痕里说「未落盘、该文件未被覆盖」），状态落进程内存，
  落点行报**第 5 个原因码** `文件损坏（不覆盖；请人工处理）`。**人工处置是唯一出口**：**修好或移走该文件**，
  然后**重启进程**（每个 store 只读一次文件，改好了不重启不会自动生效）。不要试图「让插件自己恢复」——
  它没有那份信息，也猜不出你想保留什么。
- **settings 之后再挂上**：文件里的内容按设计档 §3.3 折叠并入（服务非默认 ⇒ 服务胜，文件那一份归档为
  `policy.superseded-<ts>.json` 并留痕），**并立刻把合并结果写回文件、盖 `foldedAt`**。回写挂在 attach 后置链的**末尾**
  （旧命名空间迁移之后）—— 写早了，文件会缺迁移进来的那一份信任数据。
- **settings 在 activation 就已在场**（分歧审计修复轮 🟡#5）：落点规则**完全同上**，只是折叠触发得更早 ——
  命名空间**还是默认**时，文件里那一份照样并入（并入**前**原样归档成 `policy.superseded-<ts>.json`）；
  命名空间**非默认**时一律设置胜，文件那一份**连读都不读**。改这条时注意：晚挂路径（服务后才挂）的折叠行为**保持不动**。
- **迁移前置（同一轮增补）**：手工导入之前先确认命名空间此刻是空的 —— 否则按上面那条「设置胜」，导入的文件会安静地躺在磁盘上不生效。

### 一次性数据迁移（手工，代码**不读**宿主配置）

代码里永远不要去读 `<profile>/cordis.patch.yml`。迁移是一次性手工动作，由父侧/实做者执行：

1. 读出宿主配置里 `team-link.config.teams` 的内容（本仓不代劳，见上）；
2. 写成 `<DSH_HOME 或 ~/.dsh>/team-link/policy.json`，形状 `{ "schema": 1, "savedAt": "<ISO>", "foldedAt": null, "policy": { …与 settings 命名空间同键集… } }`；
3. **可核（别跳过）**：在该会话里跑 `team_link_roster action=get` —— 期望**首行**是 `存储：文件 <绝对路径>`，且名册里**看得见**迁移过来的团队（如 `threat-intel`）。
   这两步读数各抄一条进 `docs/verification-log.md`（迁移前 / 迁移后）。
4. 导入本身**不产生任何写**（`savedAt` 应保持你写进去的那一个）；此后由插件按上面的折叠规则接手。

> 夹具里已有这条路径的**可复现等价物**（`U9 迁移可核:` 三条断言）：`setup({ policySeed: policyDoc({ teams: [teamRow({ name: "threat-intel" })] }) })`
> 之后断言「团队看得见」＋「首行 = `存储：文件 <绝对路径>`」＋「磁盘上仍是你放进去的那一份」。改迁移逻辑时先改这条。

## 八、事故/后果备忘（2026-09-27 立两条；2026-10-12 第一条扩面）

- **DSH 重启会打断一切在飞的作业 —— 不只是 `eng_coder`**（2026-10-12 扩面，用户当日原话「写进 AGENTS.md」）：
  实测被打断的有**四类** —— `eng_coder`（实施）· **分歧审计**（`explore` 子代理）· **设计评审 / 交付评审**（`advisor`）· **会诊**（`consult`）。
  **后三类被掐死时没有任何半成品可评估**（只是白烧一轮，实测每次约 10 分钟）；`eng_coder` 被打断时**半成品会留在工作区**
  （`eng-dsh-7` 就被打断在「判据已写、实现未做」的红状态）。★ 2026-10-12 一天内实测掐掉三次（昨夜的分歧审计 / B-1 的设计评审 / 批 G 的收敛轮）。
  ⇒ **规矩**：① **重启前必须清点在飞作业** —— 用户问「有没有在跑的」时，代理**如实报清单**；代理若**知道用户要重启**（或用户刚重启完），**主动报**并说明哪些白跑了。
  ② `eng_coder` 被打断 ⇒ 按平台规则**不要自动重派**（评估工作区 → 交用户裁决）；其余三类被打断 ⇒ **没有半成品**，可直接重发，
  但要在回复里**说清「这一轮白跑了」**（不假装修复过）。另外：**动手前先给未提交的工作上保险**
  （`git stash create` + `git update-ref refs/wip/<名字>` 不碰工作树 ✓）。
- **本部署的状态事实源是 `policy.json`，不是设置 UI 的 `teams` 键**：宿主没有可用的 `settings.register()`（落点行原因码 `no-register`），
  插件的状态落在 `<DSH_HOME>/team-link/policy.json`。**改团队状态请用工具**（`team_link_roster` 等）；
  **在设置 UI 里改 `teams` 键不会生效**（插件不读宿主配置）。roster 的恢复梯子里那句「设置 UI 直接改 teams 键」在本部署**不可用**。
- **★ `fs.rmSync(dir, { recursive: true })` 会跟随目录 junction，删掉链接目标的内容**（2026-10-13 实测事故，代价 = 本仓 `node_modules` 被清空）：
  本仓既有做法（`docs/verification-log.md:1068` 记录的「`%TEMP%` 临时副本 + junction 指回仓内 `node_modules`」）**必须补上这一条规避** ——
  **删除含 junction 的目录之前，先把那些 junction 本身拆掉**（对链接路径单独 `rmSync`，或**建副本时就直接用真副本**而不是 junction）。
  事故现场：`eng_coder` 为「旧实现 × 新测试」对照在 `%TEMP%` 建 6 份副本、每份用 junction 指回仓内，收尾 `rmSync(recursive)` **顺着 junction 清空了仓自己的 `node_modules`**
  （无 lockfile、被 gitignore ⇒ **逐字节无法还原**）；受控复核（临时目录放 junction 再删父目录）`targetSurvived=false` 坐实机制。
  处置：按 Node 的解析报错**迭代重建导入闭包**（全部真副本、零 junction），两套件在真 node 下全绿 ⇒ **功能等价、但不是字节级还原**。
  ⇒ 规矩：**在 `%TEMP%` 建副本做对照实验时，`node_modules` 一律用真副本；任何含 junction 的树在删除前先拆链接。**

## 九、壳与 git 的三条坑（2026-10-18 立；交接档 B-3 落档）

- **`git apply` 按「新侧」行号定位**：补丁头的 `@@ -旧起,旧数 +新起,新数 @@` 里，`git apply` 找上下文用的是**新侧起始行**（`+` 后那个数）。手数偏移时按旧侧算 ⇒ 补丁会 fuzz 到别处或被拒。行号只作 as-of 提示，**定位一律用符号名 / 原文**。
- **PowerShell 的 `$null -ne ''` 是 `True`**：空串与 `$null` 不是同一个值，所以 `if ($x -ne '')` **挡不住 `$null`**（反过来 `$x -eq ''` 也挡不住）。判断「缺值」用 `[string]::IsNullOrEmpty($x)`，或先 `$null -eq $x` 再判空串 —— 本仓所有「可选参数给没给」的分支都按这条写。
- **管道会吃掉退出码**：`node host-half.test.mjs 2>&1 | Select-Object -Last 5` 之后 `$LASTEXITCODE` 反映的不再是 node 的退出码（实测给过假 0）。**取退出码必须无管道**：`$o = node host-half.test.mjs 2>&1; $c = $LASTEXITCODE` —— 本仓「修复前必红 / 修复后全绿」的两次实测一律按这个写法取证。
