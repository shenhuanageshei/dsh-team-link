// ---------------------------------------------------------------------------
// 读取面域（read-surface）：状态卡 / 列表 / 团队面板的渲染读数 ＋ 两条读路由 —— 批 R（上架合规）第 16 小单
// 从 `lib/index.js` 原样搬出
// ---------------------------------------------------------------------------
// 归属：docs/2026-10-15-store-compliance-design.md §4 D1/D2/D4 · §5 FR-R1 · §6 · §8 Rr1/Rr3/Rr4/Rr8。
// 本档 = 入口原 15 段的读面（38 条声明）：① 读窗口与显示常量（LIST_LIMIT · PREVIEW_SESSIONS ·
// STATUS_TASKS_TAIL_DEFAULT · TASKS_TAIL_DISPLAY_CHARS ＋ forDisplay · 面板「未读」句 · LV_SILENT_MIN ·
// LV_RUN_MIN · 形态与来源字面量）；② §3.1 活性读数（readGoalSignal · verdictOf · buildLivenessSignal ·
// fmtSilence · goalSummary · livenessLine）＋ §4.1 列表读窗（readListReadWindow · listReadTail）；③ 状态卡六段的
// 段体渲染器（probeAgentTeams · sessionFaceLine · teamRoleLines · pendingLines · watchdogRenewField ·
// watchdogLines · tasksDerivedLines · teamDerivedLines · openTenureOf · tenureStartOf）；④ §C1 团队面板载荷
// （panelBadgeOf · modeConclusionLine · buildPanelPayload）；⑤ 两条读路由（admissionRejection ·
// registerReadRoutes）。
// ★ 批 2a（设计档 docs/2026-12-13-panel-activities-design.md §6.2 / D5-B）**非搬运行**的新增：
//   panelInboxView ＋ 4 条形状常量（PANEL_INBOX_MESSAGES / PANEL_INBOX_PREVIEW / PANEL_INBOX_REF_RE /
//   PANEL_CROSS_SESSION_BANNER_PREFIX）与 4 条本地渲染助手（panelContentText / panelCrossSessionBody /
//   panelInboxOpening / panelShortStamp）—— 它们**不在**上面那 38 条搬迁声明里（那 38 条仍是逐字节等价面）。
//   **Stage 3**（同档 §6.2 的「结构化行契约（D6 裁决 A）」）再加一条 `PANEL_TASKS_ROWS_WINDOW` 与
//   四组**加性**结构化行（`teams.roles` / `pending.rows` / `watchdogs.rows` / `tasksTail.rows`）：键集只增
//   不改、既有 `lines` / `derived` 一个字节不动、来源全是本轮已在手的内存结构 ⇒ 零额外 IO（不读第二遍
//   文件、不读会话面）。四组的**构造**住在模块级 helper `panelStructuredRows`（**不在** `buildPanelPayload`
//   体内）：后者的体内字节受 W9 的**字符串近似锁**约束（`host-half` 只禁止它出现 `sweep` / `expire`
//   两个子串，而 `expiresAt` 是 §6.2 的字段名、逐字不可改）⇒ 构造搬出去，调用体只剩一次赋值。
// 字节读数**不写死在这里**（会随批漂移）：以 docs/2026-10-15-store-compliance.md §六 的逐档表为准
// （as-of 2026-12-08 = 65,202 字节工作树，仍远低于 262,144 上限）。机检口径：本档正文按声明行
// 去掉 `export ` 前缀后与入口原位置逐字节相等（EOL 归一），且该段在入口里**零次**。
// 不是本档（下一小单）：createPolicyStore 核心 · /team_session 命令文法 / 计划 / 对话框族 · 换届工具与自动交班 ·
// 交接文档与自建继任者族（另受 host-half.test.mjs 四条**只读 lib/index.js** 的行模板锁约束：rotationFactRows /
// provisionalGuidance / HANDOFF_HARD_SECTIONS / handoffDeliveryMessage 必须留在入口）· 建队命令与回执 · 删团队与
// 名册镜像 · 恢复工具注册族。
// 依赖方向（Rr4，本单不新增环）：不导入入口（ESM 环 = 实跑 TDZ）；出边 = 四条相对导入（./shared.js · ./ledger.js ·
// ./rotation.js · ./messaging.js，逐名见下面的 import）＋ 装配缝 2 条（PLUGIN_LABEL ＋ 被钉的 agentStateLabel 由
// `wireReadSurface(extras)` 求值时一次性绑定到同名 `let` —— 绑定与搬迁前逐个同一 ⇒ 行为逐字不变）。
// 本档的**宿主导入恰一条**：`node:fs/promises`（D7 的写路由要往 decisions.md 追加一行 —— appendFile / mkdir）。
// 它是白名单 `HOST_IMPORTS` 里**既有**的那一个说明符（入口 lib/index.js 一直在用）⇒ Rr3 的 8 条集合读数一字不变；
// 0.6.3 当时删掉的那条 `import { open } …` 确实是零引用，与这一条不同（这条有真实调用点，见 appendAlertingDecision）。
// 被钉符号（9 个：writePolicyFileAtomic / renameThroughSeam / POLICY_FILE_SCHEMA / WATCHDOG_DIGEST_DEBOUNCE_MS /
// TICKABLE_VERDICTS / agentStateLabel / writerGate / relayUserMessage / buildTeamSessionCreateOptions）一个都没搬，
// 九个仍逐字节住在入口；其中只有 agentStateLabel 是本档可执行代码的依赖（只注入不搬），其余 8 个在本档零次。
// 搬运纪律（D4）：新增的只有本段档头 / 4 条相对导入 / 装配缝 / 38 条声明行上的 `export ` 前缀，其余一个字符都没动。
// ---------------------------------------------------------------------------

import { appendFile, mkdir } from "node:fs/promises";

import { TASKS_PROJECTION_SCAN, blackboardAuthor, blackboardHash, blackboardLines, blackboardPaths, decisionRow, deriveTasksView, lastDecisionSeq, parseTasksRow, readBlackboardFile, renderTaskView } from "./ledger.js";
import { fileSafeSessionId, jsonExportText, renderSessionMarkdown, titleOf } from "./messaging.js";
import { isExpiredProvisionalPair } from "./rotation.js";
import { hasProjectionReads, projectionValue } from "./sections.js";
import { describeError, maskToken, preview, readStamp, wellFormed } from "./shared.js";

// ---------------------------------------------------------------------------
// 装配缝 · `wireReadSurface(extras)`（先例：`lib/forensics.js` 的 `wireForensics()`）
// ---------------------------------------------------------------------------
// 前置：入口在模块求值时调用一次（lib/index.js 模块尾部，紧挨 `wireTeamSessionCreation(…)`），给出的 2 个键与
// 被注入的绑定同名同值。后置：本档的同名模块级 `let` 全部绑定到入口那一份真实现。为什么不是 import：入口 → 域档
// 会成环（见档头「依赖方向」）。为什么是一次性绑定而不是每次调用现取：绑定之后被搬函数体内的裸名逐字节保留
// （只在函数体外加了这一个缝），D4 的逐字节等价可以直接机检。
// ---------------------------------------------------------------------------
let PLUGIN_LABEL, agentStateLabel;

/** 入口侧出口的一次性绑定（见本节档头的前置 / 后置）。 */
export function wireReadSurface(extras) {
	({ PLUGIN_LABEL, agentStateLabel } = extras);
}

/** Cap on sessions rendered by the list tool. */
export const LIST_LIMIT = 50;
/** Cap on sessions given a surface read — the topic/activity digest AND the §3.1
 * liveness signal both fold the same surface. One cold log costs a zstd
 * decompression plus a surface projection, so the list tool reads a bounded
 * window and the rows past it say so instead of showing a verdict computed from
 * nothing (see {@link LV_WINDOW_NOTE}). */
export const PREVIEW_SESSIONS = 12;

/** §4.2（可观测批 A）the status card's own bounds. 活性半边照旧守
 * PREVIEW_SESSIONS 那条预算（同一个读窗、同一种标注，U7 断言 ≤12）；台账尾是另一种
 * 成本（每团队一次文件读）与另一个问题（「最后几条」），所以有它自己的界 —— 默认 5、
 * 上限 20，**超出即拒绝**（不是静默截断：状态卡是要一屏的，静默截断会让它悄悄变成十屏）。 */
export const STATUS_TASKS_TAIL_DEFAULT = 5;

/** ★ 批 2a · Stage 3（设计档 §6.2 的 D6 裁决 A 表最后一行）：面板载荷 `tasksTail.rows` 的**窗口** ——
 * **每队末 20 条解析行**。为什么是 20 而不是上面那个 5：
 *   · `STATUS_TASKS_TAIL_DEFAULT = 5` 是**状态卡一屏**的显示窗（它给的是「最后几条」，是给人读的一屏）；
 *   · 这一段是给**客户端映射**用的结构化输入（「分配给我」要判该任务号的**最后一条主张**的 author），
 *     窗口太窄会让「我 5 条之前接管、之后没有新行」的任务读不到；
 *   · 20 与 `team_link_team_read` 的台账窗口（`lib/ledger.js` 的 TASKS_WINDOW = 20，同值不同域）
 *     取同一个量级，但**不复用**那个常量：两个窗口属于两个读面，一个动不能带另一个动。
 * 上限是**硬界**：它只决定 `rows` 的长度，不改 `lines`（后者仍按 STATUS_TASKS_TAIL_DEFAULT 渲染）。 */
export const PANEL_TASKS_ROWS_WINDOW = 20;

/** §4.2 台账尾（**行**）的**显示**截断宽度，单位是**码点**（批 F · FR-4）。
 *
 * 为什么需要它：批 F·甲把单行的写入上限从 500 提到 2000（{@link BLACKBOARD_LINE_LIMIT}），
 * 而黑板行会被**两处显示面**渲染出来（状态卡第 ⑥ 段 与 客户端团队面板的 `tasksTail`）——
 * 上限提高 4 倍，这两处最长的行也跟着长 4 倍。**只对显示做截断**：盘上的文件与
 * `team_link_team_read` 的返回**一字不动**（读面保真优先，U5 钉死这一点）。
 * 两处显示面**共用**这一个常量与 {@link forDisplay}（「一处事实一处渲染」）。
 *
 * ★ 按**码点**截断（`[...s]`），**不得**用 `s.length` / `s.slice` —— 后者会把代理对切成
 *   两半，与本仓「astral 切点无半截代理项」的既有红线相抵（与批 E 的 `repairSurrogates`
 *   同源，见 `docs/verification-log.md` 的批 E 宿主回执节）。 */
export const TASKS_TAIL_DISPLAY_CHARS = 300;
/** §4.2 台账行的**显示**形态（批 F · FR-4）。前置：`line` 是盘上的**原始行**（可能很长）。
 *  后置：**只影响显示** —— 盘上文件与 `team_link_team_read` 的返回一字不动；未超宽时
 *  **逐字节**返回入参（`===`，不是「看起来一样」）。
 *  ★ 截断标记点名全文的出处（`team_link_team_read`），否则读者会以为黑板里就存了这么点。 */
export function forDisplay(line) {
	const s = String(line);
	const points = [...s];
	return points.length <= TASKS_TAIL_DISPLAY_CHARS
		? s
		: `${points.slice(0, TASKS_TAIL_DISPLAY_CHARS).join("")}…（已截断，全文见 team_link_team_read）`;
}

/** §C1（客户端面批）团队面板的「未读」句：同一条纪律的**第三个**说话人 —— 面板既不是列表
 * 工具也不是状态卡，它得点名**自己**的窗口（借用别人才是那条纪律要禁的）。
 *
 * 评审修复轮 🔵#3：面板能**翻页**（`offset=k`），所以这句话必须跟着页走 —— 写死「前 12 行」
 * 在第二页上就是一句与实况相反的降级句（那一页读的是 13–24 行）。第一页字节不变，分页那一页
 * 由 {@link panelWindowNote} 换成点名**本次这一页**的措辞。 */
export const PANEL_LV_WINDOW_NOTE = `未读（本面板只读了前 ${PREVIEW_SESSIONS} 行）—— 本行未读取会话日志：verdict / 静默时长 / goal 均未判定（代理状态见上面那一行）。`;
/** §C1 评审修复轮 🔵#3：分页那一页的同一句话 —— 点名**本次这一页**（从第 offset+1 行起），
 * 不再自称「前 12 行」。offset 为 0 / 缺省时逐字复用 {@link PANEL_LV_WINDOW_NOTE}（第一页
 * 的字节一个都不动：客户端夹具与被断言过的旧读数都停在那一句上）。 */
