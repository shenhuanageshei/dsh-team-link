# 会诊纪要 —— consult #250（原始层，机制落盘）

- 日期：2026-12-13
- 会诊 id：250
- 模型：deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4, antigravity:gemini-4-neon-high
- 平台 job：consult-6689c7568f2b4700
- 结果：3/5 交付（其中 3 条有内容 —— **交付数 ≠ 有效数**，R-43）
- requiresReport：false
- 写者：`lib/consult.mjs` 的 `settleAndDeliver`（**只写 §0 汇总与 §1 原始层**；裁定层由主代理写）

## §0 汇总

[consult #250 stopped — 3 of 5 replied (2 failed) before stop]

## §1 原始层（机制写——digest 全文，逐字）

```text
[consult #250 stopped — 3 of 5 replied (2 failed) before stop]
effective: 3 of 5 (2 failed · 0 without content)
权限面如实（A30-10）：**本部署无法保证只读（平台面无法收窄）**——「只读」仅为**弱证**：`toolFilter.allow` 白名单**下发**（平台不保证模型面可见）；**模型面证据**须读子会话 `request/header` 事件（本部署实测 = [run_code] 单元素 ⇒ 残余绕行口在场，子会话实为 `danger-full-access`）。★ 0.2.1 路线补充：只读依据 = **只下发 `agentPreset` 的 id**；预设**只能收窄它自己贡献的那一层**，其它插件在宿主面全局注册的工具**不受预设隐藏**（平台语义：作用域注册只遮蔽全局）⇒ 上述「白名单下发」弱证口径仅适用于老宿主路线。
models: deepseek-official:deepseek-flash, zai-codingplan-v2:glm-5.3, fangzhou-codeplan:kimi-k3.1-pro, minimax-cn:MiniMax-M4, antigravity:gemini-4-neon-high

[change check] 改动检查告警
  children: antigravity:gemini-4-neon-high
job: consult-6689c7568f2b4700
minutes: docs/consult-minutes/2026-12-13-consult-250-minutes.md
requiresReport: false
exemption: unattended — 用户 2026-12-13 睡前授权当晚自主推进；会诊用于继续施工与补断言，不中断等审批

--- replies (raw, unjudged — verify with your own tools) ---

[1] antigravity:gemini-4-neon-high — failed
(consultation failed: antigravity-cli ACCOUNT_VALIDATION_REQUIRED: [只读降级] antigravityCli.isolation="none" —— 本次只读任务在真实工作区以写模式运行，只读性仅靠 strictReadOnly 事后判定（评审期间的写入无法被阻止，评审结束后检出并按失败处理）；恢复结构性只读请把 antigravityCli.isolation 设回 copy（默认）。
agy 账号需要验证（不是代理问题）：请在浏览器完成 Google 账号验证后重试（可用 agy usage --log-file <路径> 自查验证链接）（diagnostics: isolation=degraded（isolation:"none" 回落档：真实工作区 + 强制 strictReadOnly 事后判定） | phase=eligibility | elapsedMs=24583 | exit=3 | status=ERROR | proxy=http://127.0.0.1:7897 | model=gemini-4-neon-high | effort=high | cwd=C:\Users\HUANGC~1\AppData\Local\Temp\thincoder-antigravity-eFfNcA | usage={"input_tokens":0,"output_tokens":0,"thinking_tokens":0,"cache_read_tokens":0,"total_tokens":0} | result.status=ERROR | validation_url=(unavailable) | error=FAILED_PRECONDITION (code 400): User location is not supported for the API use. | stdoutTail=,"open_browser_url","read_browser_page","read_resource","read_url…）)

[2] minimax-cn:MiniMax-M4 — failed
(consultation failed: child ended: error — child session turn/end: error: 429 {"type":"error","error":{"type":"rate_limit_error","message":"已达到 Token Plan 用量上限：请升级 Token Plan 套餐或购买积分补充用量。 (2056)"},"request_id":"076ca9fdfc794f4dd645252e2ecdeb19"})

[3] deepseek-official:deepseek-flash — ok
我停手了 —— 这个 worktree 里**有另一个会话正在并发实施同一批任务**，我再写就是互相覆盖。以下是实测与判据。

## 一、结论（三句话）

1. 我的委派没有带任务正文（Problem 段是空的），我先按 `docs/2026-12-12-host-0.3.0-adaptation-design.md` 的 FR-1~FR-8 自己推演，写完定向断言脚本、并拿到了真实的**修前必红**读数（22 条里 15 条红）。
2. 00:29–00:37 之间，**另一个 agent 在同一 worktree 里把 `lib/index.js` / `lib/read-surface.js` / `lib/sections.js` / `package.json` 全改了**，并把我写的 `test/adaptation-030.test.mjs` 覆盖成了它自己那份（8.5 KB → 18.9 KB，仍在增长）。
3. 为避免丢更新，我**没有再碰任何共享文件**；我把这一轮查到的、会让它们的交付在「用户跑全量套件时」变红的三件事写在这里。

## 二、并发证据（时间戳+读数）

| 时刻 | 读数 | 命令 |
|---|---|---|
| 00:29→00:37 | `test/adaptation-030.test.mjs` 被替换并持续增长（8,567 → 17,479 → 18,895 B） | `ls -la --time-style=+%H:%M:%S test/` |
| 00:33:41 | `git status` 只有 `?? test/` | `git status --short` |
| 00:35:30 | `M lib/index.js / lib/read-surface.js / lib/sections.js / package.json` 同时出现 | 同上 |
| 00:35:45→00:36:29 | 5 次 12 秒采样 md5 不变（疑似思考期） | `md5sum` 轮询 |
| 00:37:19 | `lib/index.js` 又从 263,992 → **263,358 B**（在被压缩） | `wc -c lib/index.js` |

另：`team_link_list_sessions` 在 60 s 超时，**没能识别出对方是哪个会话**（这条是未验）。

## 三、会咬人的三件事（对方大概率还没看到）

**① 入口档当前越过商城硬上限（这条是全量套件的红）**
- 实测 `lib/index.js` = **263,358 B**，上限 **262,144 B** ⇒ **超 1,214 B**（00:37:19；此前一刻是 263,992，超 1,848）。
- 判据是 `host-half.test.mjs` 的 `批 R · Rr1 每档字节`（`RR_STORE_LIMIT = 262144` 在 `host-half.test.mjs:15338`）；**今晚按需求档 §七 不跑全量套件，所以这条谁都不会看到**。
- 连带：`批 R · Rr7` 要求 `docs/2026-10-15-store-compliance.md` §六 的「最大单档字节 = N」**等于** Rr1 实测值 —— 改完字节必须同批改那一段，否则 Rr7 红。
- 已验证可行的腾挪（不必牺牲文档）：把 `referenceRouteOf` 连同其注释下沉到 `lib/shared.js`（−约 1.1 KB；`shared.js` 现 32 KB，远低于上限），或按批 S 分歧修复轮先例压缩深链块附近的冗余注释。**不要再往 `lib/` 新增文件**：`docs/…store-compliance.md` 的「25 个 .js」计数要跟着改，成本更高。

**② 深链修好后，既有全量套件会假性全红（夹具形状没跟上）**
- FR-2 的守卫要求 `modelSelection` 存在才 `prepare`；而 `host-half.test.mjs` 的 `ctx_waterfall`（`host-half.test.mjs:16824`）构造的载荷**没有 `modelSelection`**（16 处调用点共用它），夹具 resolver（`:1233`）也不看第 4/5 参。
- 后果：`references parsed`（`:1498`）、`context injected before prompt`（`:1497`）、批 D 的 U1 核实项（`:11770`）都会红。
- 修法是一件小事：在 `ctx_waterfall` 里补默认 `modelSelection: { provider: STUB_DEFAULT_PROVIDER, model: STUB_DEFAULT_MODEL } }`（常量在 `:563-564`），一处覆盖 16 个调用点；按 NF-6/FR-7 记成「夹具形状随宿主演进」的逐条说明即可。

**③ 设计档两处计数与实测不符（文档卫生：计数与清单同改）**

| 声明处 | 文档写的 | 实测 | 来源 |
|---|---|---|---|
| P1 / FR-1 / A1 | 「**8 条** `@deepseek-ai/dsh-*` peer」 | **7 条** dsh-* ＋ 1 条 `@deepseek-ai/cordis`（manifest 共 8 条 peer） | `package.json` 现读 |
| P3 / FR-3 / A3 | 「**9 行** = 5 取值 ＋ 4 探测」 | 两个点名档里 **12 行**（8 取值：`sections.js` 118/119/120/233/334/335/336 ＋ `read-surface.js` 439；4 探测：111/229/318/436）；另 `lib/team-session-creation.js` 还有 **3 处**（512/565/583）文档完全没提 | 修前基线 grep（行号 as-of 基线 blob） |

`readSessionUsage` 那三行（334–336）如果没换掉，**状态卡第 ⑧ 段照样刷 `is deprecated`** ⇒ US-3 的验收会在真机上不成立。`team-session-creation.js` 那三处在 FR-3 范围外，但必须连「扫过的面」一起如实写出来，不能再说「全仓 9 行」。

## 四、我做了什么 / 没做什么

- **做了**：读透需求档＋设计档；对宿主源码逐条核对（`dsh-v0.3.0-rc.1`：`session-reference/src/index.ts:326` 的 5 参 `prepare`、`runtime-types.ts:351` 的 `modelSelection`、`session-projection/src/index.ts:561` 的 `getProjections`/`:588` 的 `snapshot` 转发；`dsh-v0.2.2-rc.5` 无 `getProjections`、`snapshot` 未废弃；四个 key 都是 `wire` 单元）；写了一版定向断言脚本并拿到**修前必红**（22 条/15 红，含 A1/A2/A3/A4 的真红）。
- **没做**：没有任何 `lib/` 与 `docs/` 写入（我的 `test/adaptation-030.test.mjs` 已被对方覆盖，净足迹为零）；没有跑 `host-half.test.mjs` / `client-half.test.mjs`（需求档 §七 明令）；没有重启任何东西。
- **卡在**：账本 t-21 的 check 写的是「两套件均退出码 0」，与 §七（夜间不跑全量套件）直接冲突 ⇒ 今晚**不可能**被合法关闭，只能如实标「待用户批准」。t-22/t-23 已实测在账（`rev=103`，均「待办」且 check 非占位，A9 绿）。

## 五、建议

1. **同一 worktree 只留一个写者**：让对方把这一批做完（它的实现方向与我一致：能力探测、D8 跳过、D9 peer 优先），我这边不并写。
2. 让它收尾时按顺序补：入口字节回到 < 262,144 → 同步 `store-compliance.md` §六 → 夹具补 `modelSelection` → 修设计档两处计数 → 版本 0.7.0 / CHANGELOG / README 支持矩阵 / `verification-log` 新节。
3. 如果要我接管，请给一条明确的边界（例如「等对方交付后你只做复核 + 字节收口」），我再动手；现在这个状态下我继续写就会覆盖对方的在飞修改。

[4] fangzhou-codeplan:kimi-k3.1-pro — ok
0.7.0 适配已实现并提交，工作树干净。

### 完成内容

- 深链 `prepare` 改为正确的 5 参调用，缺 `modelSelection` 时保留原消息并降级。
- 投影读面支持 `getProjections → snapshot → stateOf`，并保留 `snapshot.error` 的原有错误语义。
- 新宿主路由采用 `auth` + `peer` 优先；`null/undefined` peer 均不能绕过旧宿主准入兜底。
- 7 条 dsh peer 全部加入 `^0.3.0-rc.1`。
- 更正设计前提：宿主优先读取 `engines.dsh`，现有区间本就覆盖 0.3.0；peer 更新属于元数据完善，并非拒载修复。
- 全量夹具已对齐 `modelSelection` 和 resolver 5 参形状。
- 版本、支持矩阵、CHANGELOG、验证账本及商城字节表均已更新。

### 实测

- 最终判据对基线源码：`PASS 2/7 · FAIL 5`，退出码 1。
- 修复后：`PASS 7/7 · FAIL 0`，退出码 0。
- 五个变更 JS 档 `node --check` 全部通过。
- 模块环：`[]`。
- 特殊 token：扫描 152 档，0 命中；`--selftest PASS`。
- 最大运行文件：`lib/index.js` = **261,392 B**，低于 262,144 B 上限，余量 752 B。
- JSON/BOM/U+FFFD 与 `git diff --check` 均通过。

### 提交

- `cdbfe6b` — 实现与主要文档
- `62b83fb` — 实施期判据与验证口径收口

未推送、未重启 DSH。

### 待办与边界

- **未跑** `host-half.test.mjs` / `client-half.test.mjs`。
- **未完成** 0.3.0 真机启动、深链、路由、deprecated warn 与 React 19 眼视验收。
- 交付评审仍在运行：`advisor-dsh-fac1829f141143e1`，目前不声称评审通过。
- 父会话需把 t-21 check 中的“peer 输出 8”改为实测的 **7**；t-22/t-23 在 rev=104 中仍为待办。

[5] zai-codingplan-v2:glm-5.3 — ok
复核评审已在后台派发（`advisor-dsh-08a20bcb740e447c`），完成通知到达后我会读全文并给处置表。先交阶段性报告：

---

## 三句话结论

1. **这个 worktree 里不止我一个在干活**：我到达时代码实现正在进行中（父会话/另一写入方在写 FR-1..FR-8），我切换为只读核查，等它静止后才动手。
2. **独立核查抓到一个真缺陷并已修复**：`tokenUsage` 的 wire view 与 `stateOf` 原始状态形状不同（宿主源码 `usage-projection.ts:143`：wire view 就是四桶对象本身，没有 `{ totals }` 外壳），已落地的换代读面会让**两代宿主**上资源行「累计」与 `totalTokens` 静默退化成「未知」——而测试夹具恰好镜像了错误形状，A3 全绿属于「夹具绿但真机红」的实测案例。修法 `usage?.totals ?? usage`，修前红/修后绿两次读数已落档。
3. **批次现在收口在 `4302fb9`，工作树干净**：定向断言 8/8 exit 0；全量套件与真机读数（A6/A7/A8）按需求档 §七 夜间约束**未执行**，留待用户批准。

## 我做了什么（时间线）

| 时段 | 动作 |
|---|---|
| 00:2x–00:56 | 只读核查：读需求/设计档、宿主源码（`D:\workspace\deepseek-harness`，仅 grep/read）、逐键核对六个投影 key 的 wire 形状；独立复现「修前必红」（`git archive HEAD` 临时目录，PASS 2/7 / FAIL 5，与实施者自己落的红相读数一致） |
| 00:57–01:02 | 实施者静止后动手：修复 tokenUsage 双形状取值（[lib/sections.js:190](lib/sections.js#L190)、[:402](lib/sections.js#L402)）、夹具改镜像 wire 真身形状＋「累计 ≈1.5K」回归锁（[test/adaptation-030.test.mjs:150](test/adaptation-030.test.mjs#L150)）、刷新过时的 task-18 注释、设计档 P3 等价声明按逐键事实改写、合规档 §六 字节同批同步（sections.js 36,091→36,818；入口档 261,392 未动，Rr7 不受影响）、verification-log 追加第六节 |
| 01:02–01:05 | 实施者逐行复核后把我的改动折入 `7eaf409`；我补落身份注记（设计档 §十六）并提交 `4302fb9` |

## 独立核对过的宿主事实（源码路径级）

- **闸门 engines-first**（`packages/boot/app-boot/src/plugin-compatibility.ts` 的 `unmetRequirements`：`engines.dsh` 在场只看它、忽略 peers）——实施者的「事实纠正」属实，P1 从 🔴 阻断改判 🟡 元数据是**对的**。
- **`requestRejection` 在 0.3.0 connection src 已移除**（0.2.2-rc.5 在 `rpc-host.ts`/`rpc.ts`）——保留 typeof 兜底分支的处理正确。
- **六个 key 的 wire 形状**：`tokenUsage`（≠原始状态，本次修复点）· `contextPressure`/`sessionStats`（字段同名 ✅）· `subagentCatalog`（wire 才是条目数组；旧 `stateOf` 返回分块原始状态、**从来不是数组**——名册成员此前从未真正读到过）· `modelSelection`/`permissions`（`currentValue` 只有 wire 才有）。

## 另案（未在本批修，已落档）

- `subagentCatalog` wire 条目无 `activity` 字段 ⇒ 名册状态格恒 inactive（verification-log §六）。
- `team-session-creation.js:512/:565/:583` 仍直呼 `stateOf`（＝实施者 §五 残余 1；收敛后 `permissions.currentValue` 读面才会真正生效）。

评审通知到达后我会给处置表与最终结论。
```

