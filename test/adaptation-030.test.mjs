#!/usr/bin/env node
// ---------------------------------------------------------------------------
// 定向断言：DSH 0.3.0-rc.1 适配 · 批 1（0.7.0）
// 设计档：docs/2026-12-12-host-0.3.0-adaptation-design.md §八 A1–A5 + A9
// 需求档 §七 的执行约束：**只跑本脚本**（外加 node --check）；不跑
// host-half.test.mjs 与 client-half.test.mjs —— 防 OOM。
//
// 判据面（逐条对应设计档 §八）：
//   A1  package.json 的每一条 @deepseek-ai/dsh-* peer 都含 ^0.3.0-rc.1 分支
//   A2  lib/index.js 的 sessionReferenceResolver.prepare( 调用点恰 5 实参、第 4 个是 route
//   A3  夹具提供 getProjections 时，投影取值读面一次都不调 stateOf（夹具计数）
//   A4  服务/字段缺席时三处读面都不抛、返回降级值（负向断言）
//   A5  两条读路由仍声明 auth: "required"，handler 仍接受第三参 peer
//   A9  任务台账里 t-22 / t-23 **在册**且各带非占位 check（状态可变、存在性不可；台账缺失则 SKIP）
//
// 用法：node test/adaptation-030.test.mjs   （退出码 0 = 全绿）
// ---------------------------------------------------------------------------

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");

const results = [];
let failed = 0;

function assert(condition, message) {
	if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, label) {
	if (actual !== expected) throw new Error(label + "：期望 " + JSON.stringify(expected) + "，实得 " + JSON.stringify(actual));
}

/** 跑一条断言：抛错即 FAIL（并把错误原文打进 stdout，便于「修复前必红」留证）。 */
async function check(name, fn) {
	try {
		await fn();
		results.push({ name, ok: true });
		console.log("PASS " + name);
	} catch (error) {
		failed += 1;
		const detail = error instanceof Error ? error.message : String(error);
		results.push({ name, ok: false, detail });
		console.log("FAIL " + name + " — " + detail);
	}
}

function read(relative) {
	return readFileSync(path.join(ROOT, relative), "utf8");
}

function pathToFileUrl(relative) {
	return new URL("../" + relative, import.meta.url).href;
}

// ---------------------------------------------------------------------------
// 源码级工具（A2 / A4 用）：抽函数体、切顶层实参
// ---------------------------------------------------------------------------

/** 从源码里摘出一个具名函数声明（含参数表与函数体），用于在无法 import 的入口档上做行为断言。 */
function extractFunction(source, name) {
	const marker = "function " + name + "(";
	const start = source.indexOf(marker);
	if (start < 0) throw new Error("源码里找不到函数声明 " + name);
	const braceStart = source.indexOf("{", start);
	if (braceStart < 0) throw new Error("函数 " + name + " 没有函数体");
	let depth = 0;
	for (let index = braceStart; index < source.length; index += 1) {
		const char = source[index];
		if (char === "{") depth += 1;
		else if (char === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(start, index + 1);
		}
	}
	throw new Error("函数 " + name + " 的函数体未闭合");
}

/** 切顶层逗号（忽略 () [] {} 与字符串内部），返回实参文本数组。 */
function splitTopLevelArguments(text) {
	const args = [];
	let current = "";
	let depth = 0;
	let quote = null;
	for (let index = 0; index < text.length; index += 1) {
		const char = text[index];
		if (quote !== null) {
			current += char;
			if (char === "\\") {
				current += text[index + 1] ?? "";
				index += 1;
			} else if (char === quote) {
				quote = null;
			}
			continue;
		}
		if (char === "\"" || char === "'" || char === "\u0060") {
			quote = char;
			current += char;
			continue;
		}
		if (char === "(" || char === "[" || char === "{") {
			depth += 1;
			current += char;
			continue;
		}
		if (char === ")" || char === "]" || char === "}") {
			depth -= 1;
			current += char;
			continue;
		}
		if (char === "," && depth === 0) {
			args.push(current.trim());
			current = "";
			continue;
		}
		current += char;
	}
	if (current.trim() !== "") args.push(current.trim());
	return args;
}

/** 取一个调用点的平衡括号内文本。 */
function extractCallArguments(source, marker) {
	const start = source.indexOf(marker);
	if (start < 0) throw new Error("源码里找不到调用点 " + marker);
	// marker 以 "(" 结尾 ⇒ 从这个左括号本身开始做平衡（depth 从 0 起：先看到 "(" 变 1）。
	const open = start + marker.length - 1;
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (char === "(") depth += 1;
		else if (char === ")") {
			depth -= 1;
			if (depth === 0) return source.slice(open + 1, index);
		}
	}
	throw new Error("调用点 " + marker + " 的括号未闭合");
}