export function panelWindowNote(offset) {
	const start = (typeof offset === "number" && Number.isInteger(offset) && offset > 0 ? offset : 0) + 1;
	if (start === 1) return PANEL_LV_WINDOW_NOTE;
	return `未读（本面板本次只读了 ${PREVIEW_SESSIONS} 行，从第 ${start} 行起）—— 本行未读取会话日志：verdict / 静默时长 / goal 均未判定（代理状态见上面那一行）。`;
}
/** §C1 只读团队面板路由的路径（与导出路由同一道栅栏；**一处**声明，路由注册与测试共用）。 */
export const PANEL_ROUTE_PATH = "/team-link/panel";
/** ★ 批 2a（设计档 docs/2026-12-13-panel-activities-design.md §6.2 · 用户裁决 D5-B）：面板载荷的
 * **收件段**（inbox）。三件事实写死在这里，客户端与夹具都只认这一份：
 *
 *  ① **窗口 = 调用方自己的最近 20 条消息** —— 与 team_link_team_read 的收件视图**同一个界**
 *     （lib/roster-write.js 的 TASK_INBOX_MESSAGES = 20）。为什么这里不 import 它：
 *     roster-write.js 已经从本档 import（PREVIEW_SESSIONS / tenureStartOf），反向 import
 *     会成环（本仓 Rr4 的红线，实测 ESM 环 = TDZ）。所以窗口/预览/正则/横幅前缀这四条
 *     **逐字重述**一份，并由 host-half.test.mjs 的「同源对照」断言把两处的读数钉在一起
 *     （同一份会话面 ⇒ 面板的每一行都逐字出现在 team_read 的收件视图里）。
 *  ② **「尚无后续反应」= 该时刻之后没有任何 assistant 事件** —— 与派生回执
 *     （renderReceiptRow 的 after.length === 0 分支）同一条判据。
 *  ③ **只取入站消息**（user/message）：§6.3 要的是「**定向发给我**」的未处理项，我自己发出的
 *     assistant 消息不是发给我的（team_read 的收件视图两种都列，面板这一侧按 §6.3 收窄）。
 */
export const PANEL_INBOX_MESSAGES = 20;
/** 每条预览的**显示**宽度（码点）—— 与 TASK_INBOX_PREVIEW 同一个界（截断必标注）。 */
export const PANEL_INBOX_PREVIEW = 80;
/** §2.2 的映射约定 meta.ref = t-<序号>（与 TASK_REF_RE 逐字同形：只认 t-<数字>）。 */
export const PANEL_INBOX_REF_RE = /ref=(t-\d+)/u;
/** 跨会话消息正文的 banner 首行前缀（与 CROSS_SESSION_BANNER_PREFIX 逐字同一串）：
 *  banner 自己的 ref= 已经用于归组，收件段显示 banner **之后**的正文。 */
export const PANEL_CROSS_SESSION_BANNER_PREFIX = "📨 [跨会话消息";
/** §C1 面板载荷的缺数说法（R4 的段级出口）：`present:false` + 这一句。 */
export const PANEL_NO_SESSION_IDENTITY = "本次请求没有会话身份（?session=<id> 缺席）：面板不知道「当前工作区」是哪一个，会话面/读窗段不可读（不猜、不冒充）";

/** Liveness thresholds in minutes (§3.1): idle silence past `LV_SILENT_MIN` is
 * the P1 symptom ("双端都在等"), and a running turn past `LV_RUN_MIN` is
 * reported as long-running rather than healthy. */
export const LV_SILENT_MIN = 10;
export const LV_RUN_MIN = 30;

export const TEAM_MODE_AGENT_TEAM = "agent-team";

/** §4.3(4) 的那句**结论**（父档 :67）：agent-team 档不是「另一种平等的形态」。 */
export const TEAM_MODE_CONCLUSION = "结论：agent-team 档应叫「单会话兜底档」，不是「另一种平等的形态」—— 多会话不可用时才切，切过去就等于放弃跨会话的全部能力。";

export const WATCHDOG_ORIGIN_AUTO = "auto";

/**
 * Goal signal for one session — the strongest liveness fact available. The
 * `goals` service is resolved at runtime with `ctx.get("goals")` (§3.1
 * implementation note: the goal-round driver injects it, so it is a plain
 * service call and needs no log parsing), and its absence is a supported
 * degradation: the whole plugin keeps working with `goal: null` shown as `?`
 * instead of failing to start (red line §5.3).
 *
 * @returns `null` when the service is unavailable (degraded), otherwise the
 *   normalized goal signal — phase `"none"` when the session has no current
 *   goal, or when no live agent exists to ask about (the agent face already
 *   reports `dead` for that case).
 */
export function readGoalSignal(ctx, sessionId, agent) {
	const goals = ctx.get?.("goals");
	if (goals === undefined || goals === null || typeof goals.get !== "function") return null;
	const none = { phase: "none", activation: "?", rounds: "-", blockedReason: null };
	if (agent === undefined) return none;
	try {
		const view = goals.get(agent);
		if (view === undefined || view === null) return none;
		const rounds = `${Number.isFinite(view.roundsStarted) ? view.roundsStarted : "?"}/${Number.isFinite(view.maxGoalRounds) ? view.maxGoalRounds : "?"}`;
		const reason = view.blockedReason === undefined || view.blockedReason === null
			? null
			: `${view.blockedReason.code}: ${view.blockedReason.message}`;
		return {
			phase: typeof view.phase === "string" && view.phase !== "" ? view.phase : "none",
			activation: view.activation === "armed" || view.activation === "disarmed" ? view.activation : "?",
			rounds,
			blockedReason: typeof reason === "string" ? wellFormed(reason) : null,
		};
	} catch {
		// A goal read that throws (not live, projection failure) is not a reason to
		// lose the session's other signals — the goal face degrades to "unknown".
		return none;
	}
}

/**
 * The §3.1 verdict: five states, and the four-state tick policy of §3.7 in one
 * place.
 *
 * - `dead` — no live agent (A4: nothing can wake it, the signal face says so);
 * - `long-running` — a live turn that has been running longer than `runMin`;
 * - `goal-disarmed` — idle with an active-but-disarmed goal: the root-cause
 *   silent state (V5, activation is deliberately not persisted), which must be
 *   reported immediately instead of waiting for the silence threshold;
 * - `silent-idle` — idle, no goal, and no activity for longer than `silentMin`
 *   (the P1 scenario);
 * - `ok` — everything else, including paused/blocked/complete goals: those are
 *   silence somebody already explained (waiting on a human), so they are shown,
 *   never alarmed on.
 *
 * @param signal - a {@link buildLivenessSignal} result.
 * @param cfg - `now` plus the two minute thresholds (defaults §3.1).
 */
export function verdictOf(signal, cfg = {}) {
	const now = typeof cfg.now === "number" ? cfg.now : Date.now();
	const silentMin = typeof cfg.silentMin === "number" ? cfg.silentMin : LV_SILENT_MIN;
	const runMin = typeof cfg.runMin === "number" ? cfg.runMin : LV_RUN_MIN;
	if (signal.agent === "not-live") return "dead";
	if (signal.agent === "running") {
		if (typeof signal.turnStartedAt === "number" && now - signal.turnStartedAt > runMin * 60000) return "long-running";
		return "ok";
	}
	const goal = signal.goal;
	if (goal !== null && goal !== undefined) {
		if (goal.phase === "active" && goal.activation === "armed") return "ok";
		if (goal.phase === "active" && goal.activation === "disarmed") return "goal-disarmed";
		if (goal.phase === "paused" || goal.phase === "blocked" || goal.phase === "complete") return "ok";
	}
	if (signal.silenceMs > silentMin * 60000) return "silent-idle";
	return "ok";
}

/**
 * Read one session's liveness signal (§3.1). Never throws and never costs more
 * than the surface the caller already read: the agent comes from the registry,
 * the timestamps from the session surface, the goal from the optional service.
 *
 * `silenceMs` is 0 when neither timestamp is readable (no evidence of silence
 * is not evidence of liveness, but an unknown reading must not fire alarms), and
 * the renderer shows that case as `?`.
 */
export function buildLivenessSignal(ctx, sessionId, options = {}) {
	const now = typeof options.now === "number" ? options.now : Date.now();
	const agent = options.agent !== undefined ? options.agent : ctx.agents.get(sessionId);
	const agentState = agent === undefined ? "not-live" : agent.status === "running" ? "running" : "idle";
	let lastAssistantAt = null;
	let lastInboundAt = null;
	let turnStartedAt = null;
	const events = Array.isArray(options.surface?.events) ? options.surface.events : [];
	for (const event of events) {
		const time = typeof event?.time === "number" ? event.time : undefined;
		if (time === undefined) continue;
		if (event.type === "assistant/message") lastAssistantAt = time;
		else if (event.type === "user/message") lastInboundAt = time;
		else if (event.type === "turn/start") turnStartedAt = time;
	}
	const lastActivity = Math.max(lastAssistantAt ?? Number.NEGATIVE_INFINITY, lastInboundAt ?? Number.NEGATIVE_INFINITY);
	const signal = {
		agent: agentState,
		lastAssistantAt,
		lastInboundAt,
		turnStartedAt,
		goal: readGoalSignal(ctx, sessionId, agent),
		silenceMs: Number.isFinite(lastActivity) ? Math.max(0, now - lastActivity) : 0,
		verdict: "ok",
	};
	signal.verdict = verdictOf(signal, { now, silentMin: options.silentMin, runMin: options.runMin });
	return signal;
}

/** A silence duration in minutes, one decimal — display and tick-body unit. */
export function fmtSilence(ms) {
	return `${(ms / 60000).toFixed(1)}min`;
}

/** One-line goal summary for the signal face; `?` means the goal service is absent. */
export function goalSummary(goal) {
	if (goal === null || goal === undefined) return "?";
	if (goal.phase === "none") return "none";
	const blocked = goal.blockedReason === null ? "" : ` blocked=${goal.blockedReason}`;
	return `${goal.phase}/${goal.activation}(${goal.rounds})${blocked}`;
}

/** The per-row liveness signal line of `team_link_list_sessions`. */
export function livenessLine(signal) {
	const agent = signal.agent === "running" ? "运行中" : signal.agent === "idle" ? "空闲" : "未运行";
	const silence = signal.lastAssistantAt === null && signal.lastInboundAt === null
		? "静默 ?"
		: `静默 ${fmtSilence(signal.silenceMs)}`;
	const parts = [`verdict=${signal.verdict}`, `代理=${agent}`, `goal=${goalSummary(signal.goal)}`, silence];
	if (signal.agent === "running" && signal.turnStartedAt !== null) parts.push(`回合始于 ${readStamp(signal.turnStartedAt)}`);
	if (signal.lastAssistantAt !== null) parts.push(`末条助手 ${readStamp(signal.lastAssistantAt)}`);
	if (signal.lastInboundAt !== null) parts.push(`末条入站 ${readStamp(signal.lastInboundAt)}`);
	return parts.join(" · ");
}

/**
 * §4.1（可观测批 A）the list tool's read window, read from the caller's
 * arguments. Returns either `{ error }` — in which case the caller must refuse
 * BEFORE any session log is touched, so the refusal costs ZERO surface reads — or
 * the window itself: `{ mode, records, ids }` plus the readings the tail needs.
 *
 * The three paths are §4.1's, and `ids` (not a positional index) is what the row
 * renderer tests: with `readIds` the read rows are no longer a prefix of the
 * listing, so "index < window length" would label exactly the wrong rows unread.
 *
 * Boundaries are all refusals, never silent cuts (§4.1 / N2): more names than the
 * window, a name that is not in THIS listing, a non-integer or out-of-range
 * `offset`, and the two controls together. Duplicate names are de-duplicated
 * BEFORE they are counted, and a name already inside the default window simply
 * occupies its slot instead of being read twice (§4.1 边界).
 */
export function readListReadWindow(args, shown) {
	const byId = new Map(shown.map((record) => [record.header.id, record]));
	const ids = new Set();
	const finish = (mode, records, extra = {}) => {
		for (const record of records) ids.add(record.header.id);
		return { mode, records, ids, ...extra };
	};
	const wantsNames = args.readIds !== undefined && args.readIds !== null;
	const wantsOffset = args.offset !== undefined && args.offset !== null;
	if (wantsNames && wantsOffset) {
		return { error: "readIds（点名读）与 offset（分页）互斥——一次调用只能用一种读窗控制（两条路径都受同一个成本上限约束）。" };
	}
	if (wantsOffset) {
		const offset = args.offset;
		if (typeof offset !== "number" || !Number.isInteger(offset)) {
			return { error: `offset 必须是整数（收到 ${preview(String(offset), 40)}）。` };
		}
		const max = Math.max(0, shown.length - 1);
		if (offset < 0 || offset > max) {
			return { error: `offset 越界：本次列表共 ${shown.length} 行，有效区间 0..${max}（offset=k 表示从第 k+1 行起读 ${PREVIEW_SESSIONS} 行）。` };
		}
		return finish("offset", shown.slice(offset, offset + PREVIEW_SESSIONS), { offset });
	}
	if (wantsNames) {
		if (!Array.isArray(args.readIds)) return { error: "readIds 必须是会话 id 数组。" };
		const named = [];
		for (const entry of args.readIds) {
			if (typeof entry !== "string" || entry.trim() === "") {
				return { error: `readIds 里有一个不是会话 id 的项（${preview(String(entry), 40)}）——它不属于本次列表。` };
			}
			const id = entry.trim();
			if (!named.includes(id)) named.push(id);
		}
		if (named.length > PREVIEW_SESSIONS) {
			return { error: `readIds 最多 ${PREVIEW_SESSIONS} 个（去重后 ${named.length} 个）——超出即拒绝，本次零读；请分两批点名，或用 offset 分页走完列表。` };
		}
		for (const id of named) {
			if (!byId.has(id)) {
				return { error: `readIds 里的 ${preview(id, 60)} 不属于本次列表（本工作区的会话列表里没有它）——先用 team_link_list_sessions 复制正确的 id。` };
			}
		}
		const namedSet = new Set(named);
		const fill = shown.filter((record) => !namedSet.has(record.header.id)).slice(0, Math.max(0, PREVIEW_SESSIONS - named.length));
		return finish("named", [...named.map((id) => byId.get(id)), ...fill], { named });
	}
	return finish("default", shown.slice(0, PREVIEW_SESSIONS));
}