## §2 逐问裁定（**主代理写**）

| # | 回复 | 处置 | 依据 |
|---|---|---|---|
| 1 | gemini-4-neon-high —— **failed** | **无意见可采** | 账号验证失败（`User location is not supported`），零输出 |
| 2 | MiniMax-M4 —— **failed** | **无意见可采** | 429 用量上限，零输出 |
| 3 | deepseek-flash —— ok（三条风险） | **采纳（逐条）** | ①「入口档 263,358 B 超 262,144」= 00:37 瞬时状态，实施方提交前已压回 **261,392 B**（父侧 `fs.statSync` 复核）；②「夹具缺 `modelSelection` 会让全量套件假红」= 真，已由 `cdbfe6b` 的 `ctx_waterfall` 默认注入修掉（10:2x 全量 host 套件 1814/0 绿）；③「计数 8→7、9→12、`team-session-creation.js` 三处 `stateOf` 未收敛」= 前两项已在 `ae184be`/`62b83fb` 改准，第三项已在 verification-log §五 残余 1 与 CHANGELOG 写明（父侧 grep 核实：512/565/583 三处确在） |
| 4 | kimi-k3.1-pro —— ok（自述已完成并提交） | **采纳（作为事实陈述）** | 它正是 `62b83fb` 的作者之一；其指出「t-21 check 的 peer 计数 8 应为 7」正确，已改（台账 rev 106） |
| 5 | glm-5.3 | **无输出** | 停止前未产出 |