// ---------------------------------------------------------------------------
// 夹具：投影读面（A3 的两个面：sections.js 的三处取值 + read-surface.js 的名册）
// ---------------------------------------------------------------------------

// ★ 夹具形状 = 宿主 **wire view**（getProjections/snapshot 的 values[key]），不是 stateOf 的原始状态：
//   tokenUsage 的 wire view 就是四桶对象本身（usage-projection.ts:143 `view: state => state.totals`，
//   没有 { totals } 外壳）；subagentCatalog 的 wire view 是条目数组 {id, createdAt, mode, label?, name?}
//   （catalog.ts:120-128）——宿主不产 activity 字段（名册状态格因此恒 inactive，另案处理）。
const PROJECTION_VALUES = {
	contextPressure: { contextWindow: 200000, pressureTokens: 50000 },
	tokenUsage: { uncachedInputTokens: 1200, outputTokens: 300, cacheReadTokens: 0, cacheWriteTokens: 0 },
	sessionStats: { turns: 3 },
	subagentCatalog: [{ id: "teammate-1", createdAt: "2026-12-13T00:00:00.000Z", mode: "continuable", label: "worker" }],
};

/** 一个「新宿主」形状的 projections：有 getProjections，也有 stateOf（后者必须一次都不被调）。 */
function projectionsFixture(counter) {
	return {
		getProjections(_session, keys) {
			counter.getProjections += 1;
			const values = {};
			for (const key of Array.isArray(keys) ? keys : []) {
				if (Object.hasOwn(PROJECTION_VALUES, key)) values[key] = PROJECTION_VALUES[key];
			}
			return { values };
		},
		stateOf() {
			counter.stateOf += 1;
			throw new Error("A3：getProjections 在场时不得调用 stateOf");
		},
	};
}

function contextOf(serviceMap) {
	return { get: (name) => serviceMap[name] };
}

// ---------------------------------------------------------------------------
// A1 — peer 区间
// ---------------------------------------------------------------------------
await check("A1 peer 区间：每条 @deepseek-ai/dsh-* peer 都含 ^0.3.0-rc.1 分支（且 cordis 未动）", () => {
	const pkg = JSON.parse(read("package.json"));
	const peers = pkg.peerDependencies ?? {};
	const dshPeers = Object.entries(peers).filter(([name]) => name.startsWith("@deepseek-ai/dsh"));
	assert(dshPeers.length > 0, "package.json 没有任何 dsh-* peer，无法验证本批声明面");
	const missing = [];
	for (const [name, range] of dshPeers) {
		assertEqual(typeof range, "string", name + " 的 peer 区间类型");
		const branches = range.split("||").map((branch) => branch.trim());
		if (!branches.includes("^0.3.0-rc.1")) missing.push(name + " => " + range);
	}
	assert(missing.length === 0, "以下 peer 缺 ^0.3.0-rc.1 分支：" + missing.join("；"));
	assertEqual(peers["@deepseek-ai/cordis"], "^4.0.1", "cordis 区间必须原样不动（它不是 dsh-* 前缀，闸门不看）");
	console.log("      dsh-* peers = " + dshPeers.length + "（" + dshPeers.map(([name]) => name).join(", ") + "）");
});

// ---------------------------------------------------------------------------
// A2 — 深链 prepare 5 参
// ---------------------------------------------------------------------------
await check("A2 深链 prepare：调用点恰 5 个实参且第 4 个是 route", () => {
	const source = read("lib/index.js");
	const args = splitTopLevelArguments(extractCallArguments(source, "ctx.sessionReferenceResolver.prepare("));
	console.log("      prepare 实参 = [" + args.join(" | ") + "]");
	assertEqual(args.length, 5, "prepare 实参个数（宿主签名 prepare(agent, content, references, route, signal?)）");
	assertEqual(args[3], "route", "第 4 个实参（route 位）");
	assertEqual(args[4], "signal", "第 5 个实参（signal 位）");
});