/**
 * §4.1（可观测批 A）the list tool's TAIL: the unread count plus the two
 * actionable ways to read more. This is the ONLY format addition of the batch
 * (红线 4）——它是**提示不是载荷**，且默认调用也带：读完一页的人不再停在「未读」
 * 这个句号上，而是拿到下一步的确切参数（分页的 offset，或点名的 readIds 骨架）。
 *
 * 行结构与既有行一字不差地留在上面；本函数只追加这一段。样板句与 §4.1 的示例同形
 * （`未读 Y 行（读窗 12/共 X 行）：读第 13–24 行 → offset=12；或点名 → readIds=[…]`），
 * 只是把示例里的占位 id 换成本次**真的**未读的那几个 id —— 提示给的是可复制的参数。
 */
export function listReadTail(read, shown) {
	const unread = shown.filter((record) => !read.ids.has(record.header.id));
	const mode = read.mode === "named"
		? `点名读 ${read.named.length} 个（${read.named.map((id) => preview(id, 60)).join("、")}）+ 默认窗补足`
		: read.mode === "offset"
			? `offset=${read.offset} 起的 ${read.records.length} 行`
			: `默认前 ${read.records.length} 行`;
	const scope = `读窗 ${read.records.length}/共 ${shown.length} 行`;
	const lines = [`读窗：${mode}`];
	if (unread.length === 0) {
		lines.push(`未读 0 行（${scope}）：本次列表已全部读过。`);
		return lines;
	}
	const first = shown.findIndex((record) => !read.ids.has(record.header.id));
	const sample = unread.slice(0, 3).map((record) => `"${record.header.id}"`).join(", ");
	const more = unread.length > 3 ? ", …" : "";
	lines.push(`未读 ${unread.length} 行（${scope}）：读第 ${first + 1}–${first + PREVIEW_SESSIONS} 行 → offset=${first}；或点名 → readIds=[${sample}${more}]`);
	return lines;
}

/** The word for a role whose `current` is the empty seat (deliberate vacancy). */
export const VACANT_LABEL = "vacant";

/**
 * §4.2 的**宿主探测**（只对「切**到** agent-team」这一向）；读面用同一个判据决定名册能不能读。
 *
 * 实测形状（0.6.2 起，核对 DSH 0.2.2-rc.5）：宿主的服务名仍然是 `agentTeams`
 * （`TeamService extends Service` → `super(ctx, 'agentTeams')`），但公开面已经换过：
 * **`tryMembership(agent)` / `listMembers(agent)` 被移除**（0.2.2-rc.1 的源码里还有
 * 31 处命中，rc.5 为 0），取而代之的是 `isEnabled(caller)` / `setEnabled(root, enabled)`
 * ＋ 任务板四法。名册不再由服务提供 —— 它落在 `subagentCatalog` 投影上（每行
 * `{ id, activity, mode, label? }`），见 {@link teamRosterOf}。
 *
 * 于是探测只判三件事：服务在不在、`isEnabled` 在不在、以及**本次调用方所在的会话树
 * 有没有开启团队**（后者只有拿到 agent 才判得了）。
 *
 * 探测不到 ⇒ 调用方（写路径）**拒绝 + 指路 + 零写入**（US3/红线 2）；读路径则如实降级
 * （§4.3(3) 的第二种文案）—— 两条路的处置**不同且不许混用**，所以判据只此一处、
 * 两个调用点各自决定怎么处置。
 */
export function probeAgentTeams(ctx, agent) {
	const service = ctx.get?.("agentTeams");
	// `cause` 是**首行**的判据（D2）：只有服务缺席那一条能说「本部署未提供该投影」，其余四条走中性首行。
	// 文案不再断言「本部署没装载」（D1：本部署的 desktop profile 恰恰装了它）。
	if (service === undefined || service === null) {
		// R1（收尾修复轮）: 这里**只报观测到的现象**，不下因果结论。旧文案断言「本次运行的 profile
		// 没有装载…」是个假阴性来源：cordis 的 ctx.get 只返回**已激活**的 provider（本档 §7 的依据），
		// 一个尚未完成 [Service.init] 的 agentTeams 也会走到这一支，此时「profile 没装载」就是错判。
		// 写成「当前不可见 + 两种可能」：写路径的拒绝照旧刺眼（下一行就是「怎么开」），读路径按 cause
		// 分支如实标注 —— 两条路都不替宿主下结论。
		return { readable: false, available: false, cause: "service-absent", reason: "服务 agentTeams 当前不可见（可能未装载 Agent Teams 组合包 @deepseek-ai/dsh-experimental-agent-team-profile，也可能尚未激活完成 —— 可稍后重试，或核对当前活动 profile 的 dsh.profile.bundles）" };
	}
	// ★ 0.6.2（DSH 0.2.2-rc.5 适配）：形状判据从「两个读方法」换成 `isEnabled`。
	// 旧判据在本宿主上恒为假 —— 那正是 0.6.1 在 rc.5 上把「档位」判成不可读的原因。
	if (typeof service.isEnabled !== "function") {
		return { readable: false, available: false, cause: "shape", reason: "宿主 agentTeams 服务在场，但读面形状不认（缺 isEnabled）" };
	}
	if (agent === undefined || agent === null) {
		return { readable: false, available: true, cause: "no-agent", reason: "本次调用没有会话身份（exec.agent 缺失），而宿主投影以**活动代理本人**为凭据" };
	}
	let enabled;
	try {
		enabled = service.isEnabled(agent) === true;
	} catch (error) {
		return { readable: false, available: true, cause: "read-error", reason: `宿主 agentTeams 投影读取失败（${describeError(error)}）` };
	}
	if (!enabled) {
		return { readable: false, available: true, cause: "non-member", reason: "本次调用方所在的会话树没有开启智能体团队（宿主 isEnabled=false）" };
	}
	try {
		return { readable: true, available: true, cause: null, members: teamRosterOf(ctx, agent) };
	} catch (error) {
		return { readable: false, available: true, cause: "read-error", reason: `宿主 agentTeams 名册读取失败（${describeError(error)}）` };
	}
}

/**
 * 团队名册（0.6.2 起）：行形状统一成 `memberLine` 认的那四个字段
 * `{ id, name, role, status }`。
 *
 * 数据源：运行根的 `subagentCatalog` 投影（行 = `{ id, activity, mode, label? }`；宿主
 * 的 TeamBoard 读面同源）。**范围如实标注**：只列根会话的**直接**子代理 —— 更深层的
 * 后代不在这里冒充成员（要看整棵树用宿主的 `list_agents`）。投影缺席或该单元未注册
 * ⇒ 只给 Lead 那一行，不编造成员。
 *
 * @param ctx - plugin context（`sessionProjections` / `subagents` 都经 `ctx.get` 读）。
 * @param agent - 调用方代理（活体的活动代理）。
 * @returns 归一化后的成员行数组（首行是 Lead，其余是 teammate）。
 */
function teamRosterOf(ctx, agent) {
	const root = rootAgentOf(ctx, agent);
	const session = root === undefined || root === null ? undefined : root.session;
	const members = [];
	if (session === undefined || session === null) return members;
	const rootId = session.header?.id;
	if (typeof rootId === "string" && rootId !== "") {
		members.push({ id: rootId, name: "lead", role: "lead", status: "running" });
	}
	const projections = ctx.get?.("sessionProjections");
	// ★ FR-3（0.3.0 适配）：能力探测 + 换代读面；stateOf 已废弃（设计档 §6.2）。
	if (!hasProjectionReads(projections)) return members;
	let rows;
	try {
		rows = projectionValue(projections, session, "subagentCatalog");
	} catch {
		// 名册这一格读不到不拖垮整个探测：Lead 行已在手，成员行缺席由上层如实渲染。
		return members;
	}
	if (!Array.isArray(rows)) return members;
	for (const row of rows) {
		if (row === null || typeof row !== "object" || typeof row.id !== "string" || row.id === "") continue;
		const name = typeof row.label === "string" && row.label !== ""
			? row.label
			: (typeof row.name === "string" && row.name !== "" ? row.name : row.id);
		members.push({ id: row.id, name, role: "teammate", status: row.activity === "running" ? "running" : "inactive" });
	}
	return members;
}

/** 调用方所在的**运行根**代理（名册的锚点）。`subagents.rootOf` 缺席或抛错时退回调用方
 * 自己 —— 那时名册退化成「调用方 ＋ 它的直接子代理」，仍然如实，不编造一棵树。 */
function rootAgentOf(ctx, agent) {
	const subagents = ctx.get?.("subagents");
	if (typeof subagents?.rootOf === "function") {
		try {
			const root = subagents.rootOf(agent);
			if (root !== undefined && root !== null) return root;
		} catch {
			// 「agent has no active runtime owner」—— 退回调用方自己。
		}
	}
	return agent;
}

/** 状态卡 ④ 与面板会话区**共用**的一行会话面（id / 代理状态 / 创建时间 / provisional 标记）。 */
export function sessionFaceLine(header, state, provisionalCount) {
	const provisionalNote = provisionalCount === 0 ? "" : ` · provisional 配对 ${provisionalCount} 条（换届临时信任：24h 内未批准自动回退）`;
	return `- ${header.id} — ${state} · 创建于 ${new Date(header.createdAt).toLocaleString()}${provisionalNote}`;
}

/** §C1 段①团队与角色的**段体**（状态卡与团队面板共用同一份字节：标题由调用方给，段体只有
 * 这一处渲染 —— 「一处事实一处渲染」）。 */
export function teamRoleLines(shownTeams) {
	const lines = [];
	if (shownTeams.length === 0) {
		lines.push("（无团队：用 team_link_roster action=upsert-team 创建，团队名 [a-z0-9-]+）");
		return lines;
	}
	for (const team of shownTeams) {
		lines.push(`- ${team.name} — workspace=${team.workspace === "" ? "（未捕获）" : team.workspace} · policy.writer=${team.policy.writer} · 角色 ${team.roles.length} 个`);
		for (const entry of team.roles) {
			const last = entry.history.length === 0 ? null : entry.history[entry.history.length - 1];
			// 版本史**末条**：不是整段史（那是 roster get 的活），只给最后一段任期。
			const lastTail = last === null ? "（无）" : "　备注：" + preview(last.note, 120);
			const lastText = last === null
				? "（无）"
				: last.session + " " + readStamp(last.from) + " → " + (last.until === null ? "现任" : readStamp(last.until)) + (last.note === undefined ? "" : lastTail);
			const seat = entry.current === null ? "空缺（" + VACANT_LABEL + "）" : "现任 " + entry.current + "（自 " + readStamp(tenureStartOf(entry, team)) + "）";
			lines.push("    角色 " + entry.role + "：" + seat + " · 版本史末条：" + lastText);
		}
	}
	return lines;
}

/** §C1 段②换届 pending 的**段体**（在飞令牌；token 一律掩码）。 */
export function pendingLines(shownTeams) {
	const lines = [];
	let inFlight = 0;
	for (const team of shownTeams) {
		for (const entry of team.roles) {
			if (entry.pending === null || entry.pending === undefined) continue;
			inFlight += 1;
			const pending = entry.pending;
			const migrated = Array.isArray(pending.migratedPairs) ? pending.migratedPairs.length : 0;
			lines.push("- " + team.name + "/" + entry.role + " → 继任者 " + pending.session + " · token " + maskToken(pending.token) + "（掩码——完整令牌只在 prepare 的一次性返回里给出） · 创建 " + readStamp(pending.createdAt) + " · 到期 " + readStamp(pending.expiresAt) + " · 绑定 team=" + pending.team + " role=" + pending.role + " · 已迁移 " + migrated + " 条");
		}
	}
	if (inFlight === 0) lines.push("（无在飞换届令牌）");
	return lines;
}

