#!/usr/bin/env node
// ---------------------------------------------------------------------------
// 定向断言：DSH 0.4.0-rc.1 适配（0.9.0 开发期）
// 对宿主 dsh-v0.4.0-rc.1 源码的读数与证据见 docs/verification-log.md 本轮小节。
//
// 判据面：
//   A1  package.json 每条 @deepseek-ai/dsh-* peer 叠加 ^0.4.0-rc.1 分支；
//       engines.dsh 仍是兼容 0.4.0-rc.1 的下界，cordis peer 不动。
//   A2  0.4 形状的 Workspace 没有 .path：createRootAgent 必须从
//       workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)
//       取规范化 cwd，写进 agents.create 的 meta.cwd，并把同一会话 attach 进工作区。
//   A3  旧宿主（0.3 及以前）的 Workspace.path 仍作为兼容回退：meta.cwd 取该 path。
//   A4  Workspace 既没有可用的 environments.mainDirectory 也没有 path 时，
//       在 agents.create 之前 fail-visible，绝不把调用方原始 cwd 冒充规范化结果。
//   A5  服务在场但 workspaceRegistry.create() resolve undefined 属形状断层；
//       不得当作「服务缺席」降级，必须在 agents.create 之前具名失败。
//
// 用法：node test/adaptation-040.test.mjs   （退出码 0 = 全绿）
// ---------------------------------------------------------------------------

import { readFileSync } from "node:fs";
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

// index.js 在求值时通过 wireTeamSessionCreation 注入 buildTeamSessionCreateOptions / teamSessionTitle 等。
// 必须先加载入口，再加载领域档；这是与真机相同的装配次序。
await import("../lib/index.js");
const { createRootAgent } = await import("../lib/team-session-creation.js");

const RAW_CWD = "C:\\raw\\workspace";
const NORMALIZED_CWD = "C:\\real\\workspace";
const ENV_ID = "env-main";
const SESSION_ID = "session-040";

function makeCreateFixture(mode) {
	const state = { createCalls: [], mainDirectoryCalls: [], attachCalls: [], detachCalls: [], warnings: [], createdOptions: undefined, disposed: 0 };
	const members = [];
	const methods = {
		get sessionIds() { return [...members]; },
		async attachSession(sessionId) { state.attachCalls.push(sessionId); if (!members.includes(sessionId)) members.push(sessionId); },
		async detachSession(sessionId) { state.detachCalls.push(sessionId); const at = members.indexOf(sessionId); if (at >= 0) members.splice(at, 1); },
	};
	let workspace;
	if (mode === "0.4") {
		workspace = {
			id: "workspace-1", defaultEnvironmentId: ENV_ID, title: "workspace", createdAt: 1, updatedAt: 1, ...methods,
		};
		// 0.4 的 Workspace 域对象没有 path；留一个会抛错的 getter 区分“读到了旧字段”与“根本没读”。
		Object.defineProperty(workspace, "path", { get() { throw new Error("0.4 Workspace.path was removed; plugin must not read it"); } });
	} else if (mode === "0.3") {
		workspace = { path: NORMALIZED_CWD, ...methods };
	} else if (mode === "broken") {
		workspace = { id: "workspace-broken", title: "broken", ...methods };
	}
	const registry = {
		get archivedSessionIds() { return []; },
		async create(cwd) { state.createCalls.push(cwd); return workspace; },
	};
	if (mode === "0.4") {
		registry.environments = {
			mainDirectory(environmentId) {
				state.mainDirectoryCalls.push(environmentId);
				if (environmentId !== ENV_ID) throw new Error("unknown environment " + environmentId);
				return NORMALIZED_CWD;
			},
		};
	}
	const ctx = {
		logger: { warn(...args) { state.warnings.push(args.map(String).join(" ")); } },
		get(name) { return name === "workspaceRegistry" ? registry : undefined; },
	};
	const rootCtx = {
		agents: {
			async create(options) {
				state.createdOptions = options;
				return {
					agent: { id: options.sessionId, session: { header: { id: options.sessionId } } },
					async dispose() { state.disposed += 1; },
				};
			},
		},
	};
	return { state, ctx, rootCtx };
}

const PLAN = { team: "team-040", provider: "deepseek", model: "deepseek-chat" };
const ENTRY = { role: "worker", sessionId: SESSION_ID };

// ---------------------------------------------------------------------------
// A1 — 包声明面
// ---------------------------------------------------------------------------
await check("A1 peer 区间：7 条 @deepseek-ai/dsh-* peer 均叠加 ^0.4.0-rc.1；engines/cordis 保持", () => {
	const pkg = JSON.parse(read("package.json"));
	const dshPeers = Object.keys(pkg.peerDependencies ?? {}).filter((name) => name.startsWith("@deepseek-ai/dsh-"));
	assertEqual(dshPeers.length, 7, "dsh-* peers 数量");
	for (const name of dshPeers) {
		const branches = String(pkg.peerDependencies[name]).split("||").map((part) => part.trim());
		assert(branches.includes("^0.4.0-rc.1"), name + " 的 peer 缺 ^0.4.0-rc.1 分支：" + pkg.peerDependencies[name]);
		assert(branches.includes("^0.3.0-rc.1"), name + " 丢掉了既有的 ^0.3.0-rc.1 分支");
	}
	assertEqual(pkg.engines?.dsh, ">=0.2.0-rc.1", "engines.dsh 下界（0.4 仍由 >= 下界覆盖）");
	assertEqual(pkg.peerDependencies["@deepseek-ai/cordis"], "^4.0.1", "cordis peer 不动（宿主 vendored 4.3.0 满足）");
});