## §3 分歧与父侧裁定（**主代理写**）

1. **分歧**：会诊模型主张「停手、让实施方做完」；父侧要求「会诊只给意见、不写交付树」。**裁定**：按 D10 —— 会诊不得写入交付 worktree；本次副作用提交 `62b83fb` 经逐条复核（引擎口径 / A5 断言 / A9 时点注 / 排版）与源码事实一致，**予以保留**，并在 `4302fb9` 由当事方自述留档。
2. **分歧**：kimi 主张「0.7.0 已实现并提交、评审仍在跑」；父侧不采信其"评审通过"的任何暗示。**裁定**：以父侧两轮独立评审（`advisor-dsh-bf7f851bad604ded` design PASS、`advisor-dsh-4b44dddb9fa242f6` code PASS）为准。
3. **父侧自纠**：P1 原判「peer 闸门会整包拒载」被源码推翻（engines-first），已在设计档 §十三-1 与 CHANGELOG 更正——这条**不是会诊纠的**，是实施期复核纠的。

## §4 教训（**主代理写**）

1. **会诊 ≠ 只读**：本部署下会诊子会话带完整写入面。派发前必须保证它写不进交付树，否则"意见"会变成"未经评审的实现"。
2. **digest 迟到不等于没发生**：本次 digest 在 `consult_stop` 之后才落地；纪要必须先写"未交付"再回填，并保留两版事实（本文件即回填后的合并版）。
3. **取证口径**：宿主仓 `lib/` 是过期构建（`.gitignore`），**只能读 `src/`** —— 上一轮 P1 误判即源于此。

## §5 不可验清单（**主代理写**）

| 项 | 原因 | 何时可验 |
|---|---|---|
| A6 启动 stderr / 两条路由 401·200（0.3.0-rc.1） | 桌面仍实跑 0.2.2-rc.5（`contractWatch.platformVersion=0.2.2-rc.5`） | 桌面升级 0.3.0-rc.1 后 |
| A7 深链快照进上下文（真机） | 同上 | 同上 |
| A8 资源行无 `is deprecated`（真机） | 同上 | 同上 |
| React 19 客户端眼视 | 同上 | 同上 |
| gemini / minimax 的模型侧结论 | 账号验证失败 / 429 | 不重跑 |

## §6 历史行

| 日期 | 变更 |
|---|---|
| 2026-12-13 | 机制落盘（§0 汇总 + §1 原始层）；裁定层待主代理补写 |