/**
 * ★ 批 G · FR-R4（设计档 §5 FR-R4 · §7 · §8 U7）：续期留痕那一格的**唯一实现**。
 *
 * 读面有**两处**要渲染它 —— 状态卡第 ③ 段（{@link watchdogLines}）与 `team_link_watch action=list`
 * 的行模板 —— 设计档 §5 FR-R4 明文要求「`renewedAt` 出现在 `watch list` **与**状态卡看门狗段的
 * 渲染文本里」，交付修复轮之前只有状态卡那一侧真的接了（list 行里根本没有这一格）。
 * ⇒ 本函数是**共用同一份字节**的那一份：两处只是调用它，任何一处都不得另写一份格式化
 * （两处各自的文案只要漂移一点点，同一条注册在两个读面上就会说两套读数）。
 *
 * 本部署 `ctx.logger?.warn` 是空操作（设计档 §4 D8），所以留痕只能落在**行字段**上、由这个渲染器读出来。
 * auto 与 manual 一视同仁：手工行永远停在「（从未续期）」（本批**不给 manual 续期**，非目标 3），
 * 那一格对它是准确的读数而不是缺陷。
 *
 * @param entry - 一条看门狗注册行（`policy.watchdogs[]` 的一项）。
 * @returns `" · 上次续期 <stamp>"`（`renewedAt` 是有限数时）或 `" · 上次续期（从未续期）"`。
 */
export function watchdogRenewField(entry) {
	return typeof entry.renewedAt === "number" && Number.isFinite(entry.renewedAt)
		? " · 上次续期 " + readStamp(entry.renewedAt)
		: " · 上次续期（从未续期）";
}

/** §C1 段③看门狗的**段体**（谁盯谁 / 阈值 / 到期；按观察者会话登记，与团队只是弱关联）。 */
export function watchdogLines(ctx, watchdogs) {
	const lines = [];
	if (watchdogs.length === 0) {
		lines.push("（无注册）");
		return lines.map((line) => wellFormed(line));
	}
	for (const entry of watchdogs) {
		const watcher = ctx.agents.get(entry.watcherSession);
		const watcherState = watcher === undefined ? "未运行" : watcher.status === "running" ? "运行中" : "空闲";
		const teamField = entry.team === "" || entry.team === null || entry.team === undefined ? "（未指定）" : entry.team;
		const targets = entry.targets.length === 0 ? "（无）" : entry.targets.join("、");
		// FR-3a（批 1）: 来源那一格只在 auto 上出现 —— 手工行的字节逐字不变（客户端与宿主两边的
		// 既有夹具都停在那一串上）。
		const originField = entry.origin === WATCHDOG_ORIGIN_AUTO ? " · 来源 auto（建队时自动注册）" : "";
		// ★ 批 G · FR-R4（设计档 §5 FR-R4 · §8 U7）：那一格的表达式抽成了共享 helper
		//   {@link watchdogRenewField} —— 本处与 `team_link_watch action=list` 的行模板**同调它**，
		//   两处共用同一份字节（不得各写一份格式化）。
		const renewField = watchdogRenewField(entry);
		lines.push("- " + entry.id + " · team=" + teamField + " · 观察者 " + entry.watcherSession + "（" + watcherState + "） → 目标 " + targets + " · 静默阈 " + entry.silentMinutes + "min · 巡检 " + entry.intervalMinutes + "min · 到期 " + readStamp(entry.expiresAt) + renewField + originField);
	}
	// ★ 批 E（FR-4）：本出口是**模型可见文本**（状态卡/面板看门狗段）⇒ 过消毒。逐行替（不是拼接后
	// 替）：返回形状仍是 string[]，调用方 `lines.push(...)` 那两处逐字不变。
	return lines.map((line) => wellFormed(line));
}

/** §9.3.3 台账的**派生读数**段体：`team_link_team_read` 与团队面板共用同一份字节（同一扫描
 * 窗、同一渲染器 renderTaskView）—— 「同源同形」由这一处保证，而不是靠两边各写一遍。 */
export function tasksDerivedLines(taskRows) {
	const lines = [`（派生读数：扫描最近 ${TASKS_PROJECTION_SCAN} 行；逐任务给「最后主张」与「未消解存疑」——是读数，不是裁决）`];
	const scanned = taskRows.slice(-TASKS_PROJECTION_SCAN);
	const derived = deriveTasksView(scanned);
	// 两条附注描述的是**扫描窗**（派生的真实输入），不是整份文件：`更早的 N 行` 是窗口没
	// 收进来的，「无法解析」是窗口读不出来的（§9.3.3 边界）。
	const earlier = taskRows.length - scanned.length;
	if (earlier > 0) lines.push("（派生只扫描最近 " + TASKS_PROJECTION_SCAN + " 行；更早的 " + earlier + " 行未参与派生）");
	if (derived.unparsable > 0) lines.push("（" + derived.unparsable + " 行无法解析，未参与派生）");
	if (derived.views.length === 0) lines.push("（无任务行）");
	for (const view of derived.views) lines.push(renderTaskView(view));
	return lines;
}

/** §C1 评审修复轮 🔵#4：**一队一份**的派生读数块（团队面板台账段的派生半边）—— 块首带团队
 * 归属头，与同一段台账尾的 `- <team>/tasks.md：…` 两处头同形，续行四空格缩进。行体逐字来自
 * {@link tasksDerivedLines}（面板不改写一个字节），但多团队面板必须说得出「最后主张 / 未消解
 * 存疑」是哪一支队伍的：原先把各团队的派生行顺序拼进同一个数组、一个团队名都不带，两支队伍的
 * 派生读数在界面上分不出谁是谁（对照 `- <team>/tasks.md：…` 那两处头）。
 *
 * @param teamName - 这一份派生读数所属的团队名。
 * @param derivedLines - `tasksDerivedLines()` 的原样输出（首行是块头）。
 * @returns 带归属头的行数组；输入为空时也是空（不造一个空块）。
 */
export function teamDerivedLines(teamName, derivedLines) {
	if (!Array.isArray(derivedLines) || derivedLines.length === 0) return [];
	const lines = ["- " + teamName + "/tasks.md：" + derivedLines[0]];
	for (let index = 1; index < derivedLines.length; index += 1) lines.push("    " + derivedLines[index]);
	return lines;
}

/** The open (incumbent) tenure record of one role, or `null` — `until: null` is
 * what marks the tenure the current holder is still serving. */
export function openTenureOf(entry) {
	for (let index = entry.history.length - 1; index >= 0; index -= 1) {
		const record = entry.history[index];
		if (record.session === entry.current && record.until === null) return record;
	}
	return null;
}

/** The start of a role's open tenure — the incumbent's `from`, falling back to
 * the team creation time when history holds no open record (hand-edited row). */
export function tenureStartOf(entry, team) {
	const open = openTenureOf(entry);
	return open === null ? team.createdAt : open.from;
}

/**
 * §4.1 ② 的一次裁决，按**宿主实际交来的东西**分三层，顺序即优先级：
 *
 *  ① `peer` —— **DSH 0.3.0-rc.1 起**的宿主在 dispatch 前按 `auth`（默认 `required`）
 *     走 `webserver/authorize` 裁决，并把 `WebRoute.handler(req, res, peer)` 的第三参数
 *     （被准入的 `PeerScope`）直接交进来。拿到了就是「已准入」，不再二次裁决（FR-4 · D9）。
 *  ② `connection.admit(request)` —— **DSH 0.2.2-rc.5 的真实形状**：`WebRoute` 只有
 *     `handler(req, res)`，路由对象上**没有** `auth` 字段，准入从没在路由之前发生过
 *     （`lib/index.js:471` 就是 `responder.handler(req, res)`）。裁决必须由 handler
 *     自己向 `connection` 服务要：它答 `{ peer }` 或 `{ rejection: 401|403 }`。
 *  ③ `connection.requestRejection(request)` —— 更老的形状（0.2.1 系）。在 0.2.2-rc.5 里
 *     它仍然实现着（`dsh-client-connection/lib/index.js:737`，是 ② 的一层薄包装），
 *     所以这条只是兜底，不是主路。
 *
 * 三层都问不出「准入」时一律 503 `unavailable`：这次请求**从未被裁决**，不能冒充任何
 * 信任结论（§5 B2 fail-closed；一个会抛的栅栏同样不算放行）。
 *
 * ★ 2026-12-08 真机纠正（0.6.2 的前提是错的）：0.6.2 以为「宿主 0.2.2-rc.2 起由平台在
 * handler 之前准入、并把 `peer` 作第三参数交进来」，于是这里只判 `peer` —— `peer` 永远
 * 拿不到 ⇒ 面板恒答 503（真机症状：「⚠ 面板数据不可用：面板路由返回 HTTP 503」）。
 * 实测 `@deepseek-ai/dsh-host-webserver@0.2.2-rc.5` 的 `WebRoute` 是
 * `handler: (req, res) => void | Promise<void>`（`src/index.ts:52-57`），无 `auth` 字段、
 * 无第三参数；而同一个宿主里的 `connection` 服务**两个方法都还在**
 * （`admit` 见 `dsh-client-connection/lib/index.js:742`、`requestRejection` 见 `:737`）。
 * ★ 2026-12-13（0.3.0-rc.1 适配复核）：宿主 `WebRoute` **新增** `auth?: WebAuthenticationRule`
 * 与第三参数（`packages/host/webserver/src/index.ts:122-124`）；dispatch 前走
 * `webserver/authorize` 瀑布（同文件 `:784-796`）、默认策略 `required`（`:780`）。
 * 于是 0.6.2 当时那句「平台会先准入」在新宿主上**成立**，在 0.2.2-rc.5 上不成立 ——
 * 两代并存的正确写法就是本函数的三层顺序（handler 侧再看一眼 `peer` 即可，见 FR-4）。
 *
 * `null` 而不是 `undefined` 表示放行，handler 因此能用一次比较分清两态。
 *
 * @param connection - `target.get("connection")` 此刻的读数（可为空 ⇒ 503）。
 * @param request - 本次 `IncomingMessage`：②③ 两层都要读它的 Host / Origin / cookie。
 * @param peer - 宿主交给 handler 的第三参数（老宿主没有 ⇒ 走 ②）。
 * @returns 要回的状态码，或 `null` 表示「可以服务」。
 */
export function admissionRejection(connection, request, peer) {
	if (peer !== undefined && peer !== null) return null;
	if (connection === undefined || connection === null) return 503;
	try {
		if (typeof connection.admit === "function") {
			const admission = connection.admit(request);
			// 契约（本代宿主）：`admit(request)` **同步**返回 `PeerAdmission`（`dsh-client-connection/lib/index.js:742`）。
			// 若某一代把它改成 async，这里会拿到 thenable ⇒ 按「问不出结论」503（fail-closed）；
			// 那一步要改的是 `await` 路径（两个 handler 都是 async），不是让它在静默里恒 503。
			if (admission === null || typeof admission !== "object" || typeof admission.then === "function") return 503;
			if (admission.peer !== undefined && admission.peer !== null) return null;
			const rejection = admission.rejection;
			return rejection === 401 || rejection === 403 ? rejection : 503;
		}
		if (typeof connection.requestRejection === "function") {
			const rejection = connection.requestRejection(request);
			// 老宿主的契约只承诺 `undefined` = 放行（`dsh-client-connection` 的
			// `requestRejection` 实现就是 `"rejection" in admission ? … : void 0`）。
			// `null` 及其它非 401/403 值一律按「问不出结论」⇒ 503 —— 与上面 `admit` 分支**同一口径**，
			// 不让两条分支各有一套 fail-open / fail-closed 规则。
			if (rejection === undefined) return null;
			return rejection === 401 || rejection === 403 ? rejection : 503;
		}
	} catch {
		return 503;
	}
	return 503;
}

/** §3.3 面板段顶那句**档位结论**：措辞**复用** `TEAM_MODE_CONCLUSION`（同一个常量 ——
 * 面板不复述第二份），前面只加一句「当前是哪些团队在 agent-team 档」。 */
export function modeConclusionLine(shownTeams) {
	const agentTeamTeams = shownTeams.filter((team) => team.mode === TEAM_MODE_AGENT_TEAM);
	const head = agentTeamTeams.length === 0
		? "档位结论：当前没有团队处于 agent-team 档（都是多会话档）。"
		: "档位结论：团队 " + agentTeamTeams.map((team) => team.name).join("、") + " 处于 agent-team 档。";
	return head + TEAM_MODE_CONCLUSION;
}

/**
 * §3.3 面板的**三态徽标**（＋ 一条**不冒充**的第四态）。判据只有两个来源，且各自说得出：
 *   - **Lead** 取自 settings 的 Lead 指针（`mode === agent-team && leadSessionId === id`）——
 *     与宿主投影**无关**，所以投影缺席时这一格照给；
 *   - **成员** 取自宿主 `agentTeams` 投影（`member.id`）；
 *   - 投影**可读**且两处都不是 ⇒ `多会话`（这是读数，不是默认值）；
 *   - 投影**读不到** ⇒ **不冒充**：给 `unknown` ＋ 「档位未判定（原因）」，绝不写成「多会话」
 *     （把一个没读到的名册写成「不是成员」正是 §3.3 明令禁止的那种编造）。
 */
export function panelBadgeOf(sessionId, teams, projection) {
	const lead = teams.find((team) => team.mode === TEAM_MODE_AGENT_TEAM && team.leadSessionId === sessionId);
	if (lead !== undefined) return { state: "agent-team-lead", label: "agent-team·Lead" };
	if (projection.readable) {
		const member = projection.members.find((entry) => entry !== null && typeof entry === "object" && entry.id === sessionId);
		if (member !== undefined) return { state: "agent-team-member", label: "agent-team·成员" };
		return { state: "sessions", label: "多会话" };
	}
	return { state: "unknown", label: `档位未判定（成员名册读不到：${projection.reason}）` };
}