// ---------------------------------------------------------------------------
// A3 — 投影读面：getProjections 在场时不调 stateOf
// ---------------------------------------------------------------------------
await check("A3 投影读面：夹具提供 getProjections 时投影取值读面一次都不调 stateOf", async () => {
	const { renderResourceLine, currentTurnOf, readSessionUsage } = await import(pathToFileUrl("lib/sections.js"));
	const { probeAgentTeams } = await import(pathToFileUrl("lib/read-surface.js"));
	const counter = { getProjections: 0, stateOf: 0 };
	const projections = projectionsFixture(counter);
	const session = { header: { id: "session-fixture-1" } };
	const ctx = contextOf({ sessionProjections: projections });
	const agent = { session };

	// ① sections.js 的三处取值（contextPressure / tokenUsage / sessionStats）
	const line = renderResourceLine(ctx, agent);
	assert(typeof line === "string" && line.includes("第 3 轮"), "资源行应读到 sessionStats.turns=3，实得：" + line);
	// ★ 实施期追加的回归锁（修前必红已录）：tokenUsage 的 wire 形状（无 { totals } 外壳）下
	//   「累计」必须仍读得到（1.5K = 1200+300），而不是退化成「未知」——这是 getProjections
	//   换代最容易被外壳吃掉的读数（修前实测：累计 ≈未知 · totalTokens undefined）。
	assert(typeof line === "string" && line.includes("累计 ≈1.5K"), "资源行的累计必须在 tokenUsage wire 形状（无 totals 外壳）下仍读得到，实得：" + line);
	// ② sections.js 的回合号读（currentTurnOf）
	assertEqual(currentTurnOf(ctx, agent), 3, "currentTurnOf 必须读到 turns=3");
	// ③ read-surface.js 的名册读（teamRosterOf → subagentCatalog）
	const probeCtx = contextOf({
		sessionProjections: projections,
		agentTeams: { isEnabled: () => true },
		subagents: { rootOf: () => ({ session: { header: { id: "root" } } }) },
	});
	const probe = probeAgentTeams(probeCtx, agent);
	assert(probe.readable === true, "名册探测应可读，实得：" + JSON.stringify(probe.reason));
	assert(probe.members.some((member) => member.id === "teammate-1"), "名册应含 subagentCatalog 的 teammate-1，实得：" + JSON.stringify(probe.members));
	assertEqual(counter.stateOf, 0, "stateOf 调用次数（getProjections 在场时必须为 0）");
	assert(counter.getProjections > 0, "getProjections 应至少被调用一次（证明读面走的是新分支）");
	console.log("      getProjections calls = " + counter.getProjections + " · stateOf calls = " + counter.stateOf);

	// ④ 第 ⑧ 段的读面（readSessionUsage）：设计档 §九 要求新宿主上 stateOf 一次都不调 ——
	//    该档三读计入设计档 §十三-2 的「8 处取值」实测（原评审轮的「5 处」计数已由当次源码实测取代），
	//    同属 FR-3、同一 helper。夹具计数与上面同一个口径：stateOf 在场但必须 0 次。
	const usageCounter = { getProjections: 0, stateOf: 0 };
	// readSessionUsage 读的是 ctx.agents（属性面），不是 ctx.get("agents") —— 两边都给上。
	const usageCtx = { get: (name) => ({ sessionProjections: projectionsFixture(usageCounter) })[name], agents: { get: () => ({ session }) } };
	const usage = readSessionUsage(usageCtx, "session-fixture-1");
	assertEqual(usage.available, true, "readSessionUsage.available");
	assertEqual(usage.turns, 3, "readSessionUsage.turns");
	assertEqual(usage.totalTokens, 1500, "readSessionUsage.totalTokens（四桶求和）");
	assertEqual(usageCounter.stateOf, 0, "readSessionUsage 的 stateOf 调用次数（必须为 0）");
	console.log("      readSessionUsage：getProjections=" + usageCounter.getProjections + " · stateOf=" + usageCounter.stateOf);
});

await check("A3 错误语义：getProjections/snapshot 的自有 error 键仍走旧 stateOf 的抛错降级", async () => {
	const { projectionValue, renderResourceLine } = await import(pathToFileUrl("lib/sections.js"));
	const failure = new Error("fold failed");
	for (const face of ["getProjections", "snapshot"]) {
		const projections = { [face]: () => ({ values: { contextPressure: { contextWindow: 100, pressureTokens: 1 } }, error: failure }) };
		let threw = false;
		try { projectionValue(projections, {}, "contextPressure"); } catch (error) { threw = error === failure; }
		assert(threw, face + " 必须重新抛出 snapshot.error，不能把失败投影当正常读数");
		const line = renderResourceLine({ get: () => projections }, { session: {} });
		assert(line.includes("投影读取抛错") && line.includes("fold failed"), face + " 的资源行降级文案不符：" + line);
	}
});