// ---------------------------------------------------------------------------
// A2 — 新宿主 0.4：Workspace 无 path，规范化目录来自环境仓储
// ---------------------------------------------------------------------------
await check("A2 0.4 Workspace：meta.cwd = environments.mainDirectory(defaultEnvironmentId)，并 attach 同会话", async () => {
	const { state, ctx, rootCtx } = makeCreateFixture("0.4");
	const created = await createRootAgent(ctx, rootCtx, PLAN, ENTRY, RAW_CWD);
	assert(state.createdOptions !== undefined, "agents.create 未被调用");
	assertEqual(state.createCalls.length, 1, "workspaceRegistry.create 调用次数");
	assertEqual(state.createCalls[0], RAW_CWD, "workspaceRegistry.create 的入参应是调用方 cwd");
	assertEqual(state.mainDirectoryCalls.length, 1, "environments.mainDirectory 调用次数");
	assertEqual(state.mainDirectoryCalls[0], ENV_ID, "mainDirectory 的入参应是 workspace.defaultEnvironmentId");
	assertEqual(state.createdOptions.meta?.cwd, NORMALIZED_CWD, "agents.create.meta.cwd 必须是环境仓储的规范化目录");
	assertEqual(state.createdOptions.sessionId, SESSION_ID, "agents.create.sessionId");
	assertEqual(state.attachCalls.length, 1, "workspace.attachSession 调用次数");
	assertEqual(state.attachCalls[0], SESSION_ID, "attachSession 的会话 id");
	assertEqual(created.handle.agent.id, SESSION_ID, "返回的 handle 应是 agents.create 的那个会话");
	assertEqual(state.disposed, 0, "成功路径不应 dispose");
	assertEqual(state.detachCalls.length, 0, "成功路径不应 detach");
});

// ---------------------------------------------------------------------------
// A3 — 旧宿主 0.3：有 path、无 environments 时保持兼容
// ---------------------------------------------------------------------------
await check("A3 旧 Workspace 兼容：无 environments 时仍用 workspace.path 写 meta.cwd 并 attach", async () => {
	const { state, ctx, rootCtx } = makeCreateFixture("0.3");
	const created = await createRootAgent(ctx, rootCtx, PLAN, ENTRY, RAW_CWD);
	assert(state.createdOptions !== undefined, "agents.create 未被调用");
	assertEqual(state.createdOptions.meta?.cwd, NORMALIZED_CWD, "旧宿主应继续取 workspace.path");
	assertEqual(state.attachCalls.length, 1, "workspace.attachSession 调用次数");
	assertEqual(state.attachCalls[0], SESSION_ID, "attachSession 的会话 id");
	assertEqual(created.handle.agent.id, SESSION_ID, "返回的 handle");
	assertEqual(state.disposed, 0, "成功路径不应 dispose");
});

// ---------------------------------------------------------------------------
// A4 — 形状不完整时不静默退回原始 cwd
// ---------------------------------------------------------------------------
await check("A4 形状断层 fail-visible：既无 mainDirectory 也无 path 时，在 agents.create 之前报错", async () => {
	const { state, ctx, rootCtx } = makeCreateFixture("broken");
	let caught;
	try {
		await createRootAgent(ctx, rootCtx, PLAN, ENTRY, RAW_CWD);
	} catch (error) {
		caught = error;
	}
	assert(caught instanceof Error, "既无 environments.mainDirectory 也无 path 时应抛错（不能静默用原始 cwd 建会话）");
	assert(/workspace|工作区|规范化|mainDirectory|path/i.test(caught.message), "错误文案应点明工作区/规范化路径断层，实得：" + caught.message);
	assert(state.createdOptions === undefined, "规范化目录失败时绝不能调用 agents.create");
	assertEqual(state.attachCalls.length, 0, "规范化目录失败时不应 attachSession");
	assertEqual(state.disposed, 0, "未创建会话时不应 dispose");
});

// ---------------------------------------------------------------------------
// A5 — 服务在场但 create() resolve undefined 也不得当作服务缺席
// ---------------------------------------------------------------------------
await check("A5 服务在场但 create() resolve undefined：不得当作服务缺席，在 agents.create 之前具名失败", async () => {
	const { state, ctx, rootCtx } = makeCreateFixture("undefined");
	let caught;
	try {
		await createRootAgent(ctx, rootCtx, PLAN, ENTRY, RAW_CWD);
	} catch (error) {
		caught = error;
	}
	assert(caught instanceof Error, "workspaceRegistry.create() 返回 undefined（服务在场）时应抛错（不能静默用原始 cwd 建会话）");
	assert(/workspace|工作区|形状|规范化|mainDirectory|path/i.test(caught.message), "错误文案应点明工作区/规范化路径断层，实得：" + caught.message);
	assert(state.createdOptions === undefined, "规范化目录失败时绝不能调用 agents.create");
	assertEqual(state.attachCalls.length, 0, "规范化目录失败时不应 attachSession");
	assertEqual(state.disposed, 0, "未创建会话时不应 dispose");
});

console.log("");
console.log("定向断言（A1–A5）：PASS " + results.filter((row) => row.ok).length + " / " + results.length + " · FAIL " + failed);
if (failed > 0) {
	for (const row of results) if (!row.ok) console.log("  - " + row.name + " — " + row.detail);
	console.log("EXIT: 1（有红项）");
	process.exit(1);
}
console.log("EXIT: 0（全绿）");