/**
 * 一个消息事件的全文（与入口 textOf 逐字同形的**本地**副本）：user 在 data.content，
 * assistant 在 data.message.content。为什么复制而不是 import：textOf 住在入口
 * lib/index.js（本档 import 入口 = ESM 环），装配缝 wireReadSurface 只注入
 * PLUGIN_LABEL / agentStateLabel 两条（缝的入参面在入口，本批的文件面不含入口）。
 * 同源由 host-half 的收件段对照断言锁定（同一份会话面 ⇒ 同一批正文）。
 */
function panelContentText(content) {
	if (!Array.isArray(content)) return "";
	return content.flatMap((block) => block?.type === "text" && typeof block?.text === "string" ? [block.text] : []).join("\n");
}

/** 跨会话消息的正文：剥掉 banner 首行（它的 ref= 已用于归组），其余是载荷。 */
function panelCrossSessionBody(text) {
	const value = String(text ?? "");
	if (!value.startsWith(PANEL_CROSS_SESSION_BANNER_PREFIX)) return value;
	const end = value.indexOf("]");
	return end === -1 ? value : value.slice(end + 1).trim();
}

/** 一条收件条目的开头：至多 PANEL_INBOX_PREVIEW 码点，截断**必标注**（与 TASK_INBOX_PREVIEW
 * ／inboxOpening 同一条规矩；同一行上标注省略了多少）。 */
function panelInboxOpening(text) {
	const flat = String(text ?? "").replace(/\s+/gu, " ").trim();
	const chars = [...flat];
	if (chars.length <= PANEL_INBOX_PREVIEW) return flat;
	return chars.slice(0, PANEL_INBOX_PREVIEW).join("") + "…（已省略 " + (chars.length - PANEL_INBOX_PREVIEW) + " 字符）";
}