await check("A3 老宿主分支：只有 snapshot、无 getProjections 时走 snapshot 且 stateOf 零调用", async () => {
	const { projectionValue } = await import(pathToFileUrl("lib/sections.js"));
	const counter = { snapshot: 0, stateOf: 0 };
	const projections = {
		snapshot: () => { counter.snapshot += 1; return { values: { contextPressure: { contextWindow: 200, pressureTokens: 2 } } }; },
		stateOf: () => { counter.stateOf += 1; throw new Error("只有 snapshot 时不得调用 stateOf"); },
	};
	const value = projectionValue(projections, {}, "contextPressure");
	assertEqual(value.contextWindow, 200, "snapshot 分支读值");
	assertEqual(counter.stateOf, 0, "stateOf 调用次数（老宿主分支也必须是 0）");
	assertEqual(counter.snapshot, 1, "snapshot 调用次数");
});

// ---------------------------------------------------------------------------
// A4 — 服务/字段缺席：都不抛、返回降级值
// ---------------------------------------------------------------------------
await check("A4 缺席降级：projections / connection / modelSelection 缺位时三处都不抛", async () => {
	const { renderResourceLine, currentTurnOf, readSessionUsage } = await import(pathToFileUrl("lib/sections.js"));
	const { admissionRejection } = await import(pathToFileUrl("lib/read-surface.js"));
	const absentCtx = contextOf({});
	const agent = { session: { header: { id: "session-fixture-2" } } };

	// ① projections 缺席
	const line = renderResourceLine(absentCtx, agent);
	assert(typeof line === "string" && line.includes("不可读"), "资源行应降级为「不可读」，实得：" + line);
	assertEqual(currentTurnOf(absentCtx, agent), undefined, "currentTurnOf 降级值");
	assertEqual(readSessionUsage(absentCtx, "session-fixture-2").available, false, "readSessionUsage.available 降级值");

	// ② connection 缺席（两条路由的准入兜底）
	const request = { method: "GET", headers: {}, url: "/team-link/panel" };
	assertEqual(admissionRejection(undefined, request), 503, "connection 缺席 ⇒ 503");
	assertEqual(admissionRejection(null, request), 503, "connection 为 null ⇒ 503");

	// ③ modelSelection 缺席 ⇒ referenceRouteOf 返回 null（入口档不能直接 import，故按源码抽函数求值）
	const source = read("lib/index.js");
	const referenceRouteOf = new Function("return (" + extractFunction(source, "referenceRouteOf") + ");")();
	assertEqual(typeof referenceRouteOf, "function", "referenceRouteOf 类型");
	assertEqual(referenceRouteOf(undefined), null, "modelSelection=undefined ⇒ null");
	assertEqual(referenceRouteOf(null), null, "modelSelection=null ⇒ null");
	assertEqual(referenceRouteOf({}), null, "缺 provider/model ⇒ null");
	assertEqual(referenceRouteOf({ provider: "", model: "m" }), null, "空 provider ⇒ null");
	assertEqual(referenceRouteOf({ provider: "p", model: "" }), null, "空 model ⇒ null");
	assertEqual(referenceRouteOf({ provider: 42, model: "m" }), null, "非字符串 provider ⇒ null");
	const route = referenceRouteOf({ provider: "p", model: "m", reasoningEffort: "low" });
	assertEqual(JSON.stringify(route), JSON.stringify({ provider: "p", model: "m" }), "合法 route 只挑 provider/model");

	// ④ 调用点确实用了它，并且 null 分支被显式挡住
	assert(source.includes("referenceRouteOf(modelSelection)"), "监听器必须用 modelSelection 求 route");
	assert(/route === null/.test(source), "route === null 必须有显式分支（跳过引用准备）");
});