/** MM-DD HH:mm —— 与 team_read 收件视图的 shortStamp **逐字同形**（一行一条，不带年份）。 */
function panelShortStamp(ms) {
	const date = new Date(ms);
	const pad = (n) => String(n).padStart(2, "0");
	return pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

/**
 * ★ 批 2a（设计档 §6.2 / D5-B）：从**调用方自己的会话面**派生收件段的行。
 *
 * 判据（三句，逐字对应本档档头那三条）：
 *   - 窗口 = 最近 PANEL_INBOX_MESSAGES 条**消息事件**（user/message ＋ assistant/message，
 *     与 team_read 的收件视图同一个窗）；
 *   - 只留**入站**（user/message）且正文带 PANEL_INBOX_REF_RE 的那些；
 *   - 「尚无后续反应」= 整份会话面里**没有**任何 assistant 事件的 time 大于它（团队项没有
 *     「已读」这回事，唯一可核的「我反应过」就是之后有过 assistant 事件）。
 *
 * 行体**逐字**复用 team_read 收件视图那一行的形状（"- t-7 ← <sender>（MM-DD HH:mm）：<预览>"），
 * 于是同一份会话面在两个读面上说同一句话（host-half 的同源对照断言直接比对这两串字节）。
 *
 * @param surface - ctx.sessionQuery.readSurface(调用方会话) 的返回（可为 null / 畸形）。
 * @param options - { teamOfTask }: 任务号 → 团队名数组（**唯一**归属才算，歧义/未知 ⇒ null）。
 * @returns { rows, lines }：rows 带结构化字段供客户端映射（§6.3），lines 是 team_read 同形行。
 */
export function panelInboxView(surface, options = {}) {
	const events = Array.isArray(surface?.events) ? surface.events : [];
	const messages = [];
	const assistantTimes = [];
	for (const event of events) {
		if (event?.type !== "user/message" && event?.type !== "assistant/message") continue;
		if (typeof event.time !== "number") continue;
		messages.push(event);
		if (event.type === "assistant/message") assistantTimes.push(event.time);
	}
	const window = messages.slice(-PANEL_INBOX_MESSAGES);
	const teamOf = options.teamOfTask instanceof Map ? options.teamOfTask : null;
	const rows = [];
	for (const event of window) {
		if (event.type !== "user/message") continue;
		const text = panelContentText(event.data?.content);
		const matched = PANEL_INBOX_REF_RE.exec(text);
		if (matched === null) continue;
		// 后续反应：任何一个 assistant 事件晚于这条入站消息 ⇒ 我已经回过了，不进待办。
		if (assistantTimes.some((time) => time > event.time)) continue;
		const sender = typeof event.data?.source?.senderSessionId === "string" && event.data.source.senderSessionId !== ""
			? event.data.source.senderSessionId
			: "（本会话）";
		const teams = teamOf === null ? undefined : teamOf.get(matched[1]);
		rows.push({
			task: matched[1],
			team: Array.isArray(teams) && teams.length === 1 ? teams[0] : null,
			sender,
			time: event.time,
			text: panelInboxOpening(panelCrossSessionBody(text)),
		});
	}
	rows.sort((left, right) => (left.task === right.task ? left.time - right.time : Number(left.task.slice(2)) - Number(right.task.slice(2))));
	const lines = rows.map((row) => "- " + row.task + " ← " + row.sender + "（" + panelShortStamp(row.time) + "）：" + row.text);
	return { rows, lines };
}

/**
 * ★ 批 2a · Stage 3（设计档 §6.2 的「结构化行契约（D6 裁决 A）」）：四组**加性**结构化行的构造。
 *
 * 为什么它在 `buildPanelPayload` 的**函数体之外**（不是为了好看）：`host-half` 的 W9 病灶锁是一条
 * **字符串近似锁**（`!String(__testing.buildPanelPayload).includes("expire")`），判据只看 `buildPanelPayload`
 * 本体的字节。结构化行里的 `expiresAt` 是设计档 §6.2 的字段名（**毫秒数**，逐字不可改），留在本体里就会
 * 撞上这条近似判据 ⇒ 四组的构造整体搬到这里，`buildPanelPayload` 只**调用一次**并赋值。
 *
 * 本 helper **不读盘、不写入、不做惰性清扫**（W5 / W9 的「零写」不受影响）：入参只有 `policy.get()` 的
 * view 与本轮**已经读过**、已经解析好的台账行（`{ team, row }[]`），返回纯数据 ⇒ 零额外 IO。
 *
 * 字段与设计档那张表逐字一致，时间只剩三种口径：
 *   · `watchdogs.expiresAt` / `pending.expiresAt` 是**毫秒数**（不是 toLocaleString 的本地化串）；
 *   · `tasksTail.time` 是台账行自己那一列 ISO 原文（`parseTasksRow` 的 iso —— 那一行是事实源，
 *     读面不替它换算时区；要显示成本地时间的是客户端那一层）；
 *   · `current` / `successor` 是**会话 id 原值**（空缺角色 `current === null`，不冒充一个 id）。
 *
 * @param view - `policy.get()` 的返回（`teams[].roles[].pending` 与 `watchdogs` 都从这里来）。
 * @param taskRows - 本轮已解析的台账行，按团队分组后按文件行序排列：`[{ team, row: parseTasksRow(...) }]`。
 * @returns `{ roles, pendingRows, watchdogRows, taskRows }`（全是数组；空态也是空数组，不是 undefined）。
 */
function panelStructuredRows(view, taskRows) {
	const roles = [];
	const pendingRows = [];
	const watchdogRows = [];
	const rows = [];
	// ★ D7（docs/2026-12-13-d7-member-activity-design.md §四）：每队一份的提醒设置快照 ＋
	//   「成员种子」（team/role/session）—— 后者由 buildPanelPayload 在读完会话面之后与
	//   **结构化活性读数** join 成 teams.members（客户端不解析文本，W2/W6 红线）。
	const alerting = [];
	const memberSeeds = [];
	for (const team of view.teams) {
		alerting.push({
			team: team.name,
			silentMinutes: team.alerting.silentMinutes,
			nearRatio: team.alerting.nearRatio,
			remindEveryMinutes: team.alerting.remindEveryMinutes,
			muted: team.alerting.muted,
			hiddenMembers: team.alerting.hiddenMembers.slice()
		});
		for (const entry of team.roles) {
			const current = entry.current === null || entry.current === undefined ? null : entry.current;
			roles.push({ team: team.name, role: entry.role, current });
			if (typeof current === "string" && current !== "") memberSeeds.push({ team: team.name, role: entry.role, session: current });
			if (entry.pending === null || entry.pending === undefined) continue;
			pendingRows.push({ team: team.name, role: entry.role, current, successor: entry.pending.session, expiresAt: entry.pending.expiresAt });
		}
	}
	for (const entry of view.watchdogs) {
		watchdogRows.push({ id: entry.id, team: entry.team, watcher: entry.watcherSession, targets: Array.isArray(entry.targets) ? entry.targets.slice() : [], silentMinutes: entry.silentMinutes, expiresAt: entry.expiresAt });
	}
	for (const entry of taskRows) {
		rows.push({ team: entry.team, task: entry.row.task, author: entry.row.author, kind: entry.row.kind, seq: entry.row.seq, time: entry.row.iso });
	}
	return { roles, pendingRows, watchdogRows, taskRows: rows, alerting, memberSeeds };
}

/**
 * §C1（客户端面批）团队面板的**只读**载荷：与宿主状态卡同构的六段 ＋ 形态段。
 *
 * 三条纪律写死在这里：
 *   ① **零写**（W9）：读路径走状态卡那一套（`policy.get` / agents 注册表 / sessionQuery /
 *      黑板文件），**绝不**调用 `team_read` 的惰性清扫 —— 那条会清 pending、删过期 provisional；
 *   ② **同源**（W2/W6）：落点行直接取 `policy.placementLine()`；段体用状态卡同一批渲染器
 *      （{@link teamRoleLines} / {@link pendingLines} / {@link watchdogLines} /
 *      {@link sessionFaceLine} / {@link tasksDerivedLines}）—— 客户端只显示、不重算；
 *   ③ **降级在数据里**（W3/R4）：每段 `present` + `lines`，取不到时 `present:false` +
 *      `unavailable.reason`（面板只显示这一句，不静默留空、不假装「零团队」）。
 *
 * @param ctx - plugin context (`agents` / `sessionQuery` live here).
 * @param policy - the policy store `apply` built.
 * @param options - `{ sessionId, offset }`: the browser's current session and the read-window page.
 * @returns the payload, or `{ error }` when the read-window argument is refused (the caller
 *   answers 4xx; a refusal happens BEFORE any session log is touched).
 */
export async function buildPanelPayload(ctx, policy, options = {}) {
	const now = Date.now();
	const view = policy.get();
	const sessionId = typeof options.sessionId === "string" ? options.sessionId : "";
	const sessionSegment = { present: false, lines: [], rows: [], tail: [], page: null, unavailable: { reason: PANEL_NO_SESSION_IDENTITY } };
	/** ★ 批 2a（§6.2 / D5-B）：收件段。无会话身份时 present:false ＋ 同一句「没有身份」的降级
	 *  （与 sessions 段同一个常量，不另造一句）：面板不猜「我是谁」。 */
	const inboxSegment = { present: false, lines: [], rows: [], unavailable: { reason: PANEL_NO_SESSION_IDENTITY } };
	// ★ 批 2a · Stage 3（设计档 §6.2 的「结构化行契约（D6 裁决 A）」）：四段各多一组**加性**结构化行。
	// 键集**只增不改**（既有 present / lines / derived 一个字节都不动 —— 由 host-half 的键集锁与
	// 「旧文本逐字对照」两条判据钉住），字段与设计档那张表逐字一致。四组的**构造**全部住在模块级
	// {@link panelStructuredRows} 里，本函数体只调用一次并赋值 —— 为什么必须搬出去见那个 helper 的
	// 档头（W9 是一条按 `Function.prototype.toString()` 取字节的字符串近似判据）。
	const payload = {
		ok: true,
		generatedAt: now,
		placementLine: policy.placementLine(),
		form: { present: true, lines: [], conclusion: "", badges: {} },
		teams: { present: true, lines: teamRoleLines(view.teams), roles: [], members: [], alerting: [] },
		pending: { present: true, lines: pendingLines(view.teams), rows: [] },
		watchdogs: { present: true, lines: watchdogLines(ctx, view.watchdogs), rows: [] },
		tasksTail: { present: true, lines: [], derived: [], rows: [] },
		sessions: sessionSegment,
		inbox: inboxSegment,
	};
	/** 交给 {@link panelStructuredRows} 的台账行（本轮已解析、不再解析第二遍）：按团队分组、按文件行序。 */
	const structuredTaskRows = [];
	// ---- 形态段（§3.3）：档位结论句与三态徽标都由宿主给字节 ----
	payload.form.conclusion = modeConclusionLine(view.teams);
	payload.form.lines = [payload.form.conclusion];
	// 宿主投影：以**本次请求的会话**为凭据（宿主读面只对 Lead / teammate 本人开放）。没有会话
	// 身份时按探针自己的「无身份」分支如实降级 —— 徽标随之进 unknown，而不是编一个「多会话」。
	const modeProjection = probeAgentTeams(ctx, sessionId === "" ? undefined : ctx.agents.get(sessionId));
	payload.form.badges = {};
	// ---- 台账尾：每团队一次文件读；渲染器与状态卡 ⑥ 同一份、派生读数与 team_read 同一份 ----
	/** 任务号 → 团队名（**唯一**归属才算；同一号在多队登记 ⇒ 歧义，收件段不冒充团队）。 */
	const taskTeams = new Map();
	for (const team of view.teams) {
		if (team.workspace === "") {
			payload.tasksTail.lines.push("- " + team.name + "/tasks.md：（无 workspace 记录：黑板根未知，台账不可读）");
			continue;
		}
		const file = await readBlackboardFile(blackboardPaths(team).tasks);
		if (file.error !== undefined) {
			payload.tasksTail.lines.push("- " + team.name + "/tasks.md：（tasks.md 无法读取：" + file.error + "）");
			continue;
		}
		const rows = blackboardLines(file.text);
		const parsedRows = [];
		for (const row of rows) {
			const parsed = parseTasksRow(row);
			if (parsed === null) continue;
			// ★ Stage 3：同一批解析行兼作 tasksTail.rows 的输入（**不再解析第二遍**，也不多读一次文件）。
			parsedRows.push(parsed);
			const owners = taskTeams.get(parsed.task);
			if (owners === undefined) taskTeams.set(parsed.task, [team.name]);
			else if (!owners.includes(team.name)) owners.push(team.name);
		}
		// ★ 批 2a · Stage 3（§6.2 / D6-A）：每队**末 PANEL_TASKS_ROWS_WINDOW 条解析行**交给
		// {@link panelStructuredRows}（六个字段逐字照表：team / task / author / kind / seq / time）；
		// 同名的 `lines` 那一段一个字都没动，且同一批解析行兼作输入、**不再解析第二遍**。
		for (const parsed of parsedRows.slice(-PANEL_TASKS_ROWS_WINDOW)) structuredTaskRows.push({ team: team.name, row: parsed });
		const shownRows = rows.slice(-STATUS_TASKS_TAIL_DEFAULT);
		const head = file.exists ? "共 " + rows.length + " 行，显示 " + shownRows.length + " 条" : "（文件不存在，按空处理：0 行）";
		payload.tasksTail.lines.push("- " + team.name + "/tasks.md：" + head + " · baseHash=" + blackboardHash(file.text) + "（仅供参考/审计：tasks 只追加、不接受 baseHash 参数）");
		// ★ 批 F · FR-4（显示面②）：与状态卡第 ⑥ 段**同一个**截断（同一常量、同一函数）。
		//   这一段是**面板 payload**，客户端只显示、不重算 ⇒ 截断必须在宿主这一侧做完。
		//   盘上文件与 `team_link_team_read` 的返回一字不动（U5）。
		for (const row of shownRows) payload.tasksTail.lines.push("    " + forDisplay(row));
		for (const derivedLine of teamDerivedLines(team.name, tasksDerivedLines(rows))) payload.tasksTail.derived.push(derivedLine);
	}
	if (payload.tasksTail.lines.length === 0) payload.tasksTail.lines.push("（无团队：台账不可读 —— 先用 team_link_roster action=upsert-team 建队）");
	// ★ 四组结构化行**一次赋值**（构造在 {@link panelStructuredRows}）：本函数体内因此没有任何
	// 到期字段名 —— W9 的字符串近似判据只看这一段字节。空态下也一样赋值成空数组（不是 undefined）。
	const structured = panelStructuredRows(view, structuredTaskRows);
	payload.teams.roles = structured.roles;
	payload.pending.rows = structured.pendingRows;
	payload.watchdogs.rows = structured.watchdogRows;
	payload.tasksTail.rows = structured.taskRows;
	payload.teams.alerting = structured.alerting;
	/** 成员种子留给最后的 join（活性读数要等会话面读完才有）。 */
	const memberSeeds = structured.memberSeeds;
	// ---- 收件段（§6.2 / D5-B）：调用方**自己**的会话面；读不到就如实说，不用空数据算读数 ----
	if (sessionId !== "") {
		let selfSurface;
		try {
			selfSurface = await ctx.sessionQuery.readSurface(sessionId);
		} catch (error) {
			inboxSegment.unavailable = { reason: "本会话面读取失败（" + describeError(error) + "）—— 收件段不可用：不用空数据算读数" };
		}
		if (selfSurface !== undefined) {
			const inboxView = panelInboxView(selfSurface, { teamOfTask: taskTeams });
			inboxSegment.present = true;
			inboxSegment.unavailable = null;
			inboxSegment.rows = inboxView.rows;
			inboxSegment.lines = inboxView.lines.length === 0
				? ["（本会话最近 " + PANEL_INBOX_MESSAGES + " 条消息里没有「带 ref=t-<n> 且尚无后续反应」的项。）"]
				: inboxView.lines;
		}
	}
	// ---- 会话面 / 读窗（§12：未读行显示为未读 ＋ 只读翻页；与状态卡同一个有界读窗）----
	const records = await ctx.sessionQuery.listSessions(undefined);
	let cwd;
	if (sessionId !== "") {
		const record = records.find((entry) => entry.header.id === sessionId);
		cwd = record === undefined ? undefined : record.header.cwd;
		if (cwd === undefined || cwd === null || cwd === "") {
			const agent = ctx.agents.get(sessionId);
			cwd = agent === undefined || agent === null ? undefined : agent.session?.header?.cwd;
		}
	}
	if (cwd === undefined || cwd === null || cwd === "") {
		sessionSegment.unavailable = { reason: sessionId === "" ? PANEL_NO_SESSION_IDENTITY : "会话 " + preview(sessionId, 60) + " 读不到它的 cwd（盘上没有这条会话记录、也没有活动代理）—— 会话面/读窗段不可读" };
		return payload;
	}
	const pool = records.filter((record) => record.header.cwd === cwd && record.header.id !== sessionId);
	const shown = pool.slice(0, LIST_LIMIT);
	const read = readListReadWindow({ offset: options.offset }, shown);
	if (read.error !== undefined) return { error: read.error };
	const settled = await Promise.allSettled(read.records.map(async (record) => await ctx.sessionQuery.readSurface(record.header.id)));
	const surfaces = new Map();
	for (let index = 0; index < read.records.length; index += 1) {
		const outcome = settled[index];
		if (outcome.status === "fulfilled") surfaces.set(read.records[index].header.id, outcome.value);
	}
	const provisionalBySession = new Map();
	for (const pair of view.pairs) {
		if (pair.provisional !== true) continue;
		if (isExpiredProvisionalPair(pair, now)) continue;
		provisionalBySession.set(pair.a, (provisionalBySession.get(pair.a) ?? 0) + 1);
		provisionalBySession.set(pair.b, (provisionalBySession.get(pair.b) ?? 0) + 1);
	}
	const rows = [];
	for (const record of shown) {
		const id = record.header.id;
		const agent = ctx.agents.get(id);
		const face = sessionFaceLine(record.header, agentStateLabel(agent), provisionalBySession.get(id) ?? 0);
		// 读窗之外的行**显示为未读**：一个没人读过的 verdict 是编出来的读数（§3.1 同一条纪律）。
		// ★ D7：活性既要**文本**（给人看，一字未改）也要**结构化读数**（名册判失联/接近阈值用；
		//   客户端不解析文本 —— W2/W6 红线）。同一次调用只算一遍 ⇒ 零额外 IO。
		const livenessSignal = read.ids.has(id) ? buildLivenessSignal(ctx, id, { now, agent, surface: surfaces.get(id) }) : null;
		const liveness = livenessSignal === null
			? panelWindowNote(read.mode === "offset" ? read.offset : 0)
			: livenessLine(livenessSignal);
		const badge = panelBadgeOf(id, view.teams, modeProjection);
		payload.form.badges[id] = badge;
		rows.push({
			id,
			badge,
			lines: [face, "活性：" + liveness],
			// 读窗之外的行如实给 unknown（不拿文本冒充读数）。
			liveness: livenessSignal === null
				? { verdict: "unknown", state: "unknown", silentMinutes: null, lastActivityAt: null }
				: {
					verdict: String(livenessSignal.verdict),
					state: String(livenessSignal.agent),
					silentMinutes: Math.round((typeof livenessSignal.silenceMs === "number" ? livenessSignal.silenceMs : 0) / 60000),
					lastActivityAt: Number.isFinite(Math.max(livenessSignal.lastAssistantAt ?? Number.NEGATIVE_INFINITY, livenessSignal.lastInboundAt ?? Number.NEGATIVE_INFINITY))
						? Math.max(livenessSignal.lastAssistantAt ?? Number.NEGATIVE_INFINITY, livenessSignal.lastInboundAt ?? Number.NEGATIVE_INFINITY)
						: null
				}
		});
	}
	sessionSegment.present = true;
	sessionSegment.unavailable = null;
	sessionSegment.lines = ["同工作区其他会话 " + pool.length + " 个；本次读窗 " + read.records.length + " 行（预算 ≤" + PREVIEW_SESSIONS + "）。"];
		sessionSegment.rows = rows;
		// ★ D7：名册要的「每成员活性读数」= 成员种子 × 本页结构化活性（同一次读取，零额外 IO）。
		//   本页读窗之外的成员如实给 unknown —— 宁可不判，也不从文本行抠一个读数出来。
		const livenessById = new Map();
		for (const row of rows) livenessById.set(row.id, row.liveness);
		for (const seed of memberSeeds) {
			const live = livenessById.get(seed.session);
			payload.teams.members.push({
				team: seed.team,
				role: seed.role,
				session: seed.session,
				verdict: live === undefined ? "unknown" : live.verdict,
				state: live === undefined ? "unknown" : live.state,
				silentMinutes: live === undefined ? null : live.silentMinutes,
				lastActivityAt: live === undefined ? null : live.lastActivityAt
			});
		}
	sessionSegment.tail = listReadTail(read, shown);
	// 评审修复轮 🟡#2：翻页的语义是「**当前页之后**」，不是「第一个未读行」—— 后者算出的
	// 第 0 行永远不在第二页的读窗里 ⇒ nextOffset 恒等于 0 ⇒ 客户端唯一的翻页控件指回第一页
	// （13–24 个会话时两页循环；>24 个时第 25 行起在 UI 上不可达，客户端没有手输 offset 的口子）。
	// 下一页 = 本页读窗的**末行序号 + 1**（命名读在面板路由上不会出现：它只收 offset），越过
	// 末行即 null ⇒ 客户端隐藏「读更多」按钮。列表工具段尾那句 listReadTail 一字未动（它是
	// 提示不是载荷，且与工具面同源）。
	const windowEnd = (read.mode === "offset" ? read.offset : 0) + read.records.length;
	sessionSegment.page = { offset: read.mode === "offset" ? read.offset : 0, size: read.records.length, total: shown.length, nextOffset: windowEnd >= shown.length ? null : windowEnd };
	return payload;
}

// ---------------------------------------------------------------------------
// ★ D7（docs/2026-12-13-d7-member-activity-design.md §四 · §五）：提醒设置的**写面**
// ---------------------------------------------------------------------------
// 为什么它住在这里、而不是只住在工具面：
//   · 数据落点是 team 行内的 `alerting`（顶层键一个不加），**读**它的是面板载荷
//     （`teams.alerting`，{@link panelStructuredRows}）—— 写面必须与读面同一个归一化口径；
//   · 工具面（`team_link_roster action=alerting`）与会话工具弹窗的保存按钮
//     （POST {@link ALERTING_ROUTE_PATH}）写的是**同一条**规则，所以校验 / 改动摘要 / 留痕正文
//     只在这里实现一份，工具面从本档 import（单向：team-registration → read-surface；本档不反向
//     import 工具面，Rr4 的模块图仍是 DAG）。
//   · 为什么 decisions.md 的追加在这里有一份本地实现而不是复用 `appendModeHistoryRow`：
//     那个函数住在 `lib/team-tools.js`，而 team-tools 已经从本档 import（反向 import = ESM 环，
//     实测 TDZ）。两份**共用的**是行格式本身（`ledger.js` 的 decisionRow / lastDecisionSeq /
//     blackboardAuthor）：格式只有一处，落盘编排各一处（工具面走既有 append，路由走这里）。
// ---------------------------------------------------------------------------

/** 写路由的路径（与 {@link PANEL_ROUTE_PATH} 同一个声明习惯：注册与测试共用一处）。 */
export const ALERTING_ROUTE_PATH = "/team-link/alerting";

/** 写路由的 body 上限（8 KiB；超限 413）。五个字段的 JSON 远小于它 —— 上限是**拒绝**的理由，不是截断。 */
export const ALERTING_BODY_LIMIT = 8 * 1024;

/** §四 的五个可写字段（**唯一**声明处：工具面的 get/set 判别、路由的 patch 校验、留痕都从它走）。 */
export const ALERTING_FIELDS = ["silentMinutes", "nearRatio", "remindEveryMinutes", "muted", "hiddenMembers"];

/** 一个「接近比例」按百分数显示（0.8 ⇒ 80%）；两个写面的文案与留痕共用这一处换算。 */
export function alertingPercent(ratio) {
	return Math.round(ratio * 100) + "%";
}

/** 布尔开关的中文读数（同上：一处格式化，两处说同一句话）。 */
export function alertingYesNo(flag) {
	return flag === true ? "是" : "否";
}

/** 「改前 → 改后」的**逐字段差**（只列真的变了的字段；全都没变 ⇒ 空数组）。
 *  写面回执、decisions 留痕与工具面的成功文案都读它 —— 同一份改动不许说成两套。 */
export function alertingChangeSummary(before, after) {
	const current = before !== null && typeof before === "object" ? before : {};
	const changes = [];
	if (current.silentMinutes !== after.silentMinutes) changes.push("阈值 " + current.silentMinutes + " → " + after.silentMinutes + " 分钟");
	if (current.nearRatio !== after.nearRatio) changes.push("接近比例 " + alertingPercent(current.nearRatio) + " → " + alertingPercent(after.nearRatio));
	if (current.remindEveryMinutes !== after.remindEveryMinutes) changes.push("提醒间隔 " + current.remindEveryMinutes + " → " + after.remindEveryMinutes + " 分钟");
	if (current.muted !== after.muted) changes.push("静音 " + alertingYesNo(current.muted) + " → " + alertingYesNo(after.muted));
	if (JSON.stringify(current.hiddenMembers ?? []) !== JSON.stringify(after.hiddenMembers)) changes.push("隐藏成员 " + (Array.isArray(current.hiddenMembers) ? current.hiddenMembers.length : 0) + " → " + after.hiddenMembers.length + " 位");
	return changes;
}

/** decisions.md 留痕行的**正文**（设计档 §八 的形状：`alerting | <调用方> | <改前→改后>`）。
 *  一行 → 不许带换行、不许带 `|`（decisions 行按 `|` 切列）：调用方在这里转义一次。 */
export function alertingDecisionBody(caller, before, after) {
	const actor = typeof caller === "string" && caller !== "" ? caller.replace(/[\r\n|]/gu, "_") : "unknown";
	const changes = alertingChangeSummary(before, after);
	return "alerting | " + actor + " | " + (changes.length === 0 ? "无变化" : changes.join("，"));
}

/**
 * 把一次写面的 patch 收敛成**完整**的下一份 alerting（校验是唯一入口：两个写面都走它）。
 *
 * 前置：`current` 是 `policy.get().teams[].alerting` 的归一化值（读时已补齐默认值 —— 本函数
 * 不再重述一份默认值，否则「默认值」就会有两份事实源）。
 * 后置：`{ alerting }`（五个字段齐全）或 `{ error }`（逐条原因，**零写入**由调用方保证）。
 * 非法值一律**拒绝**而不是静默收敛：静默收敛会让「我设了 4 分钟」变成「它自己变成 30」。
 */
export function normalizeAlertingPatch(current, patch) {
	const base = current !== null && typeof current === "object" ? current : {};
	const next = {
		silentMinutes: typeof base.silentMinutes === "number" ? base.silentMinutes : 30,
		nearRatio: typeof base.nearRatio === "number" ? base.nearRatio : 0.8,
		remindEveryMinutes: typeof base.remindEveryMinutes === "number" ? base.remindEveryMinutes : 0,
		muted: base.muted === true,
		hiddenMembers: Array.isArray(base.hiddenMembers) ? base.hiddenMembers.slice() : [],
	};
	const source = patch !== null && typeof patch === "object" ? patch : {};
	const issues = [];
	if (source.silentMinutes !== undefined) {
		const raw = source.silentMinutes;
		if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 5) issues.push("silentMinutes 必须是 ≥5 的数字（收到 " + preview(String(raw), 40) + "）");
		else next.silentMinutes = Math.round(raw);
	}
	if (source.nearRatio !== undefined) {
		const raw = source.nearRatio;
		if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.5 || raw > 0.99) issues.push("nearRatio 必须落在 0.5–0.99（收到 " + preview(String(raw), 40) + "）");
		else next.nearRatio = raw;
	}
	if (source.remindEveryMinutes !== undefined) {
		const raw = source.remindEveryMinutes;
		if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) issues.push("remindEveryMinutes 必须是 ≥0 的数字（收到 " + preview(String(raw), 40) + "；0 = 每次都显示）");
		else next.remindEveryMinutes = Math.round(raw);
	}
	if (source.muted !== undefined) {
		if (typeof source.muted !== "boolean") issues.push("muted 只能是 true / false（收到 " + preview(String(source.muted), 40) + "）");
		else next.muted = source.muted;
	}
	if (source.hiddenMembers !== undefined) {
		if (!Array.isArray(source.hiddenMembers)) issues.push("hiddenMembers 必须是会话 id 数组");
		else if (!source.hiddenMembers.every((id) => typeof id === "string" && id.trim() !== "")) issues.push("hiddenMembers 里每一项都必须是非空的会话 id 字符串");
		else if (source.hiddenMembers.length > 50) issues.push("hiddenMembers 最多 50 个会话（收到 " + source.hiddenMembers.length + " 个）");
		else next.hiddenMembers = [...new Set(source.hiddenMembers.map((id) => id.trim()))];
	}
	if (issues.length > 0) return { error: issues.join("；") };
	return { alerting: next };
}

/** 一次写成的留痕：往 `<team.workspace>/team/<team>/decisions.md` 追加**恰好一行**
 *  （行格式来自 `ledger.js`：`seq | ISO | author | 正文`，与工具面/形态史同一套）。
 *  失败**不抛**：设置已经写成功了，留痕失败只如实说「未写 + 为什么」（调用方据此决定文案/日志）。 */
export async function appendAlertingDecision(team, caller, before, after) {
	if (team === null || team === undefined || typeof team !== "object") return { ok: false, reason: "团队行不可读，黑板根目录未知" };
	if (typeof team.workspace !== "string" || team.workspace === "") return { ok: false, reason: "团队 " + String(team.name ?? "") + " 没有 workspace 记录，黑板根目录未知" };
	const paths = blackboardPaths(team);
	const existing = await readBlackboardFile(paths.decisions);
	if (existing.error !== undefined) return { ok: false, reason: "decisions.md 无法读取（" + existing.error + "）" };
	const seq = lastDecisionSeq(existing.text) + 1;
	// author 列与工具面同一套规则（blackboardAuthor 读 exec.agent.id；这里只有会话 id，就按同一形状喂）。
	const author = blackboardAuthor({ agent: { id: caller } });
	const row = decisionRow(seq, new Date().toISOString(), author, alertingDecisionBody(caller, before, after));
	const prefix = existing.text === "" || existing.text.endsWith("\n") ? "" : "\n";
	try {
		await mkdir(paths.dir, { recursive: true });
		await appendFile(paths.decisions, prefix + row + "\n", "utf8");
		return { ok: true, seq, path: paths.decisions };
	} catch (error) {
		return { ok: false, reason: "decisions.md 写入出错（" + describeError(error) + "）" };
	}
}

/** 读一次请求体（上限 `limit` 字节）：超限 ⇒ 413，读失败 ⇒ 400。**不抛**。
 *  三形态都接：Node 的 IncomingMessage（async iterable 或事件流），以及夹具直接给 `body` 字符串。 */
async function readAlertingBody(req, limit) {
	const chunks = [];
	let total = 0;
	const OVER = Symbol("over");
	const push = (chunk) => {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk === null || chunk === undefined ? "" : chunk), "utf8");
		total += buffer.length;
		if (total > limit) throw OVER;
		chunks.push(buffer);
	};
	try {
		if (req !== null && req !== undefined && typeof req[Symbol.asyncIterator] === "function") {
			for await (const chunk of req) push(chunk);
		} else if (req !== null && req !== undefined && typeof req.on === "function") {
			await new Promise((resolve, reject) => {
				req.on("data", (chunk) => { try { push(chunk); } catch (error) { reject(error); } });
				req.on("end", () => resolve());
				req.on("error", (error) => reject(error));
			});
		} else if (req !== null && req !== undefined && typeof req.body === "string") {
			push(req.body);
		}
	} catch (error) {
		if (error === OVER) return { status: 413, error: "请求体超过上限 " + limit + " 字节（8 KiB）—— 提醒设置只有五个字段，不需要这么大的 body。" };
		return { status: 400, error: "请求体读取失败（" + describeError(error) + "）" };
	}
	return { text: Buffer.concat(chunks).toString("utf8") };
}

/**
 * §4.1 批次 1 起：本插件的**读路由**由这一个函数一次注册两条：
 * `GET /team-link/export`（会话下载，批次 1）与 `GET /team-link/panel`（§C1 的**只读**
 * 团队面板载荷）。两条路由**共用**同一套门 —— 挂载期的 `webServer` 门、请求期的
 * {@link admissionRejection}（`peer` 或 `connection.admit(req)` 的裁决）、仅 GET
 * —— 判据是一个函数，不是一条规则的两份实现。
 *
 * ★ 挂载门只管 `webServer` 一个服务（0.6.2 起）。`connection` 不参与挂载：挂载时它可能
 * 还没激活，而挂载门等它会得到「两条路由都不注册」这种**比降级更差**的结局。
 * 裁决全部挪到请求期（`admissionRejection`，handler 第一句），缺席时如实 503。
 *
 * ★ 2026-12-08 真机纠正：0.6.2 曾断言「宿主 0.2.2-rc.2 删了 `connection.requestRejection`、
 * 改由平台在 handler 之前准入并把 `peer` 作第三参数交进来」。实测 `0.2.2-rc.5` **两半都不成立**：
 * `requestRejection` 还在（`dsh-client-connection/lib/index.js:737`），而 `WebRoute` 没有
 * `auth` 字段、handler 也只有 `(req, res)`（`dsh-host-webserver/src/index.ts:52-57`）—— 于是
 * 面板那条路由恒答 503。现在 handler 自己问 `connection.admit(req)`，两种宿主形状都能服务。
 *
 * Serve `GET /team-link/export?session=<id>&format=md|json` downloads.
 *
 * §9.1.3 third site: the same time-of-activation race as the policy store. The
 * route used to be registered only if `webServer` happened to be active at
 * apply time; today it usually is (the absence of this function's warn in the
 * logs is the evidence), but the ordering is not guaranteed by anything. So the
 * service is taken through the same late-attach pattern — immediate try, then
 * `ctx.inject(["webServer"], …)` — while the pre-existing degradation stands:
 * no `webServer` ever ⇒ one warn, no route, and the export tool keeps working.
 *
 * 批次 1 (§4.1) added the SECOND half of that contract: the route is only
 * reachable through admission. That decision belongs to the handler's first
 * statement ({@link admissionRejection}): a host that hands in `peer` is obeyed,
 * one that does not (0.2.2-rc.5, whose `WebRoute` has no `auth` and no third
 * argument) is asked through `connection.admit(req)`, and only an unanswered
 * question becomes 503. So "no admission" means "no bytes" inside the handler
 * rather than "no route" at mount time. §5 B2 still holds: there is no window
 * in which the route serves an unadmitted request.
 */