// ---------------------------------------------------------------------------
// A5 — 路由声明面
// ---------------------------------------------------------------------------
await check("A5 路由：auth/第三参声明不变，peer 优先且 null/undefined 都不绕过准入", async () => {
	const { registerReadRoutes } = await import(pathToFileUrl("lib/read-surface.js"));
	const routes = [];
	const ctx = {
		get: (name) => name === "webServer" ? { register(route) { routes.push(route); return () => {}; } } : undefined,
		effect(fn) { fn(); },
		logger: { warn() {} },
		sessionQuery: {},
	};
	registerReadRoutes(ctx, {});
	// ★ 2026-12-14 批 D7 之后改准：读路由 2 条（export / panel）＋ 写路由 1 条（POST /team-link/alerting）⇒ 3 条。
	//   「读路由 2 → 3」是**多了一条写路由**，不是读路由的声明面变了；下面把两类分开验。
	assertEqual(routes.length, 3, "实际注册的路由数（2 条读 + 1 条写：D7 的 /team-link/alerting）");
	assert(routes.every((route) => route.kind === "exact" && route.auth === "required" && route.handler.length === 3), "路由声明面不符（三条都该是 exact / auth:required / 三参 handler）");
	const readRoutes = routes.filter((route) => route.path !== "/team-link/alerting");
	const writeRoute = routes.find((route) => route.path === "/team-link/alerting");
	assertEqual(readRoutes.length, 2, "两条读路由仍在（export / panel）");
	assert(writeRoute !== undefined, "写路由 /team-link/alerting 必须注册");
	async function statusWith(route, peer, method) {
		let status;
		await route.handler({ method: method ?? "POST", url: route.path }, { writeHead(code) { status = code; }, end() {} }, peer);
		return status;
	}
	for (const route of readRoutes) {
		assertEqual(await statusWith(route, { id: "peer" }), 405, route.path + "：已准入 peer 应到 GET 方法门");
		assertEqual(await statusWith(route, undefined), 503, route.path + "：undefined peer 不得绕过准入");
		assertEqual(await statusWith(route, null), 503, route.path + "：null peer 不得绕过准入");
	}
	// 写路由：只认 POST ⇒ GET 走到方法门 405；peer 缺席 / null 与读路由同一套准入兜底（503）。
	assertEqual(await statusWith(writeRoute, { id: "peer" }, "GET"), 405, "写路由：GET 应为 405（只认 POST）");
	assertEqual(await statusWith(writeRoute, undefined, "POST"), 503, "写路由：undefined peer 不得绕过准入");
	assertEqual(await statusWith(writeRoute, null, "POST"), 503, "写路由：null peer 不得绕过准入");
});

// ---------------------------------------------------------------------------
// A9 — 台账可见性（批 2 / 批 3 已入账且带可执行 check）
// ---------------------------------------------------------------------------
function findLedger() {
	if (typeof process.env.TEAM_LINK_TASKS_LEDGER === "string" && process.env.TEAM_LINK_TASKS_LEDGER !== "") {
		return process.env.TEAM_LINK_TASKS_LEDGER;
	}
	let current = ROOT;
	for (let hop = 0; hop < 5; hop += 1) {
		const candidate = path.join(current, ".thincoder", "tasks.json");
		if (existsSync(candidate)) return candidate;
		const parent = path.dirname(current);
		if (parent === current) break;
		current = parent;
	}
	return undefined;
}

function isPlaceholderCheck(checkText) {
	const text = String(checkText ?? "").trim();
	if (text.length < 10) return true;
	return /^(todo|tbd|待补|待填|占位)/i.test(text) || text.includes("占位") || text.toLowerCase().includes("placeholder");
}

await check("A9 台账：t-22 / t-23 在册且 check 非占位", () => {
	// 评审复核后的形态：账本是**本地状态**（.thincoder/ 不进仓），管线/CI 环境没有它是正常的 ⇒ SKIP；
	// 而「任务被删掉」「check 被改成占位」才是真缺陷，仍然会红。状态不参与断言 —— 批 2/批 3 一旦开工，
	// 它们本来就会从「待办」移动，把它写死会让这条锁随进度自然腐烂（本批自检发现的缺陷）。
	const ledgerPath = findLedger();
	if (ledgerPath === undefined) {
		console.log("      SKIP：本机没有 .thincoder/tasks.json（账本不进仓；存在性判据只在开发机上生效）");
		return;
	}
	const doc = JSON.parse(readFileSync(ledgerPath, "utf8"));
	assert(Array.isArray(doc.tasks), "台账缺 tasks 数组");
	const byId = new Map(doc.tasks.map((task) => [task.id, task]));
	for (const id of ["t-22", "t-23"]) {
		const task = byId.get(id);
		assert(task !== undefined, "台账里没有 " + id + "（批 2 / 批 3 必须留在册，不能被静默删除）");
		assert(!isPlaceholderCheck(task.check), id + " 的 check 是占位/空：" + JSON.stringify(task.check));
		console.log("      " + id + " [" + task.status + "] " + String(task.title).slice(0, 40) + " · check=" + String(task.check).length + " 字符");
	}
	console.log("      台账：" + ledgerPath + "（rev=" + doc.rev + "）");
});

// ---------------------------------------------------------------------------
// 汇总
// ---------------------------------------------------------------------------
const passed = results.length - failed;
console.log("");
console.log("定向断言（A1–A5 + A9）：PASS " + passed + " / " + results.length + " · FAIL " + failed);
console.log(failed === 0 ? "EXIT: 0（全绿）" : "EXIT: 1（有红项）");
process.exitCode = failed === 0 ? 0 : 1;