export function registerReadRoutes(ctx, policy) {
	/**
	 * Mount the route on the context that actually holds the service.
	 *
	 * Returns WHY it did or did not mount (评审 round-3 🔵 #4), the same reason-code
	 * shape `attachFrom` uses for the settings seam, so the activation warn below
	 * is driven by the ONE read this function performs. The pre-fix branch read
	 * `ctx.get("webServer")` a second time just to pick its wording; a provider
	 * that went active between the two reads made the line say "no register()"
	 * about a service that has one (and the injection below still mounted the
	 * route), i.e. the line described a state that was never true.
	 *
	 * - `"mounted"` — a live, ADMITTED route, registered on `target`'s fiber;
	 * - `"no-register"` — there IS a webServer service here without `register()`;
	 * - `"not-active"` — nothing to take from this context.
	 *
	 * ★ 挂载门只等 `webServer`：批次 1 那条「还要求 `connection` 的
	 * `requestRejection` 在场」的挂载前置条件**已删除**（0.6.2）。理由与版本无关，也与
	 * 宿主是否删过那个方法无关 —— 挂载期问不到结论就整条路由消失，比降级更差。裁决改到
	 * 请求期由 `admissionRejection` 完成：它有 `peer` 用 `peer`，没有就问
	 * `connection.admit(req)`，再没有就 503。§5 B2 的形状不变 —— 每个 reason code
	 * 仍然意味着「没有路由」，绝不意味着「一条没人守的路由」。
	 */
	function mount(target) {
		const webServer = target.get?.("webServer");
		if (webServer === undefined) return "not-active";
		if (typeof webServer.register !== "function") return "no-register";
		// §4.1 ①: read through the same runtime channel as `webServer` — never the
		// module-level `inject` array, which would gate the WHOLE plugin on this one
		// optional service (§5 B1). `connection` 不再参与这个判断（见上面那段）。
		// The effect belongs to the context the service was found on, so a
		// late-attached route is disposed with its own injection fiber.
		target.effect(() => webServer.register({
			kind: "exact",
			path: "/team-link/export",
			// 两代事实并列（FR-4 纠正旧注释）：**0.3.0-rc.1 起** `WebRoute` 有
			//   `auth?: WebAuthenticationRule`，dispatch 前走 `webserver/authorize` 瀑布
			//   （默认策略 `required`）—— 平台**真的读它**，并据此准入、把 `peer` 交给 handler；
			//   **0.2.2-rc.5** 的 `WebRoute` 没有 `auth` 字段，平台不读也不在路由前准入。
			//   所以它既是老宿主的说明性声明，也是新宿主的**第一道门**；handler 第一句只兜
			//   「平台没裁决过」的那种请求（peer 缺席 ⇒ 问 `connection`）。
			auth: "required",
			handler: async (req, res, peer) => {
				try {
					// §4.1 ②: 它是 handler 的第一句 —— 拒绝发生在读任何字节之前（§5 B2）。
					// ★ FR-4（0.3.0 适配 · D9）：宿主自己按 `auth: "required"` 在 dispatch 前裁决，
					//   被准入的请求把 `peer` 作第三参数交进来（`WebRoute.handler(req, res, peer?)`）
					//   ⇒ **peer 在场即视为已准入**，不再二次裁决。老宿主（0.2.2-rc.5）没有 auth
					//   执行面、peer 恒 undefined ⇒ 落回兜底：问 `connection.admit(request)`，
					//   仍问不出结论才 503。见 `admissionRejection`。
					if (peer === undefined || peer === null) {
						const rejection = admissionRejection(target.get?.("connection"), req);
						if (rejection !== null) {
							// 401/403 是 `connection` 给的裁决（未认证 / 跨站 Host・Origin），503 是
							// 「根本没问出结论」（服务缺席、形状不认、或它自己抛了）。三句沿用平台措辞。
							res.writeHead(rejection);
							res.end(rejection === 401 ? "unauthorized" : rejection === 403 ? "forbidden" : "unavailable");
							return;
						}
					}
					// §4.1 ③: the method whitelist, the shape the platform's own routes use
					// (405 + `allow`). This is a download endpoint: it serves GET, and every
					// other method is refused before any session is read.
					if (req.method !== "GET") {
						res.writeHead(405, { allow: "GET" });
						res.end();
						return;
					}
					const url = new URL(req.url ?? "/", "http://localhost");
					const sessionId = url.searchParams.get("session") ?? "";
					const format = url.searchParams.get("format") === "json" ? "json" : "md";
					if (sessionId === "") {
						res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
						res.end("missing ?session=<sessionId>");
						return;
					}
					const { session, events } = await ctx.sessionQuery.readSession(sessionId);
					const title = await titleOf(ctx, sessionId);
					// The id reaches a response header, so keep it to a filename-safe shape.
					// Same invariant as the export tool's artifact names (评审 #2).
					const downloadName = fileSafeSessionId(sessionId);
					if (format === "json") {
						const body = jsonExportText(session, events, title);
						res.writeHead(200, {
							"content-type": "application/json; charset=utf-8",
							"content-disposition": `attachment; filename="${downloadName}.json"`,
						});
						res.end(body);
						return;
					}
					const body = renderSessionMarkdown(session, events, title);
					res.writeHead(200, {
						"content-type": "text/markdown; charset=utf-8",
						"content-disposition": `attachment; filename="${downloadName}.md"`,
					});
					res.end(body);
				} catch (error) {
					res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
					res.end(wellFormed(`export failed: ${describeError(error)}`));
				}
			},
		}), "team-link: export route");
		// §C1（客户端面批）的第二条读路由：**只读**团队面板载荷。门与导出路由**逐字同一套**
		// —— 同一次 mount()、同一个 admissionRejection、同一条「仅 GET」、同一条 `auth: "required"`。
		target.effect(() => webServer.register({
			kind: "exact",
			path: PANEL_ROUTE_PATH,
			// 与导出路由**同一套门**（两代事实见上面那条注释）：0.3.0-rc.1 由平台按 auth 准入并把
			//   peer 交进来（peer 在场 ⇒ 不再二次裁决）；0.2.2-rc.5 平台不读 auth ⇒ handler 自己问
			//   `connection`（兜底）。路由路径、响应体与 auth 声明都未动。
			auth: "required",
			handler: async (req, res, peer) => {
				try {
					if (peer === undefined || peer === null) {
						const rejection = admissionRejection(target.get?.("connection"), req);
						if (rejection !== null) {
							res.writeHead(rejection);
							res.end(rejection === 401 ? "unauthorized" : rejection === 403 ? "forbidden" : "unavailable");
							return;
						}
					}
					if (req.method !== "GET") {
						res.writeHead(405, { allow: "GET" });
						res.end();
						return;
					}
					const url = new URL(req.url ?? "/", "http://localhost");
					const sessionId = url.searchParams.get("session") ?? "";
					const offsetRaw = url.searchParams.get("offset");
					let offset;
					if (offsetRaw !== null && offsetRaw !== "") {
						offset = Number(offsetRaw);
						// 越界/非整数在这里就拒（4xx + 可读原因）：面板把它显示成「面板数据不可用」，
						// 而不是静默给一页空数据（N2：不静默截断、不静默补零）。
						if (!Number.isInteger(offset) || offset < 0) {
							res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
							res.end(JSON.stringify({ ok: false, error: "offset 必须是 ≥0 的整数（收到 " + preview(String(offsetRaw), 40) + "）。" }));
							return;
						}
					}
					const payload = await buildPanelPayload(ctx, policy, { sessionId, offset });
					if (payload.error !== undefined) {
						res.writeHead(400, { "content-type": "application/json; charset=utf-8" });
						res.end(JSON.stringify({ ok: false, error: payload.error }));
						return;
					}
					res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
					res.end(JSON.stringify(payload));
				} catch (error) {
					res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
					res.end(JSON.stringify({ ok: false, error: "面板读取失败：" + describeError(error) }));
				}
			},
		}), "team-link: panel route");
		// ★ D7（§四 · §五）：**写**路由 —— 提醒设置。与上面两条读路由**同一套门**（同一个 mount()、
		//   同一个 admissionRejection、同一条 auth: "required"），只有两处不同：只认 POST、且写盘。
		//   权限：调用方必须是该团队的**现任成员**（roles[].current === 调用方），否则 403 并说清原因。
		//   写盘走 policy.update（与工具面同一个 store），只改目标团队的 alerting；成功后追加 decisions.md 一行。
		target.effect(() => webServer.register({
			kind: "exact",
			path: ALERTING_ROUTE_PATH,
			// 与两条读路由同一句说明性声明（两代事实见 panel 路由上面那段注释）。
			auth: "required",
			handler: async (req, res, peer) => {
				const respondJson = (status, payload) => {
					try {
						res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
						res.end(JSON.stringify(payload));
					} catch {
						/* a torn response is not a reason to throw out of the handler */
					}
				};
				try {
					// 准入是第一句：拒绝发生在读任何字节之前（§5 B2 的同一道栅栏）。
					if (peer === undefined || peer === null) {
						const rejection = admissionRejection(target.get?.("connection"), req);
						if (rejection !== null) {
							res.writeHead(rejection);
							res.end(rejection === 401 ? "unauthorized" : rejection === 403 ? "forbidden" : "unavailable");
							return;
						}
					}
					if (req.method !== "POST") {
						res.writeHead(405, { allow: "POST" });
						res.end();
						return;
					}
					const url = new URL(req.url ?? "/", "http://localhost");
					const sessionId = url.searchParams.get("session") ?? "";
					if (sessionId === "") {
						respondJson(400, { ok: false, error: "missing ?session=<sessionId>（写面要知道是谁在改这一份提醒设置）" });
						return;
					}
					const body = await readAlertingBody(req, ALERTING_BODY_LIMIT);
					if (body.error !== undefined) {
						respondJson(body.status, { ok: false, error: body.error });
						return;
					}
					let parsed;
					try {
						parsed = JSON.parse(body.text);
					} catch (error) {
						respondJson(400, { ok: false, error: "body 不是合法 JSON（" + describeError(error) + "）" });
						return;
					}
					if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
						respondJson(400, { ok: false, error: "body 必须是 JSON 对象（五个字段：silentMinutes / nearRatio / remindEveryMinutes / muted / hiddenMembers，外加 team）" });
						return;
					}
					const teamName = typeof parsed.team === "string" ? parsed.team.trim() : "";
					if (teamName === "") {
						respondJson(400, { ok: false, error: "body 必须带 team（团队名）—— 提醒设置是按团队存的" });
						return;
					}
					const view = policy.get();
					const team = view.teams.find((candidate) => candidate.name === teamName) ?? null;
					if (team === null) {
						respondJson(404, { ok: false, error: "团队 " + preview(teamName, 60) + " 不在注册表中" });
						return;
					}
					// 权限（§四）：该队**任一现任成员**可写 —— 这是显示偏好、可逆、非信任写。
					if (!team.roles.some((entry) => entry.current === sessionId)) {
						respondJson(403, { ok: false, error: "调用方 " + preview(sessionId, 60) + " 不是团队 " + team.name + " 的现任成员（roles[].current 里没有它）—— 提醒设置只能由本队现任成员修改" });
						return;
					}
					// ---- 校验在任何副作用之前：非法 ⇒ 400 + 逐条原因 + **零写入** ----
					const wanted = normalizeAlertingPatch(team.alerting, parsed);
					if (wanted.error !== undefined) {
						respondJson(400, { ok: false, error: "写入失败：" + wanted.error + "。本次零写入（settings 与 decisions.md 都未动）。" });
						return;
					}
					const before = team.alerting;
					try {
						await policy.update({ teams: view.teams.map((entry) => (entry.name === team.name ? { ...entry, alerting: wanted.alerting } : entry)) });
					} catch (error) {
						respondJson(500, { ok: false, error: "写入设置失败（" + describeError(error) + "）" });
						return;
					}
					const written = policy.get().teams.find((candidate) => candidate.name === team.name) ?? { ...team, alerting: wanted.alerting };
					// 留痕（恰好一行）：失败只留一行日志，不改写「设置已成功」这个事实。
					const trail = await appendAlertingDecision(written, sessionId, before, written.alerting);
					if (trail.ok !== true) {
						try {
							ctx.logger?.warn?.("team-link: alerting decisions row not written — " + trail.reason);
						} catch {
							/* logging is best-effort */
						}
					}
					respondJson(200, { ok: true, team: written.name, alerting: written.alerting });
				} catch (error) {
					// 「任何异常 500 + 可读原因，**不抛**」——这个 catch 自己也不许抛。
					respondJson(500, { ok: false, error: "提醒设置写入失败：" + describeError(error) });
				}
			},
		}), "team-link: alerting route");
		return "mounted";
	}

	/** The one activation line's wording, from a reason code (§9.1.3 ①②, §4.1 ①).
	 * Each gap names ITSELF: a window that says "no register()" about a service
	 * that has one is exactly the class of lying line the reason-code shape was
	 * introduced to remove. */
	const describeMountFailure = (reason) => {
		if (reason === "no-register") return "no register()";
		return "not yet active";
	};

	// ① Fast path — webServer already active (the normal case on this host).
	const mountReason = mount(ctx);
	if (mountReason === "mounted") return;
	// ② Not available (yet): one warn for the activation window, and wait for the
	// provider instead of sampling it once. Unlike `settings` there is no tool
	// call to retry from, so the injection is the whole retry story here.
	let warned = false;
	const warnUnavailable = (detail) => {
		if (warned) return;
		warned = true;
		// §C1 起这条降级线覆盖**读路由**（导出 ＋ 只读面板），D7 起再加上**写路由**（提醒设置）：
		// 三条共用同一套门（同一次 mount），缺席也是一起缺席 —— 所以说出口的必须是全部三条面
		// （只说导出会把另外两条的缺口说成「没事」）。
		ctx.logger?.warn?.(`${PLUGIN_LABEL}: webServer service unavailable at activation (${detail}) — 三条路由（header export button · GET ${PANEL_ROUTE_PATH} 只读团队面板 · POST ${ALERTING_ROUTE_PATH} 提醒设置）都未挂载；导出工具本身照常工作，面板会如实显示「面板数据不可用」，提醒设置只剩工具面 team_link_roster action=alerting。`);
	};
	if (typeof ctx.inject === "function") {
		// §4.1 ①：只等 `webServer` 一个服务。`connection` 不是这条路由的依赖 —— 挂载等它
		// 只会让路由在它缺席时**整体消失**，而请求期问不到结论只是 503（可诊断的降级）。
		// cordis 在依赖激活的那一刻跑回调，所以晚挂的 webServer 仍然会被接上。
		ctx.inject(["webServer"], (child) => {
			const childReason = mount(child);
			if (childReason !== "mounted") warnUnavailable(describeMountFailure(childReason));
		});
	}
	warnUnavailable(describeMountFailure(mountReason));
}

// ---------------------------------------------------------------------------
// plugin entry
// ---------------------------------------------------------------------------
