// Unit smoke test for the dsh-team-link browser half: loads the client
// bundle against a stubbed module loader/React and drives the relay-card gate.
//
// The gate is the risky part. A DSH 0.1.5 cross-session relay is published as
// `source = { kind: "agent-message", form: "relay", senderSessionId }` — the only
// shape the session-log migration admits — and upstream emits that SAME shape for
// adjacent-agent messages (bare-UUID ids, body `Agent <id> sent a message: …`).
// Kind + form alone therefore dresses foreign messages as this plugin's cards;
// these cases pin the `slp-` id discriminator (and its banner fallback) in place.
// Run after the node_modules junctions are in place (see README).
import { readFile } from "node:fs/promises";

let failures = 0;
/** Assertions executed in this run, printed at the end so the README figure is
 * checkable against the run instead of remembered (same rule as the host half,
 * §9.6 ⑧. */
let assertions = 0;
function check(label, cond) {
	assertions += 1;
	console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
	if (!cond) failures += 1;
}

// ---------------------------------------------------------------------------
// bundle harness: run lib/client.js against a stubbed loader, React and document
// ---------------------------------------------------------------------------

const SOURCE = await readFile(new URL("./lib/client.js", import.meta.url), "utf8");

/** The component instance whose hooks are being read, if any. Outside `mount()`
 * it stays null and every hook degrades to its initial value with no-op setters —
 * which is what keeps the plain `component(props)` calls below working. */
let currentInstance = null;
/** Elements whose `focus()` was called: §4.3.7's focus-return assertion reads
 * this instead of trusting the props. */
const focusCalls = [];

/** Minimal React stand-in: createElement returns an inspectable plain tree, plus a
 * tiny hook runtime so the stateful faces under test (the sidebar entry, the
 * dialog) can be DRIVEN — the entry opens on click, the search narrows the list,
 * a copy flashes — instead of being inspected at their initial state only. */
const React = {
	createElement(type, props, ...children) {
		const element = { type, props: props === null || props === undefined ? {} : props, children };
		const ref = element.props.ref;
		if (ref !== null && ref !== undefined && typeof ref === "object") ref.current = element;
		element.focus = () => { focusCalls.push(element); };
		return element;
	},
	useState(initial) {
		const value = typeof initial === "function" ? initial() : initial;
		if (currentInstance === null) return [value, () => {}];
		const instance = currentInstance;
		const index = instance.hookIndex++;
		if (!(index in instance.hooks)) instance.hooks[index] = value;
		return [instance.hooks[index], (next) => {
			instance.hooks[index] = typeof next === "function" ? next(instance.hooks[index]) : next;
			instance.render();
		}];
	},
	useRef(initial) {
		if (currentInstance === null) return { current: initial };
		const instance = currentInstance;
		const index = instance.hookIndex++;
		if (!(index in instance.hooks)) instance.hooks[index] = { current: initial };
		return instance.hooks[index];
	},
	useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
	useCallback(fn) { return fn; },
	Fragment: Symbol("Fragment"),
};

/** Render one component through a live hook instance. `instance.tree` is the
 * component's own element tree, re-read after every state update its handlers
 * trigger. */
function mount(Comp, props) {
	const instance = { hooks: [], hookIndex: 0, tree: null };
	instance.render = () => {
		instance.hookIndex = 0;
		const previous = currentInstance;
		currentInstance = instance;
		try {
			instance.tree = Comp(props);
		} finally {
			currentInstance = previous;
		}
	};
	instance.render();
	return instance;
}

/** Walk an UNFLATTENED element tree (function-typed elements stay unexpanded, so
 * their own state can be driven afterwards). */
function rawFind(tree, test) {
	if (tree === null || tree === undefined || typeof tree !== "object") return null;
	if (Array.isArray(tree)) {
		for (const child of tree) {
			const hit = rawFind(child, test);
			if (hit !== null) return hit;
		}
		return null;
	}
	if (test(tree)) return tree;
	return rawFind(tree.children, test);
}

/** First node in a FLATTENED tree with this element type ("modal", "div", …). */
function treeByType(tree, type) {
	if (tree === null || tree === undefined || typeof tree !== "object") return null;
	if (Array.isArray(tree)) {
		for (const child of tree) {
			const hit = treeByType(child, type);
			if (hit !== null) return hit;
		}
		return null;
	}
	if (tree.type === type) return tree;
	return treeByType(tree.children, type);
}

function createElementStub() {
	return { dataset: {}, style: {}, textContent: "", setAttribute() {}, appendChild() {} };
}

/** The shell's SEED module of pure atoms (§4.3.5: required, never declared in
 * `dsh.client.inject`). `Modal` renders body + footer into one inspectable tree
 * the way the real, body-portaled one does; `writeClipboard` records instead of
 * writing; `relativeTime` is the official bucketing contract (unit + n). */
const clipboardWrites = [];
const primitivesStub = {
	Modal(props) {
		return {
			type: "modal",
			props,
			children: [props.children === undefined ? null : props.children, props.footer === undefined ? null : props.footer],
		};
	},
	relativeTime(at, now) {
		const minutes = Math.floor((now - at) / 60000);
		if (minutes < 1) return { unit: "now", n: 0 };
		if (minutes < 60) return { unit: "minutes", n: minutes };
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return { unit: "hours", n: hours };
		const days = Math.floor(hours / 24);
		if (days < 30) return { unit: "days", n: days };
		const months = Math.floor(days / 30);
		return months < 12 ? { unit: "months", n: months } : { unit: "years", n: Math.floor(months / 12) };
	},
	writeClipboard(text) { clipboardWrites.push(text); return Promise.resolve(true); },
	IconLinkOutline16(props) { return { type: "icon16", props, children: [] }; },
	IconLinkOutline14(props) { return { type: "icon14", props, children: [] }; },
};

const styleTags = [];
const documentStub = {
	querySelector() { return null; },
	createElement: createElementStub,
	head: { appendChild(tag) { styleTags.push(tag); } },
	body: { appendChild() {}, removeChild() {} },
};

let definition = null;
const windowStub = {
	__ModuleLoader__: { load(value) { definition = value; } },
	location: { pathname: "/" },
	isSecureContext: false,
	setTimeout,
	open() {},
};

// The bundle is a plain script that only talks to the loader at load time.
new Function("window", "document", SOURCE)(windowStub, documentStub);
check("client bundle registers its module definition", definition !== null && definition.id === "dsh-team-link");
check("client bundle exposes a factory", definition !== null && typeof definition.factory === "function");

let primitivesAvailable = true;
const required = [];
const moduleExports = definition.factory((specifier) => {
	required.push(specifier);
	if (specifier === "react") return React;
	if (specifier === "@deepseek-ai/dsh-client-ui-primitives") {
		if (primitivesAvailable === true) return primitivesStub;
		throw new Error("seed module not served by this shell");
	}
	throw new Error(`unstubbed require: ${specifier}`);
});
check("factory only requires react", required.length === 1 && required[0] === "react");

// ---------------------------------------------------------------------------
// plugin context stub: capture the slot registrations apply() performs
// ---------------------------------------------------------------------------

const registrations = [];
/** Dictionary registered per language: `ctx.locale.register(ns, lang, dict)`.
 * Captured so the assertions can read the REAL copy (a key renamed in lib/ and
 * not here would show up as the key name itself). */
const localeDicts = new Map();
/** Every Definition this plugin hands to the uiConversation registry, keyed by its
 * `kind` — the registry's own discriminator (§10.1.3 D registers `team-link-send`;
 * §10.2.8.3 通道 1 registers `team-link-team-session`). The capture is
 * KIND-PARTITIONED on purpose: one flat "last registration wins" slot made U15's
 * assertions drive whichever definition registered LAST, and that stopped being the
 * send card the moment the §10.2.8.3 通道 1 definition landed — U15 was then judging
 * the wrong definition (its `tool/call` / `tool/result` assertions) while still
 * passing everything that happens to hold for both. */
const registeredDefinitionsByKind = new Map();
/** The §10.1.3 D definition (kind `team-link-send`) — the one U15 drives, picked out
 * of the map BY KIND instead of by registration order. */
let registeredDefinition = null;
/** register() calls, per kind and in total, so an apply() that must NOT register
 * anything (F3's missing-service cases) can be told apart from one that did — and so
 * an assertion can name the FACE it is about rather than a total a second definition
 * legitimately moves. */
const definitionRegistrationsByKind = new Map();
let definitionRegistrations = 0;
const uiConversationStub = {
	events: {
		register(definition) {
			definitionRegistrations += 1;
			const kind = definition !== null && definition !== undefined && typeof definition.kind === "string" ? definition.kind : "";
			definitionRegistrationsByKind.set(kind, (definitionRegistrationsByKind.get(kind) ?? 0) + 1);
			registeredDefinitionsByKind.set(kind, definition);
			if (kind === "team-link-send") registeredDefinition = definition;
			return () => {};
		},
	},
};
/** The three client services §4.3.5 reads at runtime. `sessions` deliberately
 * carries NO `open()`: the real ISessions face (dsh-api-session-controller
 * contract/sessions.d.ts) has none — that absence IS the §4.4 defect, and a stub
 * that invented the method would hide it. */
const sessionsServiceStub = { list: { getSnapshot() { return { ids: [], byId: {}, phase: "ready" }; } } };
const workspacesServiceStub = { list: { getSnapshot() { return { items: [], archivedSessionIds: [] }; } } };
const uiWorkspaceServiceStub = { openSession() {} };

/** The scoped context cordis hands an `inject` callback: every service the
 * callback asked for, readable both as a property and through `get` (the real
 * nested context carries the parent's services, a fact §4.3.5 relies on). */
function scopedContext(overrides = {}) {
	const scope = {
		uiConversation: uiConversationStub,
		sessions: sessionsServiceStub,
		workspaces: workspacesServiceStub,
		uiWorkspace: uiWorkspaceServiceStub,
		...overrides,
	};
	scope.get = (name) => scope[name];
	return scope;
}

/** The same three services through `ctx.get` — the immediate, time-point read. */
function serviceGet(name, overrides = {}) {
	if (overrides[name] === null) return undefined;
	if (Object.prototype.hasOwnProperty.call(overrides, name)) return overrides[name];
	if (name === "sessions") return sessionsServiceStub;
	if (name === "workspaces") return workspacesServiceStub;
	if (name === "uiWorkspace") return uiWorkspaceServiceStub;
	return undefined;
}

const ctx = {
	effect(fn) { const disposer = fn(); return typeof disposer === "function" ? disposer : () => {}; },
	locale: {
		register(_namespace, lang, dict) { localeDicts.set(lang, dict); return () => {}; },
		bind() { return (key) => key; },
	},
	slots: {
		inject(_name, register) { return register(); },
		register(options, component) { registrations.push({ options, component }); return () => {}; },
		entries() { return []; },
	},
	sessions: sessionsServiceStub,
	get(name) { return serviceGet(name); },
	// cordis: `inject` runs the callback on the context that holds the services.
	// The stub is the "already active" case.
	inject(_specs, callback) { return callback(scopedContext()); },
};

moduleExports.apply(ctx);
const nodeSlot = registrations.find((entry) => entry.options.name === "conversation.chat.node");
const headerSlot = registrations.find((entry) => entry.options.name === "conversation.session.header.actions");
const sessionToolsSlot = registrations.find((entry) => entry.options.name === "sidebar.footer.action");
check("relay card shadows the keyed context slot", nodeSlot !== undefined && nodeSlot.options.key === "context" && nodeSlot.options.priority === -100);
check("header action strip still registered", headerSlot !== undefined);
check("styles injected once", styleTags.length === 1 && String(styleTags[0].textContent).includes(".dshsl-relay{"));

// ---------------------------------------------------------------------------
// relay-card gate
// ---------------------------------------------------------------------------

const t = (key) => key;
// The shell hands a chat-node renderer `{...ownerProps, node}` where the node is
// `{key, kind, id, target, data}` — `id` is the durable message id, and the context
// node's `data` is `{kind, seq, time, content, source, provenance, form}`.
const render = (data, id) => nodeSlot.component({ node: id === undefined ? { data } : { id, data }, t });
const isCard = (tree) => tree !== null && typeof tree === "object" && tree.props !== undefined && tree.props.className === "dshsl-relay";
const isDelegated = (tree) => !isCard(tree) && tree.props !== undefined && tree.props.style !== undefined && tree.props.style.fontSize === "11px";
const headOf = (tree) => tree.children[0];
const bodyTextOf = (tree) => tree.children[1].children.join("");
/** Text of a delegated node: the plain fallback renders one text child. */
const delegatedTextOf = (tree) => tree.children.join("");
const headSpan = (tree, className) => headOf(tree).children.filter((child) => child !== null && child !== undefined && child.props !== undefined && child.props.className === className)[0];
const spanText = (span) => span.children.join("");
const textOf = (blocks) => [{ type: "text", text: blocks.join("\n\n") }];

const BANNER = "📨 [跨会话消息 · 来自会话 ";
const FOOTER = "（如需回复，可让本会话调用 team_link_send 工具发回）";
const relayBody = (sessionId, when, payload) => [BANNER + sessionId + (when === undefined ? "" : ` · ${when}`) + "]", "", payload, "", FOOTER].join("\n");

// 1. pre-0.1.5 history: the retired kind, with its `sentAt` provenance.
const legacyWhen = "2026-01-02T03:04:05.000Z";
const legacy = render({
	source: { kind: "team-link", plugin: "dsh-team-link", fromSession: "session-a", senderSessionId: "session-a", form: "relay", sentAt: legacyWhen },
	content: textOf([relayBody("session-a", undefined, "老日志正文")]),
}, "slp-11111111-1111-1111-1111-111111111111");
check("legacy kind still renders as a card", isCard(legacy));
check("legacy card reads senderSessionId", spanText(headSpan(legacy, "dshsl-relay-sender")).includes("session-a"));
check("legacy card still reads sentAt", spanText(headSpan(legacy, "dshsl-relay-when")) === new Date(legacyWhen).toLocaleString());
check("legacy card strips the banner wrapper", bodyTextOf(legacy) === "老日志正文");

// 2. current shape: `slp-` node id + the audited three-member source. The time is
//    the durable event time the context node already carries.
const eventTime = new Date(2026, 1, 14, 9, 30, 0).valueOf();
const stamped = render({
	time: eventTime,
	source: { kind: "agent-message", form: "relay", senderSessionId: "session-b" },
	content: textOf([relayBody("session-b", "2026-02-14 09:30:00", "新格式正文")]),
}, "slp-22222222-2222-2222-2222-222222222222");
check("published relay shape renders as a card", isCard(stamped));
check("published card reads senderSessionId", spanText(headSpan(stamped, "dshsl-relay-sender")).includes("session-b"));
check("published card shows the durable event time", spanText(headSpan(stamped, "dshsl-relay-when")) === new Date(eventTime).toLocaleString());
check("published card strips the banner wrapper", bodyTextOf(stamped) === "新格式正文");

// 3. THE TRAP: an upstream adjacent-agent message uses the same kind/form pair
//    (bare UUID id, `Agent <id> sent a message:` body). It must stay untouched.
const upstream = render({
	source: { kind: "agent-message", form: "relay", senderSessionId: "session-c" },
	content: textOf(["Agent session-c sent a message: 上游相邻代理消息"]),
}, "33333333-3333-4333-8333-333333333333");
check("upstream agent-message is NOT dressed as a relay card", isDelegated(upstream));
check("upstream message text passes through", delegatedTextOf(upstream).includes("上游相邻代理消息"));

// 4. Any other plugin's injected context keeps the default rendering.
const foreign = render({ source: { kind: "plugin", plugin: "other-plugin", form: "notice", summary: "s" }, content: textOf(["其他插件的上下文"]) }, "slp-lookalike");
check("foreign plugin context is delegated", isDelegated(foreign));

// 5. The `slp-` gate reads `node.id` (the context `data` has no id of its own).
const nodeIdOnly = render({
	source: { kind: "agent-message", form: "relay", senderSessionId: "session-h" },
	content: textOf(["正文没有 banner，只有 node.id 是 slp-"]),
}, "slp-44444444-4444-4444-4444-444444444444");
check("node.id drives the gate", isCard(nodeIdOnly) && bodyTextOf(nodeIdOnly).includes("只有 node.id") && spanText(headSpan(nodeIdOnly, "dshsl-relay-sender")).includes("session-h"));

// 6. Either identification signal is enough: a render path whose id is missing,
//    or is not the message id at all, still gets its card from the banner.
const noId = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-d" }, content: textOf([relayBody("session-d", "2026-02-14 10:00:00", "无 id 正文")]) });
check("id-less relay with our banner still renders as a card", isCard(noId) && bodyTextOf(noId) === "无 id 正文");
check("banner stamp is the last-resort time", spanText(headSpan(noId, "dshsl-relay-when")) === new Date(2026, 1, 14, 10, 0, 0).toLocaleString());
const oddId = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-f" }, content: textOf([relayBody("session-f", "2026-02-14 11:00:00", "非消息 id 正文")]) }, "node-7");
check("non-message-id relay with our banner still renders as a card", isCard(oddId) && bodyTextOf(oddId) === "非消息 id 正文");
const noIdForeign = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-e" }, content: textOf(["Agent session-e sent a message: 无 id 上游消息"]) });
check("id-less foreign relay stays delegated", isDelegated(noIdForeign));
const oddIdForeign = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-g" }, content: textOf(["Agent session-g sent a message: 非 slp id 上游消息"]) }, "node-8");
check("upstream relay under a non-slp id stays delegated", isDelegated(oddIdForeign));

// 7. Degenerate nodes never throw and never turn into cards.
const bare = render({});
check("empty node delegates", isDelegated(bare));
const noSource = render({ content: textOf(["没有 source"]) }, "slp-x");
check("source-less node delegates", isDelegated(noSource));

// 8. The banner stamp is anchored to the END of the head line, so a session title
//    that itself looks like a date (or a very long title) cannot win the parse.
const dateLikeTitle = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-i" }, content: textOf([relayBody("「2026-01-01 12:00:00 的讨论」session-i", "2026-03-03 08:08:08", "标题含日期")]) }, "slp-55555555-5555-5555-5555-555555555555");
check("a date-like title does not win the stamp", spanText(headSpan(dateLikeTitle, "dshsl-relay-when")) === new Date(2026, 2, 3, 8, 8, 8).toLocaleString());
const longTitle = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-j" }, content: textOf([relayBody(`「${"很长的标题".repeat(90)}」session-j`, "2026-04-04 09:09:09", "标题很长")]) }, "slp-66666666-6666-6666-6666-666666666666");
check("a long title still yields the stamp", spanText(headSpan(longTitle, "dshsl-relay-when")) === new Date(2026, 3, 4, 9, 9, 9).toLocaleString());
const noStamp = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-k" }, content: textOf([relayBody("session-k", undefined, "旧 banner 没有时间")]) }, "slp-77777777-7777-7777-7777-777777777777");
check("a stamp-less banner shows no time", headSpan(noStamp, "dshsl-relay-when") === undefined);

// 8b. R7 (M3 review): the head line may carry the §3.4 envelope AFTER the stamp
//     (`… 23:42:05 · type=ruling pri=P0 ref=slp-a1b2]`). The stamp must still be
//     read, and the envelope fields must not leak into the card body.
const metaCard = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-m" }, content: textOf([relayBody("session-m", "2026-05-05 10:10:10 · type=ruling pri=P0 ref=slp-a1b2", "带信封正文")]) }, "slp-dddddddd-dddd-dddd-dddd-dddddddddddd");
check("R7: a banner carrying envelope meta still yields its stamp", spanText(headSpan(metaCard, "dshsl-relay-when")) === new Date(2026, 4, 5, 10, 10, 10).toLocaleString());
check("R7: the envelope fields stay in the banner and out of the card body", bodyTextOf(metaCard) === "带信封正文");
const metaTitle = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-n" }, content: textOf([relayBody("「2026-01-01 12:00:00 的讨论」session-n", "2026-05-06 11:11:11 · type=report pri=P2", "标题含日期且带信封")]) }, "slp-eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee");
check("R7: the envelope-aware regex still lets the true stamp win over a date-like title", spanText(headSpan(metaTitle, "dshsl-relay-when")) === new Date(2026, 4, 6, 11, 11, 11).toLocaleString());
check("R7: a relay without meta keeps its exact previous parse", spanText(headSpan(noId, "dshsl-relay-when")) === new Date(2026, 1, 14, 10, 0, 0).toLocaleString());

// ---------------------------------------------------------------------------
// header actions: copy + export side by side
// ---------------------------------------------------------------------------

const header = headerSlot.component({ sessionId: "session-xyz", t });
check("header strip renders copy + export", Array.isArray(header.children) && header.children.length === 2);
const renderChild = (element) => element.type(element.props);
check("copy button carries the session aria-label", String(renderChild(header.children[0]).props["aria-label"]) === "copyLink");
check("export button carries the export label", String(renderChild(header.children[1]).props.title) === "exportSession");

// ---------------------------------------------------------------------------
// 9. lone-surrogate safety: the shortened session id cuts on code points
// ---------------------------------------------------------------------------

// `id.slice(0, 14)` can keep a trailing HIGH surrogate and `id.slice(-8)` can
// start on a LOW one whenever a pair straddles either index — the same
// code-unit cut that poisons a host tool result. This path is display-only: a
// browser text node goes through the DOM's USVString conversion (which maps a
// lone surrogate to U+FFFD) and the string never re-enters a model request, so
// the old form was cosmetically wrong rather than session-killing. Pinned
// anyway, because it IS reachable with a non-ASCII id and the code-point cut is
// a no-op for the ASCII ids the harness mints.
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const headHigh = "session-xxxxx🔵"; // the emoji's high half lands on code-unit index 13
const astralId = headHigh + "y".repeat(4) + "🔵" + "z".repeat(7); // and a low half 8 units from the end
const astralCard = render({ source: { kind: "agent-message", form: "relay", senderSessionId: astralId }, content: textOf([relayBody(astralId, undefined, "emoji id")]) }, "slp-88888888-8888-8888-8888-888888888888");
const astralSender = spanText(headSpan(astralCard, "dshsl-relay-sender"));
check("astral session id renders as a card", isCard(astralCard));
check("astral session id shortens without a lone surrogate", !LONE.test(astralSender));
check("astral session id keeps 14 head + 8 tail code points", [...astralSender.replace("来自 ", "")].length === 14 + 1 + 8);
check("astral session id keeps the whole head emoji", astralSender.startsWith("来自 session-xxxxx🔵"));
const asciiId = "session-" + "a".repeat(32);
const asciiCard = render({ source: { kind: "agent-message", form: "relay", senderSessionId: asciiId }, content: textOf([relayBody(asciiId, undefined, "ascii id")]) }, "slp-99999999-9999-9999-9999-999999999999");
check("ASCII session id shortening is unchanged", spanText(headSpan(asciiCard, "dshsl-relay-sender")) === "来自 session-aaaaaa…aaaaaaaa");
const shortIdCard = render({ source: { kind: "agent-message", form: "relay", senderSessionId: "session-b" }, content: textOf([relayBody("session-b", undefined, "短 id")]) }, "slp-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
check("short id still passes through unchanged", spanText(headSpan(shortIdCard, "dshsl-relay-sender")) === "来自 session-b");
// A row written by an older build (or any foreign row claiming this shape) can
// already carry a lone surrogate. The DOM would repair it via USVString
// conversion; this harness has no DOM, so the repair is asserted where it is
// visible — the rendered body text itself.
const poisonedLegacy = render({ source: { kind: "team-link", fromSession: "session-p", sentAt: legacyWhen }, content: textOf([relayBody("session-p", undefined, "断开的\uD83D 负载")]) }, "slp-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb");
check("a lone surrogate in a legacy row body is repaired", !LONE.test(bodyTextOf(poisonedLegacy)));
check("the repaired legacy body keeps its text", bodyTextOf(poisonedLegacy).includes("断开的") && bodyTextOf(poisonedLegacy).includes("负载"));
// A SHORT (unshortened, <= 26 code units) id is returned verbatim by the
// shortener, so the repair has to sit on the rendered value, not only on the cut.
const rawHalfId = "session-\uD83Dq";
const poisonedRawId = render({ source: { kind: "team-link", fromSession: rawHalfId, sentAt: legacyWhen }, content: textOf([relayBody(rawHalfId, undefined, "短 id 带半截")]) }, "slp-cccccccc-cccc-cccc-cccc-cccccccccccc");
check("a short poisoned sender id is repaired", rawHalfId.length <= 26 && !LONE.test(spanText(headSpan(poisonedRawId, "dshsl-relay-sender"))));
// The delegation fallback renders OTHER plugins' context text — still this file's
// output, so it goes through the same repair.
const foreignHalf = render({ source: { kind: "plugin", plugin: "other-plugin", form: "notice" }, content: textOf(["外来的\uD83D 半截文本"]) }, "node-9");
check("a lone surrogate in delegated foreign context is repaired", isDelegated(foreignHalf) && !LONE.test(delegatedTextOf(foreignHalf)));
check("the delegated foreign text is otherwise untouched", delegatedTextOf(foreignHalf).includes("半截文本"));

// ---------------------------------------------------------------------------
// U14 (§10.1.1 A): the sender's own tool row — `tool.call.toolview` keyed by
// the WIRE TOOL NAME, rendered from the §10.1.2 receipt, plain text otherwise.
// ---------------------------------------------------------------------------

/** Render a React-stub tree the way React would: the stub's createElement only
 * BUILDS elements, so the one expansion React performs for a function component
 * is done here (`type({...props, children})`). Fragments are flattened too. */
function flatten(tree) {
	if (tree === null || tree === undefined || typeof tree !== "object") return tree;
	if (Array.isArray(tree)) return tree.map(flatten);
	if (typeof tree.type === "function") return flatten(tree.type({ ...tree.props, children: tree.children }));
	if (tree.type === React.Fragment) return flatten(tree.children);
	const children = tree.children === undefined ? [] : Array.isArray(tree.children) ? tree.children.map(flatten) : [flatten(tree.children)];
	return { type: tree.type, props: tree.props, children };
}
/** Flat text of a React-stub tree (strings and numbers, in child order). */
function treeText(tree) {
	if (tree === null || tree === undefined || tree === false) return "";
	if (typeof tree === "string" || typeof tree === "number") return String(tree);
	if (Array.isArray(tree)) return tree.map(treeText).join("");
	if (typeof tree === "object" && tree.children !== undefined) return treeText(tree.children);
	return "";
}
/** First node in the tree whose props carry this className. */
function treeByClass(tree, className) {
	if (tree === null || tree === undefined || typeof tree !== "object") return null;
	if (Array.isArray(tree)) {
		for (const child of tree) {
			const hit = treeByClass(child, className);
			if (hit !== null) return hit;
		}
		return null;
	}
	if (tree.props !== undefined && tree.props.className === className) return tree;
	return treeByClass(tree.children, className);
}
/** All nodes in the tree whose props carry this className (target rows). */
function treeAllByClass(tree, className) {
	if (tree === null || tree === undefined || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap((child) => treeAllByClass(child, className));
	const here = tree.props !== undefined && tree.props.className === className ? [tree] : [];
	return [...here, ...treeAllByClass(tree.children, className)];
}
const isSendCard = (tree) => {
	const card = treeByClass(tree, "dshsl-relay dshsl-send");
	return card !== null && card.props["data-slp-send"] === "row";
};
const isSendPlain = (tree) => {
	const plain = treeByClass(tree, "dshsl-plain");
	return plain !== null && plain.props["data-slp-send"] === "plain";
};

const toolViewSlot = registrations.find((entry) => entry.options.name === "tool.call.toolview");
// Both send faces are registered by the same apply(): A (the tool row) and D (the
// top-level node). They are looked up together because §10.1.5's information split
// is a property OF THE PAIR — every assertion below has to be able to see both.
const relayNodeSlot = registrations.find((entry) => entry.options.name === "conversation.chat.node" && entry.options.key === "context");
const topSlot = registrations.find((entry) => entry.options.name === "conversation.chat.node" && entry.options.key === "team-link-send");
check("U14: the plugin claims the keyed tool view slot for its own wire tool name", toolViewSlot !== undefined);
// The dispatch is a plain keyed lookup against the wire tool name, and a typo
// falls back to the generic tool row with NO error anywhere — so the literal is
// the thing worth pinning, together with the near-misses it must not be.
check("U14: the slot key is the wire tool name VERBATIM (a typo would silently fall back to the generic row)", toolViewSlot.options.key === "team_link_send");
check("U14: ... and no near-miss claims that tool row (the tool view slot holds exactly one key)", ["team-link-send", "team_link_send ", "Team_link_send", "team_link_send2"].every((near) => registrations.filter((entry) => entry.options.name === "tool.call.toolview").every((entry) => entry.options.key !== near)) && registrations.filter((entry) => entry.options.name === "tool.call.toolview").length === 1);

const sendBlock = (meta, text = "已投递到 session-worker-a（已配对通道，免确认自动投递）：目标空闲，已唤醒目标会话并作为新回合处理。") => ({
	kind: "tool-result",
	seq: 42,
	time: 1_700_000_000_000,
	callId: "call-1",
	call: { name: "team_link_send", argsRaw: "{\"message\":\"x\"}" },
	callTime: 1_699_999_999_000,
	content: [{ type: "text", text }],
	isError: false,
	meta,
	subCalls: [],
});
const runningBlock = () => ({ callId: "call-1", name: "team_link_send", argsRaw: "{\"message\":\"x\"}", turn: 1, step: 1, time: 1_700_000_000_000, subCalls: [] });
/** The real copy of the zh dictionary (a missing key falls back to the key name,
 * so an assertion naming the copy pins the key too). */
const tZh = (key) => (localeDicts.get("zh") !== undefined && Object.prototype.hasOwnProperty.call(localeDicts.get("zh"), key) ? localeDicts.get("zh")[key] : key);
const renderSendRow = (block, toolName = "team_link_send") => flatten(toolViewSlot.component({ callId: "call-1", toolName, block, t: tZh }));
/** D's face of one receipt: the assembler hands the chat-node renderer a node
 * whose `data.card` is the receipt (U15's `buildViewNode` builds exactly that). */
const renderTopCard = (card) => flatten(topSlot.component({ node: { data: { card } }, t: tZh }));

/** A §10.1.2 receipt as the host half mints it (the client never trusts more). */
const SEND_CARD = {
	kind: "team-link-send",
	v: 1,
	at: new Date(2026, 8, 19, 12, 0, 0).valueOf(),
	senderSessionId: "session-self",
	meta: { type: "ruling", pri: "P0", ref: "slp-a1b2" },
	message: { text: "裁决：走 A 方案", truncated: false, chars: 9 },
	targets: [
		{ sessionId: "session-worker-a", expr: "team:night-shift/*", outcome: "delivered", detail: "已投递到 session-worker-a：目标空闲，已唤醒目标会话。", busy: { running: false } },
		{ sessionId: "session-worker-b", expr: "team:night-shift/*", outcome: "refused", detail: "未投递：目标会话用户未确认接收。" },
		{ sessionId: null, expr: "team:night-shift/reviewer", outcome: "no-holder", detail: "该角色当前空缺" },
	],
	summary: { delivered: 1, refused: 1, noAgent: 0, noHolder: 1, deduped: 2 },
	fanout: true,
};

const cardRow = renderSendRow(sendBlock(SEND_CARD));
const cardTop = renderTopCard(SEND_CARD);
check("U14: a settled call carrying a receipt renders as the send card, not a plain row", isSendCard(cardRow) && !isSendPlain(cardRow));
// §10.1.5 两面的信息分工: A carries the minimal label + the per-target rows and
// NOTHING of D's blocks (no title/time head, no body, no summary, no foot).
check("U14: A is the receiver's card with the outbound accent and the row face flag", treeByClass(cardRow, "dshsl-relay dshsl-send") !== null && treeByClass(cardRow, "dshsl-relay dshsl-send").props["data-slp-send"] === "row");
check("U14: A carries NO title/time head, NO body, NO summary and NO foot (those are D's — one block, one face)", treeByClass(cardRow, "dshsl-relay-head") === null && treeByClass(cardRow, "dshsl-relay-body") === null && treeByClass(cardRow, "dshsl-send-summary") === null && treeByClass(cardRow, "dshsl-relay-foot") === null && treeByClass(cardRow, "dshsl-send-env") === null);
check("U14: A's minimal label is the tool name plus the target count, and nothing else", treeText(treeByClass(cardRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 3 个目标");
const detailRows = treeAllByClass(cardRow, "dshsl-send-target");
// 2026-09-20 §10.1.5 修订（用户决定）: a row renders from the STRUCTURED fields —
// the target identity, the SHORT phrase of its `outcome`, and the busy badge — and
// NOT from `target.detail`. The three receipts below carry three DIFFERENT detail
// sentences, so a row that still printed the detail would not match this text at
// all (that is the lock the retired "card row == report first line" equality was
// replaced by, §12.5).
check("U14: A renders one row per target from the structured fields — target identity + the outcome's short phrase, never `target.detail`", detailRows.length === 3 && detailRows.map((row) => treeText(row)).join("|") === [
	"session-worker-a（via team:night-shift/*） 已送达",
	"session-worker-b（via team:night-shift/*） 未送达——接收方拒绝",
	"team:night-shift/reviewer 未送达——该角色当前空缺",
].join("|"));
check("U14: ... and no row prints its target's `detail` sentence (the model-visible report line is not a card input anymore)", !treeText(detailRows[0]).includes("已投递到 session-worker-a：") && !treeText(detailRows[1]).includes("未投递：") && !treeText(detailRows[2]).includes("当前空缺。"));
const phrasesOfCardRow = detailRows.map((row) => treeText(treeByClass(row, "dshsl-send-outcome")));
const OUTCOME_PHRASE_KEYS = ["sendResultDelivered", "sendResultRefused", "sendResultNoAgent", "sendResultNoHolder"];
check("U14: every outcome the host mints renders its OWN non-empty short phrase — four keys, four distinct sentences, no key leaking as text", phrasesOfCardRow.every((phrase) => typeof phrase === "string" && phrase !== "" && !phrase.startsWith("sendResult")) && new Set(OUTCOME_PHRASE_KEYS.map((key) => tZh(key))).size === 4 && OUTCOME_PHRASE_KEYS.every((key) => tZh(key) !== key));
check("U14: ... and every outcome is carried as a data attribute (a refused row is visually distinct)", detailRows.map((row) => treeByClass(row, "dshsl-send-outcome").props["data-outcome"]).join(",") === "delivered,refused,no-holder");
check("U14: ... with the target identity in its own span (a long id is shortened, the expression stays readable)", detailRows.map((row) => treeText(treeByClass(row, "dshsl-send-targetid"))).join("|") === "session-worker-a（via team:night-shift/*）|session-worker-b（via team:night-shift/*）|team:night-shift/reviewer");
// D carries the blocks A does not: title + sender + time, the envelope, the body
// and the summary counts — and none of the per-target rows.
check("U15: D carries the title, the sender session and the delivery time", treeText(treeByClass(cardTop, "dshsl-relay-head")).includes("已发出跨会话消息") && treeText(treeByClass(cardTop, "dshsl-relay-head")).includes("session-self") && treeText(treeByClass(cardTop, "dshsl-relay-head")).includes(new Date(SEND_CARD.at).toLocaleString()));
check("U15: ... the §3.4 envelope as its compact k=v fields", treeText(treeByClass(cardTop, "dshsl-send-env")) === "type=ruling pri=P0 ref=slp-a1b2");
check("U15: ... the body that was sent, and no truncation note on an untruncated one", treeText(treeByClass(cardTop, "dshsl-relay-body")).includes("裁决：走 A 方案") && !treeText(treeByClass(cardTop, "dshsl-relay-body")).includes("正文已截断"));
check("U15: ... and the summary counts, plus dedupe when there is one", treeText(treeByClass(cardTop, "dshsl-send-summary")) === "汇总：1 投递 / 1 拒绝 / 0 无活动代理 / 1 空缺目标 · 2 个重复目标已去重");
check("U15: D carries NO per-target row and no target identity (逐目标明细行 is A's)", treeAllByClass(cardTop, "dshsl-send-target").length === 0 && treeByClass(cardTop, "dshsl-send-rowhead") === null && !treeText(cardTop).includes("session-worker-a") && !treeText(cardTop).includes("team:night-shift/*"));
const busyRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: [{ sessionId: "session-worker-a", outcome: "delivered", detail: "已投递", busy: { running: true, minutes: 7 } }], summary: { delivered: 1, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("U14: a running target's row carries the §3.5 busy prediction as a BADGE with its minutes", treeText(busyRow).includes("忙碌 · 已运行 7 分钟"));
const busyUnknownRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: [{ sessionId: "session-worker-a", outcome: "delivered", detail: "已投递", busy: { running: true } }], summary: { delivered: 1, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("U14: an unreadable turn start says busy without inventing a number", treeText(busyUnknownRow).includes("忙碌") && !treeText(busyUnknownRow).includes("忙碌 ·") && !/已运行 \d+ 分钟/u.test(treeText(busyUnknownRow)));
check("U14: ... and neither busy badge restates the steer mechanism — that sentence is the model-visible report's, not the card's", [busyRow, busyUnknownRow].every((tree) => !treeText(tree).includes("steer") && !treeText(tree).includes("起始时间不可读")));
const truncatedRow = renderTopCard({ ...SEND_CARD, message: { text: "头" + "..." + "尾", truncated: true, chars: 2100 } });
check("U15: a truncated body says so and states the ORIGINAL code-point count", treeText(treeByClass(truncatedRow, "dshsl-relay-body")).includes("（正文已截断，原文 2100 码点）"));
const emptyBodyRow = renderTopCard({ ...SEND_CARD, message: { text: "", truncated: false, chars: 0 } });
check("U15: an empty body falls back to the same（空）marker the receiver's card uses", treeText(treeByClass(emptyBodyRow, "dshsl-relay-body")).includes("（空）"));
const noEnvelopeRow = renderTopCard({ ...SEND_CARD, meta: undefined });
check("U15: a receipt without an envelope renders no envelope span at all", treeByClass(noEnvelopeRow, "dshsl-send-env") === null);
const noTargetsRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: [], summary: { delivered: 0, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("U14: A with an empty target list still renders its label (count 0) and no rows", treeText(treeByClass(noTargetsRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 0 个目标" && treeAllByClass(noTargetsRow, "dshsl-send-target").length === 0);
const renamedRow = renderSendRow(sendBlock(SEND_CARD), "team_link_send_v2");
check("U14: A's label names the tool the slot was dispatched for (props.toolName, not a hard-coded literal)", treeText(treeByClass(renamedRow, "dshsl-send-rowhead")).includes("team_link_send_v2"));

// --- the fallback: no receipt — the model-visible text, never a half card ----
const runningRow = renderSendRow(runningBlock());
check("U14: an in-flight call has no receipt yet and renders the plain row", isSendPlain(runningRow) && !isSendCard(runningRow));
check("U14: the plain row names the call and says it is still running", treeText(runningRow).includes("工具调用") && treeText(runningRow).includes("team_link_send") && treeText(runningRow).includes("调用中…"));
// One consequence of the §10.1.5 text rebuild (below) is visible right here: a
// fixture whose text IS one of the two shapes our host half mints no longer
// reaches the plain face at all — it is rebuilt into A's minimal card. That is
// the point of the round, so this block now says which text it means instead of
// relying on `sendBlock`'s default, and the two assertions that used to pin
// 「无 meta ⇒ 纯文本」 verbatim are RETIRED by the rebuild block below (they pinned
// a contract the design has replaced: 无 meta 时可重建 ⇒ 卡).
const FALLBACK_TEXT = "回退正文：这不是本插件报告形状里的任何一句。";
const fallbackRow = renderSendRow(sendBlock(undefined, FALLBACK_TEXT));
check("U14: a settled call with NO meta and a text that is NOT one of our report shapes falls back to plain text", isSendPlain(fallbackRow) && !isSendCard(fallbackRow));
check("U14: ... and the fallback shows the model-visible result verbatim, with the degradation named", treeText(treeByClass(fallbackRow, "dshsl-plain-body")) === FALLBACK_TEXT && treeText(fallbackRow).includes("无结构化回执"));
check("U14: a result with no text blocks still renders the plain row (no empty card, no crash)", isSendPlain(renderSendRow({ ...sendBlock(undefined), content: [] })));

// --- anything this build cannot read is NOT a structured card ----------------
const foreignMeta = renderSendRow(sendBlock({ kind: "fs-search", v: 1, results: [] }, FALLBACK_TEXT));
check("U14: another tool's meta is not dressed as our card (the discriminator is ours)", isSendPlain(foreignMeta) && !isSendCard(foreignMeta));
const malformed = [
	["not an object", "nope"],
	["null", null],
	["an array", []],
	["a wrong version", { ...SEND_CARD, v: 2 }],
	["a missing message", { ...SEND_CARD, message: undefined }],
	["a missing sender", { ...SEND_CARD, senderSessionId: "" }],
	["a non-numeric time", { ...SEND_CARD, at: "yesterday" }],
	["targets that are not an array", { ...SEND_CARD, targets: {} }],
	["a target with an unknown outcome type", { ...SEND_CARD, targets: [{ sessionId: "s", outcome: 7, detail: "d" }] }],
	["a target without a detail sentence", { ...SEND_CARD, targets: [{ sessionId: "s", outcome: "delivered" }] }],
	["a target id that is neither a string nor null", { ...SEND_CARD, targets: [{ sessionId: 5, outcome: "delivered", detail: "d" }] }],
	["no summary", { ...SEND_CARD, summary: undefined }],
];
check(`U14: none of the ${malformed.length} unreadable receipt shapes becomes a card`, malformed.every(([, meta]) => isSendPlain(renderSendRow(sendBlock(meta, FALLBACK_TEXT))) ));
check("U14: ... and each of them still shows the model-visible text instead", malformed.every(([, meta]) => treeText(renderSendRow(sendBlock(meta, FALLBACK_TEXT))).includes("回退正文")));
const hostile = { kind: "team-link-send", get v() { throw new Error("hostile getter"); } };
check("U14: a receipt with a throwing getter degrades to the plain row instead of taking the transcript down", isSendPlain(renderSendRow(sendBlock(hostile, FALLBACK_TEXT))));
check("U14: the reader is total — it never throws for any of these shapes", malformed.every(([, meta]) => {
	try {
		renderSendRow(sendBlock(meta, FALLBACK_TEXT));
		return true;
	} catch {
		return false;
	}
}));

// ---------------------------------------------------------------------------
// DEFECT-5 / §10.1.5 文本重建（2026-09-20）: a send with NO receipt but with a
// model-visible text OUR OWN host half minted is rebuilt into A's minimal card.
//
// Why it is needed (measured, not inferred): `presentationMeta` is projected only
// for a TOP-LEVEL dispatch — `exec.parent === undefined`
// (`dsh-tools/lib/types/index.js:1191`) — so a `team_link_send` issued from inside
// a `run_code` program never gets a `tool/result.meta`. The bridge logs
// `tool/ptc-dispatch` with exactly
// `{rootCallId, parentCallId, subCallId, name, arguments, isError, content}`
// (no `meta`), and the chat package's `childResult` mints no `meta` on the block
// either. A read-only scan of all 1311 session logs in the store found 733 such
// dispatches with ZERO `meta`, against 11 `tool/result` events that DO carry a
// card — i.e. every program-issued send was the grey fallback row while the
// directly-issued ones had cards.
//
// The fixtures below are the host's two report shapes, copied VERBATIM out of
// `lib/index.js` (`deliverToTarget`'s success sentence; `fanout`'s lead, header,
// rows and summary). The lock that keeps those copies HONEST is cross-half and
// lives in `host-half.test.mjs`: it renders the REAL text a REAL send produced
// and compares the rebuilt card's rows against the structured receipt of that
// same send. These copies exist so the client half can pin the parser's own
// behaviour without importing the host.
// ---------------------------------------------------------------------------

/** The single-target success sentence, as `deliverToTarget` writes it. */
const REBUILT_DELIVERED_TEXT = "已投递到 session-worker-a（已配对通道，免确认自动投递）：目标空闲，已唤醒目标会话并作为新回合处理（消息与回复稍后出现在目标会话中）。";
/** A two-target fan-out report: one delivered, one refused, with the ❌ lead. */
const REBUILT_FANOUT_TEXT = [
	"❌ 1 个目标未投递（1 个已投递）",
	"广播 fan-out：2 个目标",
	`- session-worker-a（via team:night-shift/*） → delivered：${REBUILT_DELIVERED_TEXT}`,
	"- session-worker-b（via team:night-shift/*） → refused：发送失败：跨会话发送需要用户批准，但确认服务（userQuestions）不可用。",
	"汇总：1 投递 / 1 拒绝。",
].join("\n");
/** `renderSendRow` for a settled block with NO receipt at all. */
const renderRebuiltRow = (text) => renderSendRow(sendBlock(undefined, text));
/** The four statements A draws, in render order (label, then one entry per row). */
const rebuiltRowsOf = (tree) => treeAllByClass(tree, "dshsl-send-target").map((row) => ({
	identity: treeText(treeByClass(row, "dshsl-send-targetid")),
	outcome: treeText(treeByClass(row, "dshsl-send-outcome")),
	token: treeByClass(row, "dshsl-send-outcome").props["data-outcome"],
}));
/** One row's statement, or an EMPTY record when the row is not there — so a red
 * run reports the mismatch and carries on instead of dying mid-suite. A suite that
 * stops before `assertion total` hides every assertion after it (③b Y7 的教训). */
const rebuiltRowAt = (tree, index) => rebuiltRowsOf(tree)[index] ?? { identity: undefined, outcome: undefined, token: undefined };

const rebuiltDelivered = renderRebuiltRow(REBUILT_DELIVERED_TEXT);
check("DEFECT-5: a settled call with no receipt whose text IS our delivered sentence renders a CARD, not the grey fallback row", isSendCard(rebuiltDelivered) && !isSendPlain(rebuiltDelivered));
check("DEFECT-5: ... its minimal label still names the tool and the true target count", treeText(treeByClass(rebuiltDelivered, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 1 个目标");
check("DEFECT-5: ... and its one row is the target identity plus the outcome's short phrase", JSON.stringify(rebuiltRowsOf(rebuiltDelivered)) === JSON.stringify([{ identity: "session-worker-a", outcome: "已送达", token: "delivered" }]));
// The channel note is between the label and the separator, so the id has to be
// read past it; a titled label puts the title (user text, possibly containing the
// separator) in front of the id.
const rebuiltTitled = renderRebuiltRow("已投递到 「目标会话」(session-target)（provisional 通道，24h 内未批准自动回退）：目标空闲，已唤醒目标会话并作为新回合处理（消息与回复稍后出现在目标会话中）。");
check("DEFECT-5: a titled label with a channel note still resolves to the session id (both wrappers are stripped)", rebuiltRowAt(rebuiltTitled, 0).identity === "session-target");
const rebuiltTitledColon = renderRebuiltRow("已投递到 「会议：方案」(session-x)：目标空闲，已唤醒目标会话并作为新回合处理（消息与回复稍后出现在目标会话中）。");
check("DEFECT-5: a title containing the separator does not steal it — the id is still session-x", rebuiltRowAt(rebuiltTitledColon, 0).identity === "session-x" && rebuiltTitledColon !== null && isSendCard(rebuiltTitledColon));
const rebuiltNoTitle = renderRebuiltRow("已投递到 session-y：目标空闲，已唤醒目标会话并作为新回合处理（消息与回复稍后出现在目标会话中）。");
check("DEFECT-5: an untitled, un-noted label is the bare session id", rebuiltRowAt(rebuiltNoTitle, 0).identity === "session-y");
// ② 往返（客户端侧）: the identity goes through the SAME shortening helper on both
// faces, so a long id round-trips as well — and it is the SHORT form, not the raw
// label, that both faces must state.
const REBUILT_LONG_ID = "session-6eba9a3f-1234-5678-9abc-d5d8f4cb1234";
const longRebuiltRow = renderRebuiltRow(`已投递到 ${REBUILT_LONG_ID}（已配对通道，免确认自动投递）：目标空闲，已唤醒目标会话并作为新回合处理（消息与回复稍后出现在目标会话中）。`);
const longStructuredRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: [{ sessionId: REBUILT_LONG_ID, expr: undefined, outcome: "delivered", detail: "已投递到 x" }], summary: { delivered: 1, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("② 往返（客户端侧）: a long id rebuilds to the SAME short display form the structured row renders — and not to the raw label", rebuiltRowAt(longRebuiltRow, 0).identity === rebuiltRowAt(longStructuredRow, 0).identity && rebuiltRowAt(longRebuiltRow, 0).identity !== REBUILT_LONG_ID && rebuiltRowAt(longRebuiltRow, 0).identity.includes("…"));

const rebuiltFanout = renderRebuiltRow(REBUILT_FANOUT_TEXT);
check("DEFECT-5: a fan-out report with no receipt renders a CARD with one row per target", isSendCard(rebuiltFanout) && !isSendPlain(rebuiltFanout));
check("DEFECT-5: ... its label states the report's own target count", treeText(treeByClass(rebuiltFanout, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 2 个目标");
check("DEFECT-5: ... and each row carries the identity the report labelled, with its outcome's phrase and token", JSON.stringify(rebuiltRowsOf(rebuiltFanout)) === JSON.stringify([
	{ identity: "session-worker-a（via team:night-shift/*）", outcome: "已送达", token: "delivered" },
	{ identity: "session-worker-b（via team:night-shift/*）", outcome: "未送达——接收方拒绝", token: "refused" },
]));
check("DEFECT-5: ... while the ❌ lead, the fan-out header and the summary stay off A (A owns the rows, and nothing else)", !treeText(rebuiltFanout).includes("汇总：") && !treeText(rebuiltFanout).includes("个目标未投递") && !treeText(rebuiltFanout).includes("广播 fan-out"));
// The vacant-role row has no session id at all: its label IS the addressing
// expression, and that is what the structured card carries too (`sessionId:null`).
const rebuiltVacant = renderRebuiltRow([
	"❌ 1 个目标未投递（0 个已投递）",
	"广播 fan-out：1 个目标",
	"- team:night-shift/reviewer → no-holder：该角色当前空缺",
	"汇总：0 投递 / 0 拒绝 / 1 空缺目标（no-holder，不计入投递与失败）。",
].join("\n"));
check("DEFECT-5: a vacant-role row rebuilds as the expression itself with the no-holder phrase", JSON.stringify(rebuiltRowsOf(rebuiltVacant)) === JSON.stringify([{ identity: "team:night-shift/reviewer", outcome: "未送达——该角色当前空缺", token: "no-holder" }]));
// A row's detail may be a MULTI-LINE paragraph (the `no-agent` refusal joins
// three sentences with newlines and indents its own list). Those lines are the
// row's, not new rows: the row count must still match the header's declaration.
const rebuiltMultiLine = renderRebuiltRow([
	"❌ 1 个目标未投递（0 个已投递）",
	"广播 fan-out：1 个目标",
	"- session-nope → no-agent：❌ 未投递：目标会话 session-nope 没有活动代理（未在本壳中打开或已退出）。仅支持投递到存活会话。",
	"当前工作区无其他存活会话。",
	"提示：请对照上列 id 核对目标 id（常见错误：转录错位）；也可先调 team_link_list_sessions 查询。",
	"汇总：0 投递 / 0 拒绝 / 1 无活动代理。",
].join("\n"));
check("DEFECT-5: a multi-line row detail is one row, not three (the report's own indented list does not become target rows)", JSON.stringify(rebuiltRowsOf(rebuiltMultiLine)) === JSON.stringify([{ identity: "session-nope", outcome: "未送达——目标会话没有活动代理", token: "no-agent" }]));
const rebuiltDeduped = renderRebuiltRow([
	"广播 fan-out：1 个目标（重复目标已去重 2 个）",
	"- session-worker-a → delivered：已投递到 session-worker-a：目标空闲。",
	"汇总：1 投递 / 0 拒绝 / 2 个重复目标已去重。",
].join("\n"));
check("DEFECT-5: an all-delivered report carries NO ❌ lead and still rebuilds", isSendCard(rebuiltDeduped) && rebuiltRowsOf(rebuiltDeduped).length === 1);
const rebuiltNoted = renderRebuiltRow(`${REBUILT_DELIVERED_TEXT}\n注意：meta.ref 超过 16 字符（原 17 字符），已按码点截断。`);
check("DEFECT-5: a trailing 注意 note does not stop the rebuild (the note stays the model-visible report's)", isSendCard(rebuiltNoted) && rebuiltRowAt(rebuiltNoted, 0).identity === "session-worker-a" && !treeText(rebuiltNoted).includes("meta.ref"));

// --- ③ 不伪造: what the rebuild cannot place stays a PLAIN row, verbatim ------
// The rebuild is all-or-nothing. A single-target REFUSAL names no target at all
// in our text, a reworded report is not a shape this build reads, and a report
// whose own numbers disagree is not trustworthy — each of them must fall to the
// plain face with every line intact, never to a half-invented card.
const UNPLACEABLE = [
	["a single-target refusal (our text names no target there at all)", "未投递：目标会话用户未在 3 分钟内确认接收。"],
	["a no-agent refusal (the refusal paragraph, not a report)", "❌ 未投递：目标会话 session-nope 没有活动代理（未在本壳中打开或已退出）。仅支持投递到存活会话。\n当前工作区无其他存活会话。\n提示：请对照上列 id 核对目标 id。"],
	["an addressing/meta rejection", "发送失败：targets（广播 fan-out）与 targetSessionId（单目标）互斥——一次调用只能用一种寻址方式。"],
	["a report whose row separator was reworded", REBUILT_FANOUT_TEXT.split(" → ").join(" -> ")],
	["a report whose summary disagrees with its own rows", REBUILT_FANOUT_TEXT.replace("汇总：1 投递 / 1 拒绝。", "汇总：2 投递 / 0 拒绝。")],
	["a report whose ❌ lead disagrees with its own rows", REBUILT_FANOUT_TEXT.replace("❌ 1 个目标未投递（1 个已投递）", "❌ 2 个目标未投递（0 个已投递）")],
	["a report missing its summary line", REBUILT_FANOUT_TEXT.split("\n").slice(0, -1).join("\n")],
	["a report whose header count disagrees with its rows", REBUILT_FANOUT_TEXT.replace("广播 fan-out：2 个目标", "广播 fan-out：3 个目标")],
	["a report with an outcome token the summary cannot bucket", REBUILT_FANOUT_TEXT.replace(" → refused：", " → delayed：")],
	["a report with a line the shape has no place for", `${REBUILT_FANOUT_TEXT}\n这是多出来的一行。`],
	["a delivered sentence with an unreadable label", "已投递到 「没有闭合引号的标题(session-x)：目标空闲。"],
];
check(`③ 不伪造: none of the ${UNPLACEABLE.length} texts this build cannot place becomes a card`, UNPLACEABLE.every(([, text]) => isSendPlain(renderRebuiltRow(text)) && !isSendCard(renderRebuiltRow(text))));
check("③ 不伪造: ... and every one of them is shown VERBATIM on the plain face (nothing swallowed, nothing rewritten)", UNPLACEABLE.every(([, text]) => treeText(treeByClass(renderRebuiltRow(text), "dshsl-plain-body")) === text));
check("③ 不伪造: ... and the rebuild never throws for any of them, nor for junk input", UNPLACEABLE.every(([, text]) => {
	try { renderRebuiltRow(text); return true; } catch { return false; }
}) && [undefined, null, 7, "", "\n\n", "❌", "广播 fan-out：x 个目标", "汇总：。", "- → ："].every((text) => {
	try {
		const tree = renderSendRow(sendBlock(undefined, text));
		return tree !== null && tree !== undefined;
	} catch {
		return false;
	}
}));
// No field is invented. Our text carries no turn-start time, so a row whose
// detail reports one must NOT grow a busy badge the structured card would have
// needed `target.busy` for.
const rebuiltBusyish = renderRebuiltRow([
	"广播 fan-out：1 个目标",
	"- session-worker-a → delivered：已投递到 session-worker-a：目标正在运行，消息将在步边界注入当前回合。目标回合已运行 7 分钟（steer 注入当前回合）；需新回合语义请等其空闲。",
	"汇总：1 投递 / 0 拒绝。",
].join("\n"));
check("③ 不伪造: the rebuild reads no `busy` out of the mechanism sentence — no badge is invented, and the sentence itself stays off the card", isSendCard(rebuiltBusyish) && !treeText(rebuiltBusyish).includes("忙碌") && !treeText(rebuiltBusyish).includes("已运行 7 分钟") && !treeText(rebuiltBusyish).includes("steer"));
const rebuiltIsNotATarget = treeAllByClass(rebuiltBusyish, "dshsl-send-target").length === 1;
check("③ 不伪造: ... and the report's own sentence is not mistaken for a second row", rebuiltIsNotATarget);
// A rebuilt card is A's alone: D is driven by the receipt's discriminator through
// the definition match, so it can never be produced from text. (Asserted further
// down, beside the definition driver, where those fixtures exist.)

// --- ① 有 meta 时永远走结构化路径 --------------------------------------------
// The rebuild is a DEGRADATION, never a second opinion. The decoy below carries a
// perfectly readable receipt AND a text that parses into a DIFFERENT card (2
// targets instead of 3); if the two sources were ever consulted in the other
// order, the decoy would win and this is red. Making the whole rebuild a
// constant `null` must leave this assertion green — that is the property that
// keeps the fallback from overriding structure.
const decoyText = REBUILT_FANOUT_TEXT;
const decoyRow = renderSendRow(sendBlock(SEND_CARD, decoyText));
check("① 有 meta 时永远走结构化路径: a readable receipt decides the card even when the model-visible text would rebuild into a DIFFERENT one", JSON.stringify(rebuiltRowsOf(decoyRow)) === JSON.stringify([
	{ identity: "session-worker-a（via team:night-shift/*）", outcome: "已送达", token: "delivered" },
	{ identity: "session-worker-b（via team:night-shift/*）", outcome: "未送达——接收方拒绝", token: "refused" },
	{ identity: "team:night-shift/reviewer", outcome: "未送达——该角色当前空缺", token: "no-holder" },
]) && treeText(treeByClass(decoyRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 3 个目标");
// The other direction of the same rule: an UNREADABLE receipt is exactly the
// 「meta 不可读」 case §10.1.5 hands to the rebuild.
check("① 有 meta 时永远走结构化路径: an UNREADABLE receipt falls through to the rebuild instead of to the plain row", isSendCard(renderSendRow(sendBlock({ kind: "fs-search", v: 1 }, REBUILT_DELIVERED_TEXT))) && isSendCard(renderSendRow(sendBlock({ ...SEND_CARD, v: 2 }, REBUILT_DELIVERED_TEXT))));

// --- the receipt's row bound (round-1 🔵 #2) ---------------------------------
// `meta` is CORE-OPAQUE and persisted, so a hand-edited log or a heterogeneous
// implementation can carry any number of `targets`, and A draws one row per
// entry — an unbounded transcript row. The bound cannot be the host's fan-out
// cap of 8 EXPRESSIONS: `resolveTargetList` caps the input list, but ONE
// `team:<name>/*` entry expands to every filled live role (`resolveTargets`) and
// `buildSendCard` copies every resolved row without a cap, so a legal broadcast
// can exceed 8 rows — refusing those outright would degrade a real card. The row
// count is therefore bounded at render time (option (b) of the review) and the
// truncation is stated on A, which is the face that owns the rows.
const overCapTargets = Array.from({ length: 30 }, (_, i) => ({ sessionId: `session-worker-${i}`, outcome: "delivered", detail: `已投递到 session-worker-${i}` }));
const overCapCard = { ...SEND_CARD, targets: overCapTargets, summary: { delivered: 30, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } };
const overCapRow = renderSendRow(sendBlock(overCapCard));
check("评审 #2: a receipt with MORE targets than the row cap still renders as a card — the send is not thrown away for being large", isSendCard(overCapRow));
check("评审 #2: ... but A draws a BOUNDED number of rows, not one per target", treeAllByClass(overCapRow, "dshsl-send-target").length === 24 && overCapTargets.length === 30);
check("评审 #2: ... and the truncation is stated on the card, explicitly", treeText(treeByClass(overCapRow, "dshsl-send-rows-trunc")) === "（已截断——仅显示前 24 行）");
check("评审 #2: ... while the label still states the TRUE target count (the bound hides rows, not the total)", treeText(treeByClass(overCapRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 30 个目标");
const overCapTop = renderTopCard(overCapCard);
check("评审 #2: ... and D renders the same receipt with no truncation note (the note belongs to A, the row-owning face)", overCapTop !== null && treeByClass(overCapTop, "dshsl-relay dshsl-send").props["data-slp-send"] === "top" && treeByClass(overCapTop, "dshsl-send-rows-trunc") === null && treeText(treeByClass(overCapTop, "dshsl-send-summary")).includes("30 投递"));
const atCapRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: Array.from({ length: 24 }, (_, i) => ({ sessionId: `session-worker-${i}`, outcome: "delivered", detail: "已投递" })), summary: { delivered: 24, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("评审 #2 对照: the cap is inclusive — a receipt at exactly 24 rows renders all 24 with NO truncation note", treeAllByClass(atCapRow, "dshsl-send-target").length === 24 && treeByClass(atCapRow, "dshsl-send-rows-trunc") === null);
check("评审 #2 对照: ... and an ordinary 3-target receipt is untouched by the bound", treeAllByClass(cardRow, "dshsl-send-target").length === 3 && treeByClass(cardRow, "dshsl-send-rows-trunc") === null);

// --- §10.1.2 行数界, the HOST half of the contract (U14, 2026-09-19 收尾轮) ---
// The host half caps its OWN rows at the same 24 AS IT WRITES the receipt and
// states the cut as `targetsTruncated: { shown, total }` (`lib/index.js`
// `buildSendCard`). A client that only counts rows therefore reads a
// host-produced card as "24 rows — not over the cap": it raises no truncation
// note at all, and its label reports the DRAWN 24 for a 30-target delivery.
// The mark is the only carrier of that fact, so A reads it (the receipt is
// core-opaque and persisted — the mark is as untrusted as the rest of `meta`)
// and the label takes `total` as the number it owes. Both ways a receipt can be
// over the row bound then show up on the face that owns the rows.
const hostCutTargets = Array.from({ length: 24 }, (_, i) => ({ sessionId: `session-worker-${i}`, outcome: "delivered", detail: `已投递到 session-worker-${i}` }));
const hostCutCard = { ...SEND_CARD, targets: hostCutTargets, targetsTruncated: { shown: 24, total: 30 }, summary: { delivered: 30, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } };
const hostCutRow = renderSendRow(sendBlock(hostCutCard));
check("U14 跨轮: a HOST-cut receipt (24 rows + the `targetsTruncated` mark) still renders as a card", isSendCard(hostCutRow) && !isSendPlain(hostCutRow));
// ① 有 meta 时永远走结构化路径, the control that makes the claim checkable: every
// meta-bearing fixture of this suite still cards when the text beside it is the
// decoy report. Turning the whole §10.1.5 rebuild into a constant `null` must
// leave this green — `host-half.test.mjs` runs the red phase for that direction.
check("① 有 meta 时永远走结构化路径: every meta-bearing fixture still renders a card beside a decoy text (the rebuild is never consulted for a readable receipt)", [SEND_CARD, overCapCard, hostCutCard, { ...SEND_CARD, message: { text: "", truncated: false, chars: 0 } }].every((card) => isSendCard(renderSendRow(sendBlock(card, decoyText)))));
check("U14 跨轮: ... A states the truncation explicitly, at the mark's shown count", treeText(treeByClass(hostCutRow, "dshsl-send-rows-trunc")) === "（已截断——仅显示前 24 行）");
check("U14 跨轮: ... and the label states the TRUE total (30) from the mark, not the 24 rows the host had already drawn", treeText(treeByClass(hostCutRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 30 个目标");
check("U14 跨轮: ... with exactly the 24 rows the host kept being what is drawn", treeAllByClass(hostCutRow, "dshsl-send-target").length === 24);
check("U14 跨轮: both ways a receipt can be over the row bound are visible on A — the host's own mark and the render-time cap for a receipt this file did not mint", treeText(treeByClass(hostCutRow, "dshsl-send-rows-trunc")) !== "" && treeText(treeByClass(overCapRow, "dshsl-send-rows-trunc")) === "（已截断——仅显示前 24 行）" && treeText(treeByClass(overCapRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 30 个目标");
// The mark is core-opaque like the rest of `meta`, and it is a display
// statement only: a shape this build cannot read is DROPPED (the card still
// renders and the label falls back to the rows it actually has) — it must never
// be able to put a non-number into the label or invent a note.
const unreadableMarkRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: hostCutTargets, targetsTruncated: { shown: "24", total: 30 }, summary: { delivered: 30, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("U14 跨轮: an unreadable mark is dropped, not trusted (the label falls back to the rows it has, and no note is invented)", isSendCard(unreadableMarkRow) && treeText(treeByClass(unreadableMarkRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 24 个目标" && treeByClass(unreadableMarkRow, "dshsl-send-rows-trunc") === null);
// The number in 「仅显示前 N 行」 is the number of rows ACTUALLY drawn, never a
// count the mark merely asserts: here a hand-edited `shown` says 5 while the
// card draws 24, so 24 is what the sentence may state.
const lyingMarkRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: overCapTargets, targetsTruncated: { shown: 5, total: 30 }, summary: { delivered: 30, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("U14 跨轮: ... the note counts the rows drawn, never a number the mark merely asserts", treeText(treeByClass(lyingMarkRow, "dshsl-send-rows-trunc")) === "（已截断——仅显示前 24 行）" && treeText(treeByClass(lyingMarkRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 30 个目标");
// 对照: the visible text of a card with NO mark and ≤ 24 rows is byte-for-byte
// what it was before this round — no note, and the label is its own row count
// (the two shapes the 评审 #2 block above already pins, restated here as the
// control for the mark path).
check("U14 跨轮 对照: a 3-target card and a no-mark 24-row card carry NO truncation note and label their own row count", treeByClass(cardRow, "dshsl-send-rows-trunc") === null && treeText(treeByClass(cardRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 3 个目标" && treeByClass(atCapRow, "dshsl-send-rows-trunc") === null && treeText(treeByClass(atCapRow, "dshsl-send-rowhead")) === "✦ 工具调用 · team_link_send · 24 个目标");

// ---------------------------------------------------------------------------
// U15 (§10.1.3 D): this plugin's own Conversation Definition and the top-level
// node it produces — matched on EXISTING tool/call + tool/result events only.
// ---------------------------------------------------------------------------

// (`relayNodeSlot` / `topSlot` are looked up above, beside the tool row: §10.1.5
// is a property of the PAIR of faces, so both are needed by the A assertions too.)
check("U15: the top-level node renderer is registered under its own kind, beside the receiver's context card", topSlot !== undefined && relayNodeSlot !== undefined && topSlot.options.key !== relayNodeSlot.options.key);
check("U15: ... at the §10.1.3 priority, in this plugin's locale namespace", topSlot.options.priority === -90 && topSlot.options.locale === "dsh-team-link");
check("U15: the THREE chat-node rows coexist on the same keyed slot (a second entry at the SAME key would throw; these three keys are all different — the receiver card, §10.1.3 D's summary and §10.2.8.3 通道 1's command row)", registrations.filter((entry) => entry.options.name === "conversation.chat.node").length === 3 && new Set(registrations.filter((entry) => entry.options.name === "conversation.chat.node").map((entry) => entry.options.key)).size === 3);
check("U15: the definition reaches the uiConversation registry, and its kind is the card's discriminator (def / slot / data cannot drift apart)", registeredDefinition !== null && registeredDefinition.kind === "team-link-send" && registeredDefinition.kind === topSlot.options.key);
check("U15: the definition declares the chat view target together with a buildViewNode (the registry requires the pair)", registeredDefinition.target === "chat" && typeof registeredDefinition.buildViewNode === "function");
check("U15: the definition owns no Location-data publication and no new event source — it is a reader of the existing log", registeredDefinition.buildLocationData === undefined);

const callEvent = (name, callId, seq = 10, time = 1_700_000_000_000) => ({ type: "tool/call", seq, time, data: { turn: 1, step: 1, callId, name, arguments: "{\"message\":\"x\"}" } });
const resultEvent = (callId, meta, seq = 11, time = 1_700_000_001_000, name = "team_link_send") => ({
	type: "tool/result",
	seq,
	time,
	data: { turn: 1, step: 1, message: { source: { callId, name, role: "tool" }, content: [{ type: "text", text: "已投递" }] }, meta },
});

check("U15: a tool/call for THIS tool is claimed as a start, keyed by the call id", JSON.stringify(registeredDefinition.match(callEvent("team_link_send", "call-9"))) === JSON.stringify({ id: "call-9", role: "start" }));
check("U15: a tool/call for any other tool is NOT claimed (the kind never fires on foreign calls)", ["send_message", "team_link_list_sessions", "bash"].every((name) => registeredDefinition.match(callEvent(name, "call-9")) === null));
check("U15: no other event type is claimed — the definition reads existing events, it does not invent one", ["user/message", "assistant/message", "turn/start", "turn/end", "command/run", "team-link-send"].every((type) => registeredDefinition.match({ type, seq: 1, time: 1, data: {} }) === null));
check("U15: a tool/result carrying our receipt is claimed as the update for that call", JSON.stringify(registeredDefinition.match(resultEvent("call-9", SEND_CARD))) === JSON.stringify({ id: "call-9", role: "update" }));
check("U15: a tool/result with no receipt is NOT claimed (no engine Context for every tool call in the session)", registeredDefinition.match(resultEvent("call-9", undefined)) === null && registeredDefinition.match(resultEvent("call-9", { kind: "fs-search" })) === null);
check("U15: a malformed event never throws the match (the reader is total)", [null, undefined, 7, {}, { type: "tool/call" }, { type: "tool/result" }].every((event) => {
	try {
		return registeredDefinition.match(event) === null || typeof registeredDefinition.match(event) === "object";
	} catch {
		return false;
	}
}));

/** Drive the definition the way the assembler does: `start` for the call, then
 * `update` for each later match, with the Context grown as it goes (the start
 * event is always `matches[0]`, per the registry's own invariant). */
function driveDefinition(events) {
	let context = { key: "team-link-send\u0000call-1", kind: "team-link-send", id: "call-1", matches: [], start: undefined, state: undefined };
	for (const event of events) {
		const match = registeredDefinition.match(event);
		if (match === null) continue;
		const entry = { event, role: match.role, location: { kind: "step", turn: {}, step: {} } };
		const isStart = match.role === "start";
		context = { ...context, matches: [...context.matches, entry], start: isStart ? entry : context.start };
		if (isStart) context.state = registeredDefinition.start(context, entry);
		else if (context.state !== undefined) context.state = registeredDefinition.update(context, entry);
	}
	return { context, node: registeredDefinition.buildViewNode(context) };
}

const fullRun = driveDefinition([callEvent("team_link_send", "call-1"), resultEvent("call-1", SEND_CARD)]);
const fullRunFace = flatten(topSlot.component({ node: fullRun.node, t: tZh }));
check("U15: a settled send produces a top-level node", fullRun.node !== null && fullRun.node.kind === "team-link-send");
check("U15: the node is a full chat view node — key/kind/id/target/anchorSeq/location/visibility/data", fullRun.node.key === fullRun.context.key && fullRun.node.id === "call-1" && fullRun.node.target === "chat" && fullRun.node.anchorSeq === 10 && fullRun.node.visibility === "visible" && fullRun.node.location !== undefined && fullRun.node.data !== undefined);
check("U15: the node renders the SUMMARY face — counts, title/time and body, and NOT one per-target row (those stay in the tool row)", treeByClass(fullRunFace, "dshsl-send-summary") !== null && treeAllByClass(fullRunFace, "dshsl-send-target").length === 0 && !treeText(fullRunFace).includes("未投递：目标会话用户未确认接收。") && !treeText(fullRunFace).includes("session-worker-b") && !treeText(fullRunFace).includes("team:night-shift/*"));
check("U15: ... and the summary counts, the body and the time are on it", treeText(fullRunFace).includes("汇总：1 投递 / 1 拒绝 / 0 无活动代理 / 1 空缺目标") && treeText(fullRunFace).includes("裁决：走 A 方案") && treeText(fullRunFace).includes(new Date(SEND_CARD.at).toLocaleString()));
check("U15: the top-level card is flagged as the top face (a different face from the tool row's)", treeByClass(fullRunFace, "dshsl-relay dshsl-send").props["data-slp-send"] === "top");

// ---------------------------------------------------------------------------
// F1 (差异审计 / §10.1.5 两面的信息分工): every statement appears EXACTLY ONCE
// after the two faces are unioned. The blocks are disjoint by construction — A
// renders the label + the per-target rows, D renders head + body + summary — and
// this is the assertion that goes red the moment one of them creeps back onto
// the other face (the pre-F1 pair printed head/body/summary/foot verbatim twice).
// ---------------------------------------------------------------------------

/** The statements one face prints, in render order: A's label and then one entry
 * per target row, plus (for D) the head, the body and the summary. The removed
 * foot class is scanned too, so re-adding that sentence cannot slip past the
 * union check. */
function faceStatements(tree) {
	const out = [];
	const rowhead = treeByClass(tree, "dshsl-send-rowhead");
	if (rowhead !== null) out.push(treeText(rowhead));
	for (const row of treeAllByClass(tree, "dshsl-send-target")) out.push(treeText(row));
	for (const className of ["dshsl-relay-head", "dshsl-relay-body", "dshsl-send-summary", "dshsl-relay-foot"]) {
		const block = treeByClass(tree, className);
		if (block !== null) out.push(treeText(block));
	}
	return out;
}
const rowStatements = faceStatements(cardRow);
const topStatements = faceStatements(cardTop);
const rowFaceText = treeText(cardRow);
const topFaceText = treeText(cardTop);
/** A statement of one face that also appears anywhere in the other face — the
 * union would then carry that sentence twice. Sub-4-character fragments are not
 * statements and are ignored. */
const restated = rowStatements.filter((text) => text.length >= 4 && topFaceText.includes(text))
	.concat(topStatements.filter((text) => text.length >= 4 && rowFaceText.includes(text)));
check(`F1 差异审计: the union of the two faces prints every statement exactly once (restated: ${restated.length === 0 ? "none" : restated.join(" || ")})`, restated.length === 0);
check("F1 差异审计: between them the two faces carry every block of the receipt — A the label + 3 rows, D the head + body + summary", rowStatements.length === 4 && topStatements.length === 3);
check("F1 差异审计: ... and neither face restates a block of the other (no head/body/summary/foot on A, no label or row container on D)", [treeByClass(cardRow, "dshsl-relay-head"), treeByClass(cardRow, "dshsl-relay-body"), treeByClass(cardRow, "dshsl-send-summary"), treeByClass(cardRow, "dshsl-relay-foot"), treeByClass(cardTop, "dshsl-send-rowhead"), treeByClass(cardTop, "dshsl-send-targets")].every((node) => node === null));

// ---------------------------------------------------------------------------
// 2026-09-20 §10.1.5 修订: the CARD half of the outcome enum.
//
// A's row now renders `target.outcome` through the module-scope `OUTCOME_PHRASES`
// map instead of copying `target.detail`. That makes the map the contract between
// the two halves — the host MINTED the tokens, this map must PHRASE them — and
// the lock on it is a BEHAVIOR one (a new enum value without a phrase is red),
// never an equality between two products of the same change (the shape that can
// never go red, §12.3 ⑤). The text's own truth is the running module: the row
// below is rendered with an outcome that is deliberately NOT a host token, and
// the client must show it as-is rather than swallow it or invent a phrase.
// ---------------------------------------------------------------------------
// The map's keys are read out of the SOURCE literal (the same way the host half
// reads it), so this assertion is about what the file declares — not about a list
// copied into the test.
const outcomeMapSource = /const OUTCOME_PHRASES = Object\.freeze\(\{([\s\S]*?)\}\);/u.exec(SOURCE);
const outcomeMapPairs = outcomeMapSource === null ? [] : [...outcomeMapSource[1].matchAll(/"([^"]+)":\s*"([^"]+)"/gu)].map((match) => [match[1], match[2]]);
check(`§12.5 跨半边锁（客户端侧）: the outcome→phrase map is a real literal in the bundle (parsed ${outcomeMapPairs.length} pairs)`, outcomeMapPairs.length === 4);
check("§12.5 跨半边锁（客户端侧）: the map declares exactly the four tokens the host mints, in that order, and every phrase key is declared in BOTH dictionaries", outcomeMapPairs.map(([outcome]) => outcome).join(",") === "delivered,refused,no-agent,no-holder" && outcomeMapPairs.every(([, key]) => typeof localeDicts.get("zh")?.[key] === "string" && typeof localeDicts.get("en")?.[key] === "string"));
check("§12.5 跨半边锁（客户端侧）: the phrase keys the map declares are the strings the RENDERER asks for (a key sitting in the map with no `t(\"…\")` call is a phrase the card can never print)", outcomeMapPairs.every(([, key]) => SOURCE.includes(`"${key}"`)));
const unknownOutcomeRow = renderSendRow(sendBlock({ ...SEND_CARD, targets: [{ sessionId: "session-worker-a", outcome: "blocked", detail: "这是报告句，不该上卡" }], summary: { delivered: 0, refused: 0, noAgent: 0, noHolder: 0, deduped: 0 } }));
check("§12.5: a token OUTSIDE the map (a newer host) renders as the token itself — the card never swallows it and never invents a phrase", treeText(treeByClass(unknownOutcomeRow, "dshsl-send-outcome")) === "blocked" && !treeText(unknownOutcomeRow).includes("这是报告句，不该上卡"));

const runningRun = driveDefinition([callEvent("team_link_send", "call-1")]);
check("U15: an in-flight send produces NO node yet (there is no receipt to draw)", runningRun.node === null);
const noCardRun = driveDefinition([callEvent("team_link_send", "call-1"), resultEvent("call-1", undefined)]);
check("U15: a call whose result carries no receipt produces no node (and no half card)", noCardRun.node === null);
// DEFECT-5, the same boundary from the rebuild's side: D is driven by the
// receipt's discriminator through this definition, so a card REBUILT from text
// can never acquire a top-level face. A result the rebuild happily turns into A's
// card on the row is still not claimed here.
check("③ 不伪造: a receipt-less result is still NOT claimed by D's definition (a rebuilt card has no top-level face)", registeredDefinition.match(resultEvent("call-1", undefined)) === null && driveDefinition([callEvent("team_link_send", "call-1"), resultEvent("call-1", undefined)]).node === null);

// --- window truncation: only the tool/result is in the loaded history -------
const truncated = driveDefinition([resultEvent("call-1", SEND_CARD, 42)]);
check("U15: with the tool/call outside the window the fallback still produces the node", truncated.node !== null && truncated.node.kind === "team-link-send" && truncated.context.start === undefined);
check("U15: ... anchored on the result event that is actually loaded", truncated.node !== null && truncated.node.anchorSeq === 42 && truncated.node.location !== undefined);
// The wire shape carries no tool name on a result (`ToolMessageSource` is exactly
// `{kind, callId}`), so with the call head out of window the receipt's own
// discriminator is the only claim available — and a meta that is NOT our card
// never becomes a node.
const truncatedForeign = driveDefinition([resultEvent("call-1", { kind: "other-tool" }, 42)]);
check("U15: a lone result WITHOUT our receipt stays unrendered — no node is invented for a foreign call", truncatedForeign.node === null);
check("U15: a node built from a Context the assembler never gave a state does not throw", driveDefinition([{ type: "tool/result", seq: 1, time: 1, data: null }]).node === null);

// --- degrade, never throw (client failure must not take the session down) ---
check("U15: a node with an unreadable payload renders NOTHING instead of throwing", [null, {}, { data: null }, { data: {} }, { data: { card: { kind: "team-link-send" } } }].every((node) => {
	try {
		return topSlot.component({ node, t: tZh }) === null;
	} catch {
		return false;
	}
}));
check("U15: the renderer stays total for a hostile getter too", (() => {
	try {
		return topSlot.component({ node: { get data() { throw new Error("hostile"); } }, t: tZh }) === null;
	} catch {
		return false;
	}
})());

// ---------------------------------------------------------------------------
// U32 (§10.2.8.3 · **通道 1**): the /team_session RESULT as a top-level row
// ---------------------------------------------------------------------------
// 缺陷② 是「命令失败了界面上什么都看不到」——`command/run` 与 `command/done` 都是
// **log-only** 事件（§10.2.8.3 的前提纠正：不进模型面、也不保证在壳里渲染），落点只在发
// 命令的那个输入框里。§10.2.8.3 规定按通道优先级取**可用的第一条**；本组断言咬的就是
// **通道 1**（复用 §10.1.3 的 D 模式：match 既有 log-only 事件 ＋ 客户端顶层节点），
// 不是通道 2（roster 黑板 decisions.md）也不是通道 3（logger.warn）——后两者都不是 UI
// 可见物，若落在那里必须按「可查」口径断言。这里取到的是最强的那个。
//
// 四个读数：① 注册形状（自己的 kind，与壳自带的 kind:"command" 行并存）；② 事件归属
// （command/run 按 data.name 过滤；command/done 本身不带 name，只能按**见过的 commandId**
// 认领）；③ 不认别的类型（读既有事件、不发明事件）；④ **成功与失败都出节点**。

const teamSessionKind = moduleExports.__testing === undefined ? undefined : moduleExports.__testing.TEAM_SESSION_NODE_KIND;
const teamSessionDefinition = teamSessionKind === undefined ? undefined : registeredDefinitionsByKind.get(teamSessionKind);
/** Y7 纪律（见 §4.3 那段）：本文件也要能跑在**没有** 通道 1 的构建上（红相），所以对它的每次
 * 调用都先类型守卫 —— 崩溃会把断言总数一起藏起来，而「这个面不存在」本身是要被**报成 FAIL** 的
 * 读数。守卫只挡崩溃，不改任何断言的判据。 */
const tsMatch = (event) => (typeof teamSessionDefinition?.match === "function" ? teamSessionDefinition.match(event) : null);
const commandRun = (commandId, name, seq = 20, args = "n=2 team=t") => ({ type: "command/run", seq, time: 1_700_000_002_000, data: { commandId, name, args } });
const commandDone = (commandId, kind, text, seq = 21) => ({ type: "command/done", seq, time: 1_700_000_003_000, data: { commandId, kind, text } });

check("U32 通道 1 注册: definition 真的经**动态 uiConversation 注入**注册了，而且挂在它**自己的 kind** 上（与壳自带的 kind=command 行、与 §10.1.3 D 的 send 节点都不撞：注册表只拒同 kind）", teamSessionKind === "team-link-team-session" && teamSessionDefinition !== undefined && teamSessionDefinition.kind === teamSessionKind && teamSessionDefinition.target === "chat" && typeof teamSessionDefinition.buildViewNode === "function" && (definitionRegistrationsByKind.get(teamSessionKind) ?? 0) >= 1);
check("U32 通道 1 注册: 它的渲染面成对注册在同一个键控槽上（node kind 永不缺渲染器），且不与 send 节点 / 接收方 context 卡共享 key", typeof relayNodeSlot?.component === "function" && typeof topSlot?.component === "function" && (() => { const slot = registrations.find((entry) => entry.options.name === "conversation.chat.node" && entry.options.key === teamSessionKind); return slot !== undefined && typeof slot.component === "function"; })());
check("U32 通道 1 归属: command/run **按 data.name 过滤** —— 只有 name=team_session 才认领（壳里其它命令的 run 一律不认）", JSON.stringify(tsMatch(commandRun("cmd-ts", "team_session"))) === JSON.stringify({ id: "cmd-ts", role: "start" }) && ["team_rotate", "permission", "export", undefined].every((name) => tsMatch(commandRun("cmd-other", name)) === null));
check("U32 通道 1 归属: command/done **按见过的 commandId** 认领 —— done 事件本身不带 name（dsh-commands 只写 commandId/kind/text），认每一个 done 会给会话里每条命令都造一个节点", JSON.stringify(tsMatch(commandDone("cmd-ts", "error", "N 必须是整数（会话个数，1..8）。"))) === JSON.stringify({ id: "cmd-ts", role: "update" }) && tsMatch(commandDone("cmd-never-seen", "success", "x")) === null);
check("U32 通道 1 不认别的类型: 除那两种之外任何事件类型都不被认领（读既有事件，绝不发明事件类型 —— §10.3 红线）", ["user/message", "assistant/message", "turn/start", "turn/end", "tool/call", "tool/result", "session/title", "team-link-send"].every((type) => tsMatch({ type, seq: 1, time: 1, data: {} }) === null));
check("U32 通道 1 有界重放安全: 记住的 commandId 表有界（64）—— 远超上限之后最早的 id 被忘掉（宁可少画一行，也不无界增长），而最新的仍然认", (() => {
	for (let index = 0; index < 80; index += 1) tsMatch(commandRun("cmd-flood-" + index, "team_session"));
	return tsMatch(commandDone("cmd-flood-0", "success", "x")) === null && JSON.stringify(tsMatch(commandDone("cmd-flood-79", "error", "boom"))) === JSON.stringify({ id: "cmd-flood-79", role: "update" });
})());

/** Drive 通道 1's definition the way the assembler does — the same shape U15's
 * `driveDefinition` uses, for the other kind (start for the run, update for the
 * done, with the Context grown as it goes). */
function driveTeamSession(events) {
	let context = { key: teamSessionKind + "\u0000cmd-run", kind: teamSessionKind, id: "cmd-run", matches: [], start: undefined, state: undefined };
	for (const event of events) {
		const match = tsMatch(event);
		if (match === null) continue;
		const entry = { event, role: match.role, location: { kind: "step", turn: {}, step: {} } };
		const isStart = match.role === "start";
		context = { ...context, matches: [...context.matches, entry], start: isStart ? entry : context.start };
		if (isStart) context.state = teamSessionDefinition.start(context, entry);
		else if (context.state !== undefined) context.state = teamSessionDefinition.update(context, entry);
	}
	return { context, node: typeof teamSessionDefinition?.buildViewNode === "function" ? teamSessionDefinition.buildViewNode(context) : null };
}
const teamSessionSlot = registrations.find((entry) => entry.options.name === "conversation.chat.node" && entry.options.key === teamSessionKind);
const tsErrRun = driveTeamSession([commandRun("cmd-run", "team_session", 40), commandDone("cmd-run", "error", "N 必须是整数（会话个数，1..8）。", 41)]);
const tsOkRun = driveTeamSession([commandRun("cmd-run", "team_session", 30), commandDone("cmd-run", "success", "批量建队完成清单（团队 t）：- worker-1 → 已创建 + 已投递启动任务", 31)]);
check("U32 通道 1 失败相: 失败的 `command/done` 出一个**顶层节点**，正文就是宿主回的那句错误原文（缺陷② 的现象正是「5 条 kind=error 写进日志、界面上一行都没有」）", tsErrRun.node !== null && typeof teamSessionKind === "string" && tsErrRun.node.kind === teamSessionKind && tsErrRun.node.data.outcome.kind === "error" && typeof teamSessionSlot?.component === "function" && treeText(flatten(teamSessionSlot.component({ node: tsErrRun.node, t: tZh }))).includes("N 必须是整数（会话个数，1..8）。"));
check("U32 通道 1 成功相: 成功的 `command/done` 走**同一个** definition 出节点（成功与失败同一条通道，不另开分支），正文是完成清单", tsOkRun.node !== null && typeof teamSessionKind === "string" && tsOkRun.node.kind === teamSessionKind && tsOkRun.node.data.outcome.kind === "success" && tsOkRun.node.data.commandId === "cmd-run" && typeof teamSessionSlot?.component === "function" && treeText(flatten(teamSessionSlot.component({ node: tsOkRun.node, t: tZh }))).includes("批量建队完成清单（团队 t）"));
check("U32 通道 1 入参预览有界: 行上写出人类敲的原始入参（客户端**不重解析**文法 —— 重解析就是第二份文法实现），渲染时截到 120 码点并留下省略号，完整原文留在 title 上（有界呈现，不吞也不丢）", tsOkRun.node !== null && typeof teamSessionKind === "string" && tsOkRun.node.data.args === "n=2 team=t" && (() => {
	const long = driveTeamSession([commandRun("cmd-long", "team_session", 50, "x".repeat(400)), commandDone("cmd-long", "success", "ok", 51)]);
	if (long.node === null || typeof teamSessionSlot?.component !== "function") return false;
	const span = treeByClass(flatten(teamSessionSlot.component({ node: long.node, t: tZh })), "dshsl-ts-args");
	return span !== null && treeText(span) === "x".repeat(119) + "…" && [...treeText(span)].length === 120 && span.props.title === "x".repeat(400);
})());
check("U32 通道 1 降级优先: 状态不可读时 buildViewNode 返回 null 而不是抛错（客户端失败不得影响会话，§10.1.5），且 match 对畸形事件是全域的", [null, undefined, 7, {}, { state: null }, { state: "x" }].every((context) => { try { return typeof teamSessionDefinition?.buildViewNode !== "function" || teamSessionDefinition.buildViewNode(context) === null; } catch { return false; } }) && [null, undefined, 7, {}, { type: "command/run" }, { type: "command/done" }].every((event) => { try { const matched = tsMatch(event); return matched === null || typeof matched === "object"; } catch { return false; } }));

// --- the degradation contract: a broken registry is "no top-level row" ------
// §10.1.5 降级优先: the uiConversation face is a newer public surface, so a shell
// whose registry refuses the definition (or lacks the service entirely) must
// cost the top-level card and NOTHING else — apply() must still complete, and
// the trace is one browser-console line (never a session-log event, §10.3).
/** Apply the bundle again against a fresh context and report what happened.
 * `refuseRegister`/`refuseInject` make the slot service reject one entry — the
 * shape B3 is about (a taken key or an undeclared slot name). */
function applyWith(overrides = {}) {
	const { refuseRegister, refuseInject, ...ctxOverrides } = overrides;
	const fresh = [];
	const warnings = [];
	const definitionsBefore = definitionRegistrations;
	const definitionsBeforeByKind = new Map(definitionRegistrationsByKind);
	const context = {
		effect(fn) { const disposer = fn(); return typeof disposer === "function" ? disposer : () => {}; },
		locale: { register(_namespace, lang, dict) { localeDicts.set(lang, dict); return () => {}; }, bind() { return (key) => key; } },
		slots: {
			inject(name, register) {
				if (typeof refuseInject === "function" && refuseInject(name)) throw new Error(`slots.inject refused: ${name}`);
				return register();
			},
			register(options, component) {
				if (typeof refuseRegister === "function" && refuseRegister(options)) throw new Error(`slots.register refused: ${options.name}`);
				fresh.push({ options, component });
				return () => {};
			},
			entries() { return []; },
		},
		sessions: sessionsServiceStub,
		get(name) { return serviceGet(name); },
		// cordis `inject`: the default models "every service is there"; the cases
		// below override it to model a shell that lacks a service — §4.3.5's three,
		// or `uiConversation`.
		inject(_specs, callback) { return callback(scopedContext()); },
		...ctxOverrides,
	};
	const realWarn = console.warn;
	console.warn = (...args) => warnings.push(args.map((value) => String(value)).join(" "));
	// The style tag is module-scope and already installed: keep the "injected
	// once" invariant true for these extra applies too.
	const realQuery = documentStub.querySelector;
	documentStub.querySelector = () => ({});
	let thrown = null;
	try {
		moduleExports.apply(context);
	} catch (error) {
		thrown = error;
	} finally {
		documentStub.querySelector = realQuery;
		console.warn = realWarn;
	}
	return {
		fresh,
		warnings,
		thrown,
		registered: registeredDefinition,
		definitionCalls: definitionRegistrations - definitionsBefore,
		/** register() calls that landed under ONE kind during THIS apply — the reading
		 * an assertion about a single face has to use, because the total now legitimately
		 * counts two definitions (the send card and the §10.2.8.3 通道 1 row). */
		definitionCallsOf: (kind) => (definitionRegistrationsByKind.get(kind) ?? 0) - (definitionsBeforeByKind.get(kind) ?? 0),
	};
}

const refusing = applyWith({ inject(_specs, callback) { return callback({ uiConversation: { events: { register() { throw new Error("registry refused"); } } } }); } });
check("U15: a registry that REFUSES the definition does not throw out of apply()", refusing.thrown === null);
check("U15: ... it costs only the two DEFINITION-backed rows, and each one says so in the browser console (one line per face, §10.1.5's 坏了只是不渲染)", refusing.warnings.length === 2 && refusing.warnings.every((line) => line.includes("uiConversation.events.register")) && refusing.warnings.some((line) => line.includes("top-level message card stays off")) && refusing.warnings.some((line) => line.includes("the /team_session result row stays off")));
check("U15: ... while every other registration still lands (the header strip, the tool row, all THREE chat rows, the §4.3 sidebar entry)", refusing.fresh.length === 6 && refusing.fresh.filter((entry) => entry.options.name === "conversation.chat.node").length === 3 && refusing.fresh.some((entry) => entry.options.name === "tool.call.toolview" && entry.options.key === "team_link_send"));
// --- F3 (差异审计): the missing service costs the TOP-LEVEL CARD only --------
// Pre-F3 the module-level `inject` array carried `uiConversation`, so a shell
// without that service never ran `apply()` at all: the header strip, the export
// button, the deep-link opener, the tool row and the receiver's card all went
// with it. The fix is the DYNAMIC injection above — the client context has
// cordis's `ctx.inject` (registry mixin, `cordis/lib/index.js:743`), and a
// callback whose deps are unmet simply never runs.
const serviceless = applyWith({ inject(_specs, callback) { return callback({}); } });
check("F3: a shell without the uiConversation service loses ONLY the definition-backed rows — no definition is registered, the other registrations all land", serviceless.thrown === null && serviceless.warnings.length === 0 && serviceless.fresh.length === 6 && serviceless.definitionCalls === 0 && serviceless.fresh.some((entry) => entry.options.name === "tool.call.toolview") && serviceless.fresh.some((entry) => entry.options.name === "conversation.chat.node" && entry.options.key === "context"));
// The real cordis shape when the service is absent (or not yet provided): the
// injected callback is never called at all and nothing throws.
const waiting = applyWith({ inject() { return undefined; } });
check("F3: ... and a context whose inject callback never fires (the real cordis shape without the service) still applies to completion with the same registrations", waiting.thrown === null && waiting.warnings.length === 0 && waiting.fresh.length === 6 && waiting.definitionCalls === 0);
const injectless = applyWith({ inject: undefined });
check("U15: a client context that cannot inject at all is still applied to completion", injectless.thrown === null && injectless.warnings.length === 0 && injectless.fresh.length === 6 && injectless.definitionCalls === 0);
check("F3: the module-level inject array is back to the three services apply() cannot live without — uiConversation is NOT one of them (a hard dependency here would kill the whole client half)", moduleExports.inject.join(",") === "slots,sessions,locale" && moduleExports.inject.indexOf("uiConversation") === -1);
check("F3: the definition still reaches the registry through the dynamic injection when the service IS there (the §10.1.5 contract is a fallback, not a removal)", moduleExports.inject.indexOf("uiConversation") === -1 && registeredDefinition !== null && registeredDefinition.kind === "team-link-send");

// --- B3 (差异审计): one refused slot registration costs that row alone -------
// All FOUR slot registrations share one apply(): before the guard, the first
// `slots.register` to throw aborted every registration after it (and the
// deep-link opener). That includes the header strip, which was the last
// unguarded one (round-1 🔵 #3) and — running first — the most costly to lose.
const names = (result) => result.fresh.map((entry) => entry.options.name === "conversation.chat.node" ? `${entry.options.name}:${entry.options.key}` : entry.options.name).sort().join(",");
const toolRowRefused = applyWith({ refuseRegister: (options) => options.name === "tool.call.toolview" });
check("B3: a refused tool row does not abort apply()", toolRowRefused.thrown === null);
check("B3: ... and the three chat rows, the header strip and the §4.3 entry still land (5 of 6, minus the refused one)", names(toolRowRefused) === "conversation.chat.node:context,conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,conversation.session.header.actions,sidebar.footer.action" && toolRowRefused.warnings.length === 1 && toolRowRefused.warnings[0].includes("tool.call.toolview") && toolRowRefused.warnings[0].includes("other slots are unaffected"));
check("B3: ... and the §10.1.3 D definition is unaffected by a slot refusal (the faces degrade independently)", toolRowRefused.definitionCallsOf("team-link-send") === 1);
const relayRowRefused = applyWith({ refuseRegister: (options) => options.name === "conversation.chat.node" && options.key === "context" });
check("B3: a refused receiver card costs that row alone — the tool row and both top-level definitions still land", relayRowRefused.thrown === null && names(relayRowRefused) === "conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,conversation.session.header.actions,sidebar.footer.action,tool.call.toolview" && relayRowRefused.warnings.length === 1 && relayRowRefused.warnings[0].includes("conversation.chat.node") && relayRowRefused.definitionCallsOf("team-link-send") === 1);
const topRowRefused = applyWith({ refuseRegister: (options) => options.name === "conversation.chat.node" && options.key === "team-link-send" });
check("B3: a refused §10.1.3 D row costs that row alone — the other five registrations still land", topRowRefused.thrown === null && names(topRowRefused) === "conversation.chat.node:context,conversation.chat.node:team-link-team-session,conversation.session.header.actions,sidebar.footer.action,tool.call.toolview" && topRowRefused.warnings.length === 1 && topRowRefused.warnings[0].includes("team-link-send"));
const injectRefused = applyWith({ refuseInject: (name) => name === "tool.call.toolview" });
check("B3: a THROWING `slots.inject` is caught too (the tool row is the only casualty)", injectRefused.thrown === null && names(injectRefused) === "conversation.chat.node:context,conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,conversation.session.header.actions,sidebar.footer.action" && injectRefused.warnings.length === 1 && injectRefused.warnings[0].includes("slots.inject refused"));
// The header strip is the FOURTH registration and the first to run: unguarded, a
// refusal there aborted the tool row, both chat rows and the deep-link opener
// (round-1 🔵 #3 — the asymmetry B3 exists to remove).
const headerRefused = applyWith({ refuseRegister: (options) => options.name === "conversation.session.header.actions" });
check("B3: a refused HEADER strip costs that row alone — every §10.1 / §10.2.8.3 registration still lands", headerRefused.thrown === null && names(headerRefused) === "conversation.chat.node:context,conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,sidebar.footer.action,tool.call.toolview" && headerRefused.warnings.length === 1 && headerRefused.warnings[0].includes("conversation.session.header.actions") && headerRefused.warnings[0].includes("other slots are unaffected"));
check("B3: ... and the §10.1.3 D definition still registers (the strip is not on the definition's path)", headerRefused.definitionCallsOf("team-link-send") === 1);

// --- dictionary parity (the copy both faces render comes from one place) -----
const zhKeys = Object.keys(localeDicts.get("zh")).sort().join(",");
const enKeys = Object.keys(localeDicts.get("en")).sort().join(",");
check("U14: the zh and en dictionaries declare the same key set (a missing translation would silently render the key name)", zhKeys === enKeys && zhKeys.includes("sendRowTargets") && !zhKeys.includes("sendRecipients") && !zhKeys.includes("sendFoot"));
// The 2026-09-20 修订 moved A's row copy onto the outcome phrases and the busy
// badge, so the keys the OLD row rendered are gone from BOTH dictionaries and the
// new pair is in both — a key left behind by the rewrite is a dead dictionary
// entry (the same「一处事实」discipline the retired equality assertion was about).
const outcomePhraseKeysPresent = OUTCOME_PHRASE_KEYS.every((key) => zhKeys.includes(key) && enKeys.includes(key));
check("U14: the row's new copy is declared in BOTH dictionaries, and the retired row keys are gone from both (no dead entry left by the rewrite)", outcomePhraseKeysPresent && ["sendResultDelivered", "sendResultRefused", "sendResultNoAgent", "sendResultNoHolder", "sendBusyBadge", "sendBusyBadgeUnknown"].every((key) => zhKeys.includes(key) && enKeys.includes(key)) && ["sendBusyMinutes", "sendBusyUnknown", "outcomeDelivered", "outcomeRefused", "outcomeNoAgent", "outcomeNoHolder"].every((key) => !zhKeys.includes(key) && !enKeys.includes(key)));

// ---------------------------------------------------------------------------
// §4.3 sidebar「会话工具」(session tools) — the entry, the dialog, the actions.
// The design doc is the single source of truth for this UI (§4.3.1–§4.3.7);
// every assertion names the clause it pins.
// ---------------------------------------------------------------------------

const tools = moduleExports.__testing;
check("§4.3 可测面: the bundle exposes the frozen client testing surface the pure rules are judged through", tools !== undefined && tools !== null && typeof tools.visibleSessionRows === "function" && typeof tools.emptySessionToolsState === "function");
// Y7 discipline: this file must also run against a build WITHOUT the §4.3 surface
// (the red phase), so every call into it is type-guarded first — a crash would
// hide the assertion count instead of reporting the missing face.
const t9 = tools === undefined || tools === null ? {} : tools;
const pure = (name) => (...args) => (typeof t9[name] === "function" ? t9[name](...args) : undefined);
const visibleSessionRows = pure("visibleSessionRows");
const filterSessionRows = pure("filterSessionRows");
const sessionToolsBoundNote = pure("sessionToolsBoundNote");
const sessionDotState = pure("sessionDotState");
const relativeTimeText = pure("relativeTimeText");
const makeSessionToolsDialog = pure("makeSessionToolsDialog");
const makeSessionToolsEntry = pure("makeSessionToolsEntry");
const navCalls = [];
/** A scene: the two snapshots §4.3.2 reads plus the navigation face. */
function scene(list, workspaceState) {
	return {
		sessions: { list: { getSnapshot: () => list, subscribe: () => () => {} } },
		workspaces: { list: { getSnapshot: () => workspaceState, subscribe: () => () => {} } },
		uiWorkspace: { openSession(id) { navCalls.push(id); } },
	};
}
/** Every className in a flattened subtree, in document order. */
function allClasses(tree) {
	if (tree === null || tree === undefined || typeof tree !== "object") return [];
	if (Array.isArray(tree)) return tree.flatMap(allClasses);
	const here = tree.props !== undefined && typeof tree.props.className === "string" ? [tree.props.className] : [];
	return [...here, ...allClasses(tree.children)];
}
/** Open the entry the way a user does (click) and mount the dialog it rendered. */
function openDialog(entry) {
	const button = entry.tree.children[0];
	button.props.onClick();
	const element = entry.tree.children[1];
	if (element === null || element === undefined) return null;
	return { element, instance: mount(element.type, element.props) };
}
/** One dialog over one scene, mounted and ready to be driven. */
function dialogOver(list, workspaceState) {
	return mount(makeSessionToolsDialog(scene(list, workspaceState), primitivesStub), { t: tZh, onClose() {} });
}
const fill = (template, key, value) => String(template).split("{" + key + "}").join(String(value));
const rowOf = (id, over = {}) => ({ id, displayTitle: "会话 " + id, updatedAt: 2000, running: false, retainedBy: { mainView: 0 }, blank: false, ...over });
const curOf = (id, over = {}) => rowOf(id, { displayTitle: "当前 " + id, updatedAt: 3000, retainedBy: { mainView: 1 }, ...over });
const listOf = (ids, byId, phase = "ready") => ({ ids, byId, phase });
const NO_WORKSPACES = { items: [], archivedSessionIds: [] };
const popularList = listOf(["session-cur", "session-a", "session-b"], { "session-cur": curOf("session-cur"), "session-a": rowOf("session-a"), "session-b": rowOf("session-b") });

// The whole §4.3 block below needs the surface to exist. The RED phase runs this
// file against a build without it, so the guard is explicit: the missing faces are
// reported as failures FIRST (never as a crash), and the detailed assertions then
// run only where they can actually judge something.
const sessionToolsSurfacePresent = typeof t9.makeSessionToolsEntry === "function" && typeof t9.makeSessionToolsDialog === "function" && typeof t9.visibleSessionRows === "function" && typeof t9.filterSessionRows === "function" && typeof t9.sessionToolsBoundNote === "function" && typeof t9.sessionDotState === "function" && typeof t9.relativeTimeText === "function" && typeof t9.emptySessionToolsState === "function" && sessionToolsSlot !== undefined;
check("§4.3 红相守卫: the「会话工具」entry is registered into the official sidebar.footer.action slot", sessionToolsSlot !== undefined);
check("§4.3 红相守卫: the entry component factory exists (makeSessionToolsEntry)", typeof t9.makeSessionToolsEntry === "function");
check("§4.3 红相守卫: the dialog component factory exists (makeSessionToolsDialog)", typeof t9.makeSessionToolsDialog === "function");
check("§4.3 红相守卫: the selection/ordering rule exists (visibleSessionRows)", typeof t9.visibleSessionRows === "function");
check("§4.3 红相守卫: the search rule exists (filterSessionRows)", typeof t9.filterSessionRows === "function");
check("§4.3 红相守卫: the three-sentence emptiness rule exists (emptySessionToolsState)", typeof t9.emptySessionToolsState === "function");
check("§4.3 红相守卫: the bounded-presentation rule exists (sessionToolsBoundNote)", typeof t9.sessionToolsBoundNote === "function");
check("§4.3 红相守卫: the two-state status dot rule exists (sessionDotState)", typeof t9.sessionDotState === "function");
check("§4.3 红相守卫: the relative-time wording helper exists (relativeTimeText)", typeof t9.relativeTimeText === "function");
if (sessionToolsSurfacePresent) {
	// --- U12: registration, and the refusal to register a fake button -----------
	check("U12: the「会话工具」entry is registered into the official sidebar.footer.action slot", sessionToolsSlot !== undefined);
	check("U12: ... exactly once", registrations.filter((entry) => entry.options.name === "sidebar.footer.action").length === 1);
	check("U12: ... with the design's id and order (0 = AFTER the usage card's -10, in the same flex row to its right — not below it)", sessionToolsSlot.options.id === "team-link-session-tools" && sessionToolsSlot.options.order === 0 && sessionToolsSlot.options.order > -10);
	check("U12: ... in this plugin's locale namespace (that is where its t comes from)", sessionToolsSlot.options.locale === "dsh-team-link");
	check("U12: ... and the slot/id/order/limit are the literals the design names (the testing surface IS the registration's own literal)", t9.SESSION_TOOLS_SLOT === "sidebar.footer.action" && t9.SESSION_TOOLS_ID === "team-link-session-tools" && t9.SESSION_TOOLS_ORDER === 0 && t9.SESSION_TOOLS_LIMIT === 50);
	check("U12: the gap rule names every service §4.3.5 requires — nothing present means all three are reported, everything present means none", JSON.stringify(pure("sessionToolsGaps")(undefined, primitivesStub)) === JSON.stringify(["sessions", "workspaces", "uiWorkspace"]) && JSON.stringify(pure("sessionToolsGaps")(scene(popularList, NO_WORKSPACES), primitivesStub)) === "[]");

	const missingServices = applyWith({
		get(name) { return name === "sessions" ? sessionsServiceStub : undefined; },
		inject() { return undefined; },
	});
	check("U12: with any of the three services missing the entry is NOT registered at all (a fake button is worse than no button)", missingServices.thrown === null && missingServices.fresh.every((entry) => entry.options.name !== "sidebar.footer.action"));
	check("U12: ... and exactly ONE console line names what is missing (§4.3.6)", missingServices.warnings.length === 1 && missingServices.warnings[0].includes("sidebar.footer.action") && missingServices.warnings[0].includes("missing workspaces, uiWorkspace") && missingServices.warnings[0].includes("NOT registered"));
	check("U12: ... while every other face of this plugin still registers (N1: one face lost, never the plugin)", names(missingServices) === "conversation.chat.node:context,conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,conversation.session.header.actions,tool.call.toolview");

	const lateServices = applyWith({
		get() { return undefined; },
		inject(_specs, callback) { return callback(scopedContext()); },
	});
	check("U12: a shell whose services are not active yet lands the entry when they complete — and still owes only ONE line for the one window", lateServices.warnings.length === 1 && lateServices.fresh.some((entry) => entry.options.name === "sidebar.footer.action"));

	primitivesAvailable = false;
	const noPrimitives = applyWith();
	primitivesAvailable = true;
	check("U12: a shell whose seed module carries no Modal does not register the entry either — no dialog, no entry", noPrimitives.fresh.every((entry) => entry.options.name !== "sidebar.footer.action") && noPrimitives.warnings.length === 1 && noPrimitives.warnings[0].includes("ui-primitives(Modal)"));
	check("U12: ... and loses nothing else", names(noPrimitives) === "conversation.chat.node:context,conversation.chat.node:team-link-send,conversation.chat.node:team-link-team-session,conversation.session.header.actions,tool.call.toolview");
	check("U12: this half's module graph is exactly react plus the seed module — no injected package is required from the bundle", [...new Set(required)].sort().join(",") === ["@deepseek-ai/dsh-client-ui-primitives", "react"].join(","));

	// --- §4.3.1: the entry's two faces (wide row vs 56px rail) ------------------
	const emptyScope = scene(listOf([], {}, "ready"), NO_WORKSPACES);
	const entryFactory = makeSessionToolsEntry(emptyScope, primitivesStub);
	const wideEntry = mount(entryFactory, { wide: true, t: tZh });
	const wideButton = wideEntry.tree.children[0];
	check("§4.3.1: the entry is a real button carrying the label as aria-label and title", wideButton.type === "button" && wideButton.props.type === "button" && wideButton.props.className === "dshsl-st-entry" && wideButton.props["aria-label"] === tZh("sessionTools") && wideButton.props.title === tZh("sessionTools"));
	check("§4.3.1: ... announcing the dialog it opens (aria-haspopup / aria-expanded)", wideButton.props["aria-haspopup"] === "dialog" && wideButton.props["aria-expanded"] === "false");
	check("§4.3.1: the wide column renders the glyph AND the text label (【设置】's wide face)", wideButton.props["data-wide"] === "true" && wideButton.children.filter((child) => child !== null).length === 2 && wideButton.children[1].props.className === "dshsl-st-label" && treeText(wideButton.children[1]) === tZh("sessionTools"));
	const railEntry = mount(entryFactory, { wide: false, t: tZh });
	const railButton = railEntry.tree.children[0];
	check("§4.3.1: the collapsed 56px rail renders the glyph ALONE — the label moves into aria-label/title", railButton.props["data-wide"] === "false" && railButton.children.filter((child) => child !== null).length === 1 && railButton.props["aria-label"] === tZh("sessionTools") && railButton.props.title === tZh("sessionTools"));

	// --- §4.3.2: the dialog, opened from the entry ------------------------------
	const opened = openDialog(wideEntry);
	check("§4.3.1: clicking the entry opens the dialog and flips aria-expanded", opened !== null && wideEntry.tree.children[0].props["aria-expanded"] === "true");
	const openedTree = flatten(opened.instance.tree);
	const modal = treeByType(openedTree, "modal");
	check("§4.3.2: the dialog is the official body-portaled Modal (an anchored panel would be clipped by the 56px rail)", modal !== null && modal.props.title === tZh("sessionTools") && modal.props.closeLabel === tZh("sessionToolsClose") && typeof modal.props.onClose === "function");
	check("§4.3.2: ... carrying the description sentence, which states the non-goal (read/copy/export only)", modal.props.description === tZh("sessionToolsDescription") && modal.props.description.includes("不改名"));
	// C 批（§3.1）: 团队面板是**同一个入口里的分区**，排在会话列表之后、footer 之前（
	// 面板还没取数时它渲染的是 loading 行 + 刷新按钮，所以这两个类是这一相里的固定成员）。
	// C 批（§3.1）: 团队面板是**同一个入口里的分区**，排在会话列表之后、footer 之前。面板此刻
	// 处于哪一相取决于这条 shell 有没有 fetch（loading / 取数失败），所以那一格按「二者之一」判，
	// 其余每一格仍是逐字的严格相等。
	const bodyClasses = allClasses(modal);
	// ★ 批 2a（设计档 docs/2026-12-13-panel-activities-design.md §5.1 · 用户裁决 D1）：**这一条随单滚动区改准**
	// —— 会话列表（这一相是空态句）＋ 状态行 ＋ 团队面板现在被**同一个** `div.dshsl-st-scroll` 收进去
	// （§5.1 第 2 条要求的就是这个容器），所以「文档顺序」里多出这一个容器类；顺序本身（计数 → 搜索 →
	// 滚动区[空态/列表 → 状态行 → 面板] → 页脚）一字未变，页脚仍在最后。
	check("§4.3.2: the body follows the design's order — header count, search, then the single scroll region (list/empty, live line, the read-only team panel), with the footer last",
		bodyClasses.slice(0, 6).join(",") === "dshsl-st-count,dshsl-st-search,dshsl-st-scroll,dshsl-st-empty,dshsl-st-live,dshsl-pn"
			&& (bodyClasses[6] === "dshsl-pn-loading" || bodyClasses[6] === "dshsl-pn-fail")
			&& bodyClasses.slice(7).join(",") === "dshsl-pn-refresh,dshsl-st-foot,dshsl-st-range,dshsl-st-close");
	check("§4.3.2: the header carries the current count", treeText(treeByClass(openedTree, "dshsl-st-count")) === fill(tZh("sessionToolsCount"), "count", 0));
	check("§4.3.2: the search box is a labelled search input", treeByClass(openedTree, "dshsl-st-search").props.type === "search" && treeByClass(openedTree, "dshsl-st-search").props["aria-label"] === tZh("sessionToolsSearch"));

	// --- U13 (§4.3.6, N7): the three emptinesses are three different sentences ---
	const loadingTree = flatten(dialogOver(listOf(["session-cur"], { "session-cur": curOf("session-cur") }, "pending"), NO_WORKSPACES).tree);
	const loadingText = treeText(treeByClass(loadingTree, "dshsl-st-empty"));
	check("U13: an unread list says「读取中…」and never presents itself as an empty list", loadingText === tZh("sessionToolsLoading") && treeByClass(loadingTree, "dshsl-st-list") === null);

	const noMatchDialog = dialogOver(popularList, NO_WORKSPACES);
	treeByClass(flatten(noMatchDialog.tree), "dshsl-st-search").props.onChange({ target: { value: "zzz" } });
	const noMatchTree = flatten(noMatchDialog.tree);
	const noMatchText = treeText(treeByClass(noMatchTree, "dshsl-st-empty"));
	check("U13: a search that matches nothing says so WITH the query — and is not shown as an empty list", noMatchText === fill(tZh("sessionToolsNoMatch"), "query", "zzz") && noMatchText.includes("zzz") && treeByClass(noMatchTree, "dshsl-st-list") === null);

	// The third sentence fires when the visible set is EMPTY. It is genuinely empty
	// when every row is dropped by §4.3.2's rule — here: the whole account archived.
	const noneText = treeText(treeByClass(flatten(dialogOver(listOf(["session-cur", "session-b"], { "session-cur": curOf("session-cur"), "session-b": rowOf("session-b") }), { items: [], archivedSessionIds: ["session-cur", "session-b"] }).tree), "dshsl-st-empty"));
	// G 语义变更（批次 4 / owner 裁定 ③ / §4.3.2）: the list is about the OTHER sessions,
	// so the current one is dropped. The old assertion here pinned the opposite reading
	// (「当前会话和其他会话一样」⇒ 单独在场时画出那一行）—— it is rewritten, not deleted,
	// and its replacement states both halves: the only-current list is EMPTY, while a
	// list with other sessions is not.
	const onlyCurrentTree = flatten(dialogOver(listOf(["session-cur"], { "session-cur": curOf("session-cur") }), NO_WORKSPACES).tree);
	check("G: 只剩当前会话 ⇒ 显示「暂无其他会话」并一行都不画（丢弃当前会话，而不是把它列出来）", (() => {
		const emptyNode = treeByClass(onlyCurrentTree, "dshsl-st-empty");
		const rows = treeAllByClass(onlyCurrentTree, "dshsl-st-row");
		const ok = treeText(emptyNode) === tZh("sessionToolsNone") && rows.length === 0 && treeText(treeByClass(onlyCurrentTree, "dshsl-st-count")) === fill(tZh("sessionToolsCount"), "count", 0);
		return ok || (console.log(`     实测读数 ${JSON.stringify({ empty: treeText(emptyNode), rows: rows.map((row) => row.props["data-session"]) })}`), false);
	})());
	const otherSessionsTree = flatten(dialogOver(popularList, NO_WORKSPACES).tree);
	check("G 对照: 有**其他**会话时列表照常非空、不显示空态句——丢弃的只是当前会话本身", treeByClass(otherSessionsTree, "dshsl-st-empty") === null && treeAllByClass(otherSessionsTree, "dshsl-st-row").length === 2 && treeAllByClass(otherSessionsTree, "dshsl-st-row").every((row) => row.props["data-session"] !== "session-cur"));
	check("U13: a range with no OTHER session says「暂无其他会话」(the third sentence)", noneText === tZh("sessionToolsNone"));
	check("U13: the three sentences are three DIFFERENT sentences and none of them leaks a dictionary key (N7)", new Set([loadingText, noMatchText, noneText]).size === 3 && [loadingText, noMatchText, noneText].every((text) => typeof text === "string" && text.length > 0 && text.indexOf("sessionTools") !== 0));
	check("U13: ... and they are the sentences the design names", loadingText.includes("读取中") && noMatchText.includes("没有匹配") && noneText.includes("暂无其他会话"));

	// --- U13/§4.3.6 (N6): a bounded presentation must SAY it is bounded ----------
	const manyIds = Array.from({ length: 60 }, (_, i) => "session-" + String(i).padStart(3, "0"));
	const manyById = {};
	manyIds.forEach((id, i) => { manyById[id] = rowOf(id, { updatedAt: 1000 + i }); });
	const manyTree = flatten(dialogOver(listOf(manyIds, manyById), NO_WORKSPACES).tree);
	check("U13: over the display cap the list says「共 N 个，仅显示前 M 个（搜索可收窄）」with the TRUE total", treeText(treeByClass(manyTree, "dshsl-st-bound")) === fill(fill(tZh("sessionToolsBound"), "total", 60), "shown", 50));
	check("U13: ... draws exactly the cap's rows, and the header count is the number actually drawn", treeAllByClass(manyTree, "dshsl-st-row").length === 50 && treeText(treeByClass(manyTree, "dshsl-st-count")) === fill(tZh("sessionToolsCount"), "count", 50));
	const atCapIds = manyIds.slice(0, 50);
	const atCapTree = flatten(dialogOver(listOf(atCapIds, Object.fromEntries(atCapIds.map((id) => [id, manyById[id]]))), NO_WORKSPACES).tree);
	check("U13 对照: at exactly the cap there is NO annotation — the note reports a cut, not a size", treeByClass(atCapTree, "dshsl-st-bound") === null && treeAllByClass(atCapTree, "dshsl-st-row").length === 50);
	check("U13 对照: an ordinary short list carries no annotation either, and the rule agrees", treeByClass(noMatchTree, "dshsl-st-bound") === null && sessionToolsBoundNote({ total: 3, shown: 3 }) === null && sessionToolsBoundNote({ total: 60, shown: 50 }) !== null);

	// --- §4.3.2: the range, its default, and what it filters --------------------
	// 批次 4 (G): the current session is dropped from EVERY range, so the workspace-range
	// fixture needs a second IN-workspace session — otherwise the range assertion below
	// would pass for the wrong reason (an empty list narrows trivially).
	const ws = { items: [{ workspaceId: "ws-1", path: "/ws/team", title: "工作区甲", sessionIds: ["session-cur", "session-a"] }], archivedSessionIds: [] };
	const wsList = listOf(["session-cur", "session-a", "session-b"], { "session-cur": curOf("session-cur", { cwd: "/ws/team" }), "session-a": rowOf("session-a", { cwd: "/ws/team" }), "session-b": rowOf("session-b") });
	const wsDialog = dialogOver(wsList, ws);
	const wsTree = flatten(wsDialog.tree);
	const rangeGroup = treeByClass(wsTree, "dshsl-st-range");
	check("§4.3.2: the range defaults to「当前工作区」, and the footer offers「全部工作区」beside it", rangeGroup.children[0].props["aria-pressed"] === "true" && rangeGroup.children[1].props["aria-pressed"] === "false" && treeText(rangeGroup.children[0]) === tZh("sessionToolsRangeCurrent") && treeText(rangeGroup.children[1]) === tZh("sessionToolsRangeAll"));
	check("§4.3.2: the current-workspace range really narrows — the in-workspace session shows, the outside one does not, and the current session is not listed either (批次 4)", treeAllByClass(wsTree, "dshsl-st-row").length === 1 && treeAllByClass(wsTree, "dshsl-st-row")[0].props["data-session"] === "session-a" && treeText(treeByClass(wsTree, "dshsl-st-count")) === fill(tZh("sessionToolsCount"), "count", 1));
	check("§4.3.2: the range control is a labelled group (a11y) and the switch is one click", rangeGroup.props.role === "group" && typeof rangeGroup.props["aria-label"] === "string");
	rangeGroup.children[1].props.onClick();
	const allTree = flatten(wsDialog.tree);
	check("§4.3.2: switching to「全部工作区」lists the outside session and appends its workspace name to the time line", treeAllByClass(allTree, "dshsl-st-row").length === 2 && treeText(treeByClass(allTree, "dshsl-st-time")).includes("工作区甲"));
	check("§4.3.2: ... and the pressed state follows the switch", treeByClass(allTree, "dshsl-st-range").children[1].props["aria-pressed"] === "true");

	// --- §4.3.2/§4.3.3: the selection rule and the row ---------------------------
	const ruleList = listOf(
		["session-cur", "session-a", "session-sub", "session-arch", "session-blank", "session-new"],
		{
			"session-cur": curOf("session-cur"),
			"session-a": rowOf("session-a", { updatedAt: 5000 }),
			"session-sub": rowOf("session-sub", { origin: "subagent" }),
			"session-arch": rowOf("session-arch"),
			"session-blank": rowOf("session-blank", { blank: true }),
			"session-new": { id: "session-new", displayTitle: "本地新会话", updatedAt: 1, running: false, retainedBy: {}, blank: false },
		},
	);
	const ruleRows = visibleSessionRows(ruleList, { items: [], archivedSessionIds: ["session-arch"] }, "session-cur", "all");
	check("§4.3.2: subagent rows, archived rows, blank rows and (批次 4) the CURRENT session are dropped; a row that exists only locally is kept", JSON.stringify(ruleRows.map((row) => row.id)) === JSON.stringify(["session-a", "session-new"]));
	check("§4.3.2: ... ordered by updatedAt descending", ruleRows.map((row) => row.updatedAt).join(",") === "5000,1");
	check("§4.3.2 (批次 4 对照): 只有把 `currentId` 传进来才丢——同一份 list 用 undefined 当 currentId 时 `session-cur` 仍在（丢的是**当前会话**这条事实，不是这个 id 本身）", JSON.stringify(visibleSessionRows(ruleList, { items: [], archivedSessionIds: ["session-arch"] }, undefined, "all").map((row) => row.id)) === JSON.stringify(["session-a", "session-cur", "session-new"]));
	check("§4.3.2: the search matches the title and the id, case-insensitively, and a blank query filters nothing", filterSessionRows(ruleRows, "NEW").length === 1 && filterSessionRows(ruleRows, "session-a").length >= 1 && filterSessionRows(ruleRows, "   ").length === ruleRows.length);
	check("§4.3.2: the current session is the one the main view retains (the official convention, retainedBy.mainView)", pure("currentSessionIdOf")(ruleList) === "session-cur" && pure("currentSessionIdOf")(listOf(["session-a"], { "session-a": rowOf("session-a") })) === undefined);

	const rowTree = flatten(dialogOver(popularList, NO_WORKSPACES).tree);
	const rowNodes = treeAllByClass(rowTree, "dshsl-st-row");
	check("§4.3.3: one row per visible session, each addressable by its session id (当前会话不在其中——批次 4)", rowNodes.length === 2 && rowNodes.map((row) => row.props["data-session"]).join(",") === "session-a,session-b");
	const firstRow = rowNodes[0];
	const openButton = treeByClass(firstRow, "dshsl-st-open");
	check("§4.3.3: the row's clickable face is one real button — Enter/Space open the session, no keydown shim to forget", openButton !== null && openButton.type === "button" && openButton.props.type === "button" && typeof openButton.props.onClick === "function");
	check("§4.3.3: ... and it carries the title (in the accessible name and on the element)", openButton.props["aria-label"] === fill(tZh("sessionToolsOpenLabel"), "title", "会话 session-a") && treeText(treeByClass(firstRow, "dshsl-st-title")) === "会话 session-a" && treeByClass(firstRow, "dshsl-st-title").props.title === "会话 session-a");
	check("§4.3.3: the relative time comes from the OFFICIAL bucketing helper, worded by this plugin's dictionary", treeText(treeByClass(firstRow, "dshsl-st-time")).length > 0 && relativeTimeText(primitivesStub, Date.now() - 5 * 60000, Date.now(), tZh) === "5分钟" && relativeTimeText(primitivesStub, Date.now(), Date.now(), tZh) === "刚刚" && relativeTimeText(undefined, 0, Date.now(), tZh) === tZh("sessionToolsTimeUnknown"));
	check("§4.3.3: the status dot is EXACTLY two states — running / idle — across the whole input matrix", (() => {
		const matrix = [{ running: true }, { running: false }, { running: true, blank: true }, { running: false, retainedBy: { mainView: 1, subagent: 2 } }, {}, { running: true, origin: "subagent" }].map((row) => sessionDotState(row));
		return new Set(matrix).size === 2 && matrix.every((state) => state === "running" || state === "idle");
	})());
	check("§4.3.3: ... and the dot's state is readable as text, not by colour alone", firstRow.props["data-state"] === "idle" && treeText(treeByClass(firstRow, "dshsl-st-sr")) === tZh("sessionToolsIdle"));
	const sessionRunningRow = treeAllByClass(flatten(dialogOver(listOf(["session-r"], { "session-r": rowOf("session-r", { running: true }) }), NO_WORKSPACES).tree), "dshsl-st-row")[0];
	check("§4.3.3: ... a running session reads「运行中」while an idle one reads「空闲」", sessionRunningRow.props["data-state"] === "running" && treeText(treeByClass(sessionRunningRow, "dshsl-st-sr")) === tZh("sessionToolsRunning") && treeText(treeByClass(sessionRunningRow, "dshsl-st-sr")) !== tZh("sessionToolsIdle"));
	const rowActions = treeAllByClass(firstRow, "dshsl-st-act");
	check("§4.3.3: the row carries exactly two actions — copy and export — each named with the session's own title", rowActions.length === 2 && rowActions[0].props["aria-label"] === fill(tZh("sessionToolsCopyLabel"), "title", "会话 session-a") && rowActions[1].props["aria-label"] === fill(tZh("sessionToolsExportLabel"), "title", "会话 session-a") && treeText(rowActions[0]) === tZh("sessionToolsCopy") && treeText(rowActions[1]) === tZh("sessionToolsExport"));
	const cssText = String(styleTags[0].textContent);
	check("§4.3.3: the two actions are hidden until the row is hovered or focused — the reveal is one stylesheet rule", cssText.includes(".dshsl-st-row:hover .dshsl-st-actions,.dshsl-st-row:focus-within .dshsl-st-actions{opacity:1}") && cssText.includes(".dshsl-st-actions{display:flex;align-items:center;gap:4px;flex:none;opacity:0"));

	// --- §4.3.4: the three actions ----------------------------------------------
	const liveDialog = dialogOver(popularList, NO_WORKSPACES);
	// 批次 4 (G): the current session is no longer row 0 — the visible rows are now
	// [session-a, session-b], so the row under test is index 0 (it used to be 1).
	treeAllByClass(treeAllByClass(flatten(liveDialog.tree), "dshsl-st-row")[0], "dshsl-st-act")[0].props.onClick();
	await new Promise((resolve) => setImmediate(resolve));
	const liveTree = flatten(liveDialog.tree);
	const copiedAction = treeAllByClass(treeAllByClass(liveTree, "dshsl-st-row")[0], "dshsl-st-act")[0];
	check("§4.3.4: copying writes the SAME deep link the conversation-header button emits", clipboardWrites.length === 1 && clipboardWrites[0] === "dsh://session/session-a");
	check("§4.3.4: ... the button flashes「已复制 ✓」and its accessible name switches with it", treeText(copiedAction) === tZh("sessionToolsCopied") && copiedAction.props["data-copied"] === "true" && copiedAction.props["aria-label"] === fill(tZh("sessionToolsCopiedLabel"), "title", "会话 session-a"));
	const liveRegion = treeByClass(liveTree, "dshsl-st-live");
	check("§4.3.4: ... and the result is announced in a live region that carries the link", liveRegion.props.role === "status" && liveRegion.props["aria-live"] === "polite" && treeText(liveRegion) === fill(tZh("sessionToolsCopiedNote"), "link", "dsh://session/session-a"));
	check("§4.3.4: ... and only that row's copy button changes (the other rows are untouched)", treeAllByClass(treeAllByClass(liveTree, "dshsl-st-row")[1], "dshsl-st-act")[0].props["data-copied"] === "false" && clipboardWrites.length === 1);

	const exportDialog = dialogOver(popularList, NO_WORKSPACES);
	const hrefBefore = windowStub.location.href;
	treeAllByClass(treeAllByClass(flatten(exportDialog.tree), "dshsl-st-row")[0], "dshsl-st-act")[1].props.onClick();
	check("§4.3.4: exporting NAVIGATES to the host route, with the parameter encoded and the format pinned", windowStub.location.href === "/team-link/export?session=" + encodeURIComponent("session-a") + "&format=md");
	windowStub.location.href = hrefBefore;

	const populatedEntry = mount(makeSessionToolsEntry(scene(popularList, NO_WORKSPACES), primitivesStub), { wide: true, t: tZh });
	const populatedDialog = openDialog(populatedEntry);
	navCalls.length = 0;
	treeByClass(treeAllByClass(flatten(populatedDialog.instance.tree), "dshsl-st-row")[0], "dshsl-st-open").props.onClick();
	check("§4.3.3: clicking the row opens THAT session through the public navigation face (uiWorkspace.openSession)", navCalls.length === 1 && navCalls[0] === "session-a");
	check("§4.3.3: ... and the dialog closes — the navigation itself is the answer, and closing hands focus back", populatedEntry.tree.children[1] === null);

	const hostileScope = {
		sessions: { list: { getSnapshot() { throw new Error("service died"); } } },
		workspaces: { list: { getSnapshot() { throw new Error("service died"); } } },
		uiWorkspace: { openSession() { throw new Error("navigation died"); } },
	};
	const hostileDialog = mount(makeSessionToolsDialog(hostileScope, primitivesStub), { t: tZh, onClose() {} });
	let hostileThrew = false;
	let hostileTree = null;
	const realWarnHostile = console.warn;
	console.warn = () => {};
	try {
		hostileTree = flatten(hostileDialog.tree);
		treeByClass(hostileTree, "dshsl-st-search").props.onChange({ target: { value: "x" } });
		hostileTree = flatten(hostileDialog.tree);
	} catch (error) {
		hostileThrew = true;
	} finally {
		console.warn = realWarnHostile;
	}
	check("§4.3.6 降级: a service that dies mid-flight degrades to a READING instead of taking the session down", hostileThrew === false && hostileTree !== null && treeByClass(hostileTree, "dshsl-st-empty").props["data-empty"] === "sessionToolsLoading" && treeAllByClass(hostileTree, "dshsl-st-row").length === 0);

	// --- §4.3.7: keyboard, focus return and reduced motion ----------------------
	const focusEntry = mount(entryFactory, { wide: true, t: tZh });
	const focusDialog = openDialog(focusEntry);
	check("§4.3.7: the official Modal owns Escape — its onClose IS the entry's close handler (one close path for Esc, the mask, the button and a successful open)", focusDialog !== null && focusDialog.element.props.onClose === focusEntry.tree.children[1].props.onClose);
	focusCalls.length = 0;
	focusDialog.instance.tree.props.onClose();
	check("§4.3.7: closing returns focus to the entry, and the dialog is gone", focusCalls.length === 1 && focusEntry.tree.children[1] === null && focusEntry.tree.children[0].props["aria-expanded"] === "false");
	check("§4.3.7: reduced motion is respected — the reveal's transition is dropped under the media query", cssText.includes("@media (prefers-reduced-motion: reduce){.dshsl-st-actions{transition:none}}"));

	// --- dictionary parity for the new copy -------------------------------------
	const zhDict = localeDicts.get("zh");
	const enDict = localeDicts.get("en");
	const sessionToolsKeys = Object.keys(zhDict).filter((key) => key.indexOf("sessionTools") === 0 && key.indexOf("sessionToolsTime") !== 0);
	check("§4.3: every §4.3 sentence is declared in BOTH dictionaries (a missing translation would render the key name)", sessionToolsKeys.length >= 20 && sessionToolsKeys.every((key) => typeof enDict[key] === "string") && sessionToolsKeys.every((key) => zhDict[key] !== key && enDict[key] !== key));
	check("§4.3: the time buckets are declared per unit, like the official surface's own words", ["sessionToolsTimeNow", "sessionToolsTimeMinutes", "sessionToolsTimeHours", "sessionToolsTimeDays", "sessionToolsTimeMonths", "sessionToolsTimeYears", "sessionToolsTimeUnknown"].every((key) => typeof zhDict[key] === "string" && typeof enDict[key] === "string"));

}

// ---------------------------------------------------------------------------
// U14 (§4.4, work face ④): a deep link really switches the main view. The defect
// was a SILENT no-op — ctx.sessions.open(id), a method the sessions SERVICE does
// not have. The judgement is the CURRENT SESSION ID, read the way the app itself
// reads it (retainedBy.mainView), never "some function was called".
// ---------------------------------------------------------------------------

const deepRowOf = (id) => ({ id, displayTitle: "目标会话 " + id, updatedAt: 2, running: false, retainedBy: { mainView: 0 }, blank: false });
/** The deep-link judgement reader: the row the main view retains (ui-workspace's
 * own mainSessionId). */
const currentSessionId = (list) => Object.values(list.byId).find((row) => (row.retainedBy || {}).mainView > 0)?.id;
/** A boot context for /s/<id>: the fixture's navigation stub MODELS the real
 * service — opening a session moves mainView onto it — so "the id moved" is a
 * fact about the plugin's call, not about the stub's bookkeeping. */
function deepLinkEnv(targetId, options = {}) {
	const byId = { "session-here": { id: "session-here", displayTitle: "当前会话", updatedAt: 1, running: false, retainedBy: { mainView: 1 }, blank: false } };
	if (options.present !== false) byId[targetId] = deepRowOf(targetId);
	const list = { ids: Object.keys(byId), byId, phase: "ready" };
	const nav = [];
	const slotNames = [];
	const sessionsService = { list: { getSnapshot: () => list } };
	const workspacesService = { list: { getSnapshot: () => ({ items: [], archivedSessionIds: [] }) } };
	const uiWorkspace = options.withoutNavigation === true ? undefined : {
		openSession(id) {
			if (options.navigationThrows === true) throw new Error("navigation died");
			nav.push(id);
			for (const key of Object.keys(byId)) byId[key].retainedBy = { mainView: key === id ? 1 : 0 };
		},
	};
	const scope = { uiConversation: uiConversationStub, sessions: sessionsService, workspaces: workspacesService, uiWorkspace };
	scope.get = (name) => scope[name];
	const context = {
		effect(fn) { const disposer = fn(); return typeof disposer === "function" ? disposer : () => {}; },
		locale: { register() { return () => {}; }, bind() { return (key) => key; } },
		slots: { inject(_name, register) { return register(); }, register(options) { slotNames.push(options.name); return () => {}; }, entries() { return []; } },
		sessions: sessionsService,
		get(name) { return name === "sessions" ? sessionsService : name === "workspaces" ? workspacesService : name === "uiWorkspace" ? uiWorkspace : undefined; },
		inject(_specs, callback) { return callback(scope); },
	};
	return { context, list, byId, nav, slotNames };
}
function applyCapturingWarnings(context) {
	const lines = [];
	const realWarn = console.warn;
	console.warn = (...args) => lines.push(args.map((value) => String(value)).join(" "));
	let thrown = null;
	try {
		moduleExports.apply(context);
	} catch (error) {
		thrown = error;
	} finally {
		console.warn = realWarn;
	}
	return { lines, thrown };
}

const pathnameBefore = windowStub.location.pathname;
windowStub.location.pathname = "/s/session-target";

const deepA = deepLinkEnv("session-target");
moduleExports.apply(deepA.context);
check("U14: the deep link focuses the linked session at boot through the public navigation face", deepA.nav.join(",") === "session-target");
check("U14 判据: ... and the CURRENT SESSION ID really changed to the target (retainedBy.mainView is the judgement)", currentSessionId(deepA.list) === "session-target");
check("U14 对照: ... while the session the app booted on no longer holds the main view (so the assertion is about movement)", deepA.byId["session-here"].retainedBy.mainView === 0);
check("U14: the deep link is applied once, not once per retry", deepA.nav.length === 1);

const pendingTimers = [];
const realSetTimeout = windowStub.setTimeout;
windowStub.setTimeout = (fn, ms) => { pendingTimers.push({ fn, ms }); return 0; };
windowStub.location.pathname = "/s/session-late";
const deepB = deepLinkEnv("session-late", { present: false });
moduleExports.apply(deepB.context);
check("U14: a deep link to a session the list has not reported yet focuses nothing YET — it waits (the existing retry loop is kept)", deepB.nav.length === 0 && pendingTimers.length === 1 && pendingTimers[0].ms === 200);
check("U14 对照: ... and the current session is still the one the app booted with", currentSessionId(deepB.list) === "session-here");
deepB.byId["session-late"] = deepRowOf("session-late");
deepB.list.ids.push("session-late");
pendingTimers[0].fn();
check("U14: ... and the frame is focused the moment it appears in the list", deepB.nav.join(",") === "session-late" && currentSessionId(deepB.list) === "session-late");
windowStub.setTimeout = realSetTimeout;

windowStub.location.pathname = "/s/session-target";
const deepC = deepLinkEnv("session-target", { withoutNavigation: true });
const appliedC = applyCapturingWarnings(deepC.context);
check("U14 降级: a shell without uiWorkspace loses the FOCUS step only — the deep link opens and nothing throws", appliedC.thrown === null && deepC.nav.length === 0);
check("U14 降级: ... and §4.3's own rule holds in that same shell (no uiWorkspace ⇒ no「会话工具」entry, everything else applied)", deepC.slotNames.indexOf("sidebar.footer.action") === -1 && deepC.slotNames.length === 5);

windowStub.location.pathname = "/s/session-target";
const deepD = deepLinkEnv("session-target", { navigationThrows: true });
const appliedD = applyCapturingWarnings(deepD.context);
check("U14: a navigation that fails leaves exactly ONE trace line and does not break the open flow", appliedD.thrown === null && appliedD.lines.filter((line) => line.includes("uiWorkspace.openSession")).length === 1 && deepD.nav.length === 0);
check("U14: ... and the current session is untouched by a failed focus", currentSessionId(deepD.list) === "session-here");

const codeLinesOf = (text) => text.split("\n").map((line) => line.trim()).filter((line) => line !== "" && line.indexOf("//") !== 0 && line.indexOf("*") !== 0);
check("U14 病灶锁: the silent CALL is gone from the bundle's code (the sessions face has no open() to call)", !codeLinesOf(SOURCE).some((line) => line.indexOf("ctx.sessions.open(") !== -1));
check("U14: ... and the focus goes through the published navigation action, taken at runtime with ctx.inject", SOURCE.includes('ctx.inject(["uiWorkspace"], focus)') && SOURCE.includes("navigation.openSession(id)"));

// ---------------------------------------------------------------------------
// C 批（客户端面 · C1）· §3.0 跨半边取数通道 ＋ 「会话工具」入口里的团队面板分区
// 设计档 docs/client-panel-batch-design-2026-09-27.md §3.0/§3.1/§3.2/§3.4；
// 判据 W1–W3 · W5–W7 · W9（客户端侧）；断言名以判据号开头 = 红相读数的名字。
// ---------------------------------------------------------------------------

const pnTools9 = moduleExports.__testing;
const pnPure9 = (name) => (...args) => (typeof pnTools9?.[name] === "function" ? pnTools9[name](...args) : undefined);
const panelUrlOf = pnPure9("panelUrl");
const panelSectionsOf = pnPure9("panelSections");
const panelUnavailableOf = pnPure9("panelUnavailableText");
const panelSectionUnavailableOf = pnPure9("panelSectionUnavailableText");

/** 宿主会给出的那一份响应（形状照 §3.0：placementLine + 五段，每段带 present/lines）。 */
const PN_BADGE_LEAD = { state: "agent-team-lead", label: "agent-team·Lead" };
const PN_BADGE_MEMBER = { state: "agent-team-member", label: "agent-team·成员" };
const PN_BADGE_SESSIONS = { state: "sessions", label: "多会话" };
const PN_UNREAD_NOTE = "未读（本面板只读了前 12 行）—— 本行未读取会话日志：verdict / 静默时长 / goal 均未判定（代理状态见上面那一行）。";
const PN_VERDICT_LINE = "verdict=ok · 代理=idle · goal=无 · 静默 2min";
const panelPayload = {
	ok: true,
	generatedAt: 1758900000000,
	placementLine: "存储：设置服务（team-link 命名空间）",
	form: { present: true, conclusion: "档位结论：当前没有团队处于 agent-team 档（都是多会话档）。结论：agent-team 档应叫「单会话兜底档」，不是「另一种平等的形态」—— 多会话不可用时才切，切过去就等于放弃跨会话的全部能力。", badges: { "session-pn-00": PN_BADGE_SESSIONS } },
	teams: { present: true, lines: ["- panel-team — workspace=D:/ws · policy.writer=coordinator · 角色 2 个", "    角色 coordinator：现任 session-self（自 2023-11-14 22:13:20） · 版本史末条：session-self 2023-11-14 22:13:20 → 现任"] },
	pending: { present: true, lines: ["- panel-team/coordinator → 继任者 session-pn-next · token tok-9f8e…c3bb（掩码——完整令牌只在 prepare 的一次性返回里给出） · 创建 2023-11-14 22:13:20 · 到期 2026-09-27 00:00:00 · 绑定 team=panel-team role=coordinator · 已迁移 0 条"] },
	watchdogs: { present: true, lines: ["- wd-panel · team=panel-team · 观察者 session-self（空闲） → 目标 session-pn-00 · 静默阈 10min · 巡检 5min · 到期 2026-09-27 00:00:00"] },
	tasksTail: {
		present: true,
		lines: ["- panel-team/tasks.md：共 7 行，显示 5 条 · baseHash=deadbeefdeadbeef（仅供参考/审计：tasks 只追加、不接受 baseHash 参数）", "    6 | 2026-09-26T21:30:00.000Z | session-lead | plan | t-8 | 第二件事"],
		// 🔵#4 起宿主的派生行带**团队归属头**（`- <team>/tasks.md：` 开场 + 四空格续行）：夹具照实回填。
		derived: ["- panel-team/tasks.md：（派生读数：扫描最近 500 行；逐任务给「最后主张」与「未消解存疑」——是读数，不是裁决）", "    - t-7 · 4 行 · 最后主张 done（2026-09-26 21:19 · session-wb）· ⚠ 未消解存疑 1 条"],
	},
	sessions: {
		present: true,
		lines: [],
		rows: [
			{ id: "session-pn-00", badge: PN_BADGE_SESSIONS, lines: ["- session-pn-00 — ○ 空闲 · 创建于 2026-09-27 09:00:00", "活性：" + PN_VERDICT_LINE] },
			{ id: "session-pn-12", badge: PN_BADGE_SESSIONS, lines: ["- session-pn-12 — ○ 空闲 · 创建于 2026-09-27 09:00:12", "活性：" + PN_UNREAD_NOTE] },
		],
		tail: ["读窗：默认前 12 行", "未读 4 行（读窗 12/共 16 行）：读第 13–24 行 → offset=12；或点名 → readIds=[" + '"session-pn-12", …]'],
		page: { offset: 0, size: 12, total: 16, nextOffset: 12 },
	},
};
/** 一条带缺口的响应：形态段缺席（R4 的正例）。 */
const panelPayloadGapped = {
	...panelPayload,
	watchdogs: { present: false, lines: [], unavailable: { reason: "看门狗段读取失败：宿主 policy.get() 抛错" } },
};

const panelFetches = [];
const panelClipboardMark = () => clipboardWrites.length;
/** 一个**假** fetch：记录被取的 URL，按夹具给响应（或直接拒）。 */
function panelFetchStub(payload, options = {}) {
	return (url) => {
		panelFetches.push(String(url));
		if (options.reject === true) return Promise.reject(new Error("network down"));
		const status = options.status ?? 200;
		return Promise.resolve({
			status,
			ok: status === 200,
			text: () => Promise.resolve(options.rawText ?? JSON.stringify(payload)),
		});
	};
}
/** 把入口当前那棵子树里的 dialog 重新挂一遍（stub 的 mount 只吃挂载那一刻的 props，
 * 所以父组件重渲染之后要重新取一次）。 */
function panelDialogOf9(entry) {
	const element = entry.tree.children[1];
	if (element === null || element === undefined) return null;
	return mount(element.type, element.props);
}
const panelLines = (tree) => treeAllByClass(tree, "dshsl-pn-line").map((node) => treeText(node));
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** 面板与既有「会话工具」共用同一个入口/dialog（不新造 Modal）：这一条在红绿两相都该成立，
 * 它是「面板没有另造一个载体」的负相控制项。 */
check("W1 ★ 负相（控制项，红绿两相都该成立）: 侧栏入口仍然**只有一个**、插槽注册总数没变 —— 面板没有另造一个 Modal 或第二个入口",
	registrations.filter((entry) => entry.options.name === "sidebar.footer.action").length === 1 && registrations.length === 6);
// 覆盖面本身也要红：Y7 纪律 —— 缺哪一面就报哪一面的名字，绝不把「没实现」伪装成「块被跳过」。
check("W1 红相守卫: 面板取数面存在（panelUrl）", typeof pnTools9?.panelUrl === "function");
check("W1 红相守卫: 面板渲染模型存在（panelSections / PANEL_SECTION_KEYS）", typeof pnTools9?.panelSections === "function" && Array.isArray(pnTools9?.PANEL_SECTION_KEYS));
check("W3 红相守卫: 面板降级句存在（panelUnavailableText / panelSectionUnavailableText）", typeof pnTools9?.panelUnavailableText === "function" && typeof pnTools9?.panelSectionUnavailableText === "function");
check("W3 红相守卫: 响应解析面存在（readPanelState）", typeof pnTools9?.readPanelState === "function");
const panelSurfacePresent = typeof pnTools9?.makeSessionToolsEntry === "function" && typeof pnTools9?.makeSessionToolsDialog === "function" && typeof pnTools9?.panelUrl === "function" && typeof pnTools9?.panelSections === "function" && typeof pnTools9?.readPanelState === "function" && typeof pnTools9?.panelUnavailableText === "function" && typeof pnTools9?.panelSectionUnavailableText === "function" && Array.isArray(pnTools9?.PANEL_SECTION_KEYS);
check("★ 覆盖缺口（不冒充红相）: 被测面与 bundle 事实一致 —— 面板面缺席时源码里也确实没有这个分区（`dshsl-pn`），实现之后两者一起转真；半成品（导出面在、分区不渲染）在这里必红",
	panelSurfacePresent === SOURCE.includes("dshsl-pn"));

if (panelSurfacePresent) {
	// --- W1：面板在**既有侧栏入口**里（不新造 Modal），入口缺席也不报错 --------------
	windowStub.fetch = panelFetchStub(panelPayload);
	const pnEntry = mount(makeSessionToolsEntry(scene(popularList, NO_WORKSPACES), primitivesStub), { wide: true, t: tZh });
	const pnOpened = openDialog(pnEntry);
	await settle();
	const pnReadyDialog = panelDialogOf9(pnEntry);
	const pnReadyTree = flatten(pnReadyDialog === null ? null : pnReadyDialog.tree);
	check("W1: 面板是既有「会话工具」入口 dialog 里的一个分区（同一个 Modal，不新造一个）",
		pnOpened !== null && treeByType(pnReadyTree, "modal") !== null && treeByClass(pnReadyTree, "dshsl-pn") !== null);
	check("W1: 打开即拉一次 —— 一次渲染 = 一次路由调用（客户端只在打开/手动刷新时取数）",
		panelFetches.length === 1 && panelFetches[0] === "/team-link/panel?session=session-cur");
	check("W1: 客户端半边没有面板专用定时器（不轮询）—— 整个 bundle 里一次 setInterval 都没有",
		!SOURCE.includes("setInterval"));
	check("W1 降级: 入口缺席那一档是既有的 guardedSlot 守卫（面板不给它加第二个服务缺口）",
		JSON.stringify(pure("sessionToolsGaps")(undefined, primitivesStub)) === JSON.stringify(["sessions", "workspaces", "uiWorkspace"])
			&& JSON.stringify(pure("sessionToolsGaps")(scene(popularList, NO_WORKSPACES), primitivesStub)) === "[]");
	check("W1 降级: 取数整条路都坏掉时面板**不抛**，只降级成一句话（宿主 API / fetch 缺席 / 非 JSON 都不许把会话带下水)",
		(() => {
			try {
				windowStub.fetch = undefined;
				const deadEntry = mount(makeSessionToolsEntry(scene(popularList, NO_WORKSPACES), primitivesStub), { wide: true, t: tZh });
				openDialog(deadEntry);
				const deadTree = flatten(panelDialogOf9(deadEntry).tree);
				const text = treeText(treeByClass(deadTree, "dshsl-pn-fail"));
				return text.indexOf("面板数据不可用") !== -1 && treeByType(deadTree, "modal") !== null;
			} catch (error) {
				return false;
			} finally {
				windowStub.fetch = panelFetchStub(panelPayload);
			}
		})());

	// --- W2：落点行由宿主给整串，客户端只显示 ---------------------------------------
	const pnClasses = allClasses(pnReadyTree);
	const pnPanelAt = pnClasses.indexOf("dshsl-pn");
	check("W2: 落点行逐字显示宿主给的那一串（客户端不重算、不拼接），且它就是面板自己的**第一行**",
		treeText(treeByClass(pnReadyTree, "dshsl-pn-placement")) === panelPayload.placementLine && pnPanelAt !== -1 && pnClasses[pnPanelAt + 1] === "dshsl-pn-placement");
	check("W2: 客户端源码里没有第二个三态格式化逻辑（「存储：」与「仅进程内存」两个字面量在 bundle 里一次都不出现）",
		!SOURCE.includes("存储：") && !SOURCE.includes("仅进程内存"));

	// --- W3：六段 = 落点行 + 五段；缺段如实说缺什么 ----------------------------------
	check("W3: 五段的 key 只在 PANEL_SECTION_KEYS 一处声明，顺序 = 设计档 §3.2 的 2–6 段",
		pnTools9.PANEL_SECTION_KEYS.join(",") === "teams,pending,watchdogs,tasksTail,sessions");
	check("W3: 六段齐全（落点行 + 五段）—— 五段各自渲染出宿主给的行，段标题由本插件的字典给",
		["teams", "pending", "watchdogs", "tasksTail", "sessions"].every((key) => treeByClass(pnReadyTree, "dshsl-pn-sec") !== null && treeAllByClass(pnReadyTree, "dshsl-pn-sec").map((node) => node.props["data-section"]).join(",") === "teams,pending,watchdogs,tasksTail,sessions")
			&& treeAllByClass(pnReadyTree, "dshsl-pn-h").length === 5
			&& treeAllByClass(pnReadyTree, "dshsl-pn-h").every((node) => typeof treeText(node) === "string" && treeText(node) !== "" && treeText(node).indexOf("panel") !== 0));
	check("W3: 段里的每一行都是宿主给的字节（面板段的行在客户端一个字节都不重排）",
		panelLines(pnReadyTree).indexOf(panelPayload.pending.lines[0]) !== -1 && panelLines(pnReadyTree).indexOf(panelPayload.teams.lines[0]) !== -1 && panelUnavailableOf("x") === "⚠ 面板数据不可用：x");
	const gappedState = pnPure9("readPanelState") === undefined ? null : { phase: "ready", payload: panelPayloadGapped };
	const gappedDialog = mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: gappedState, onRefresh() {}, onPage() {} });
	const gappedTree = flatten(gappedDialog.tree);
	check("W3 正例（R4）: 某一段 present:false ⇒ **那一段**如实说缺什么（原因逐字来自宿主），其余四段照常渲染",
		treeText(treeByClass(gappedTree, "dshsl-pn-na")) === panelSectionUnavailableOf("看门狗段读取失败：宿主 policy.get() 抛错") && treeAllByClass(gappedTree, "dshsl-pn-sec").length === 5 && panelLines(gappedTree).indexOf(panelPayload.teams.lines[0]) !== -1);
	check("W3 反例（R4）: 整条路由返回不可用的响应（ok != true）⇒ 只显示「面板数据不可用：<原因>」，不假装零团队",
		(() => {
			const failed = pnPure9("readPanelState")('{"ok":false,"error":"宿主 API 不可用"}');
			const failedDialog = mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: failed, onRefresh() {}, onPage() {} });
			const failedTree = flatten(failedDialog.tree);
			return failed.phase === "error" && treeText(treeByClass(failedTree, "dshsl-pn-fail")) === panelUnavailableOf("宿主 API 不可用") && treeAllByClass(failedTree, "dshsl-pn-sec").length === 0;
		})());
	check("W3: 段标题与缺段句都由本插件自己的字典给（中英双份，绝不渲染出 key 名）",
		["panelTeams", "panelPending", "panelWatchdogs", "panelTasksTail", "panelSessions", "panelLoading", "panelRefresh", "panelMore", "panelUnavailable", "panelSectionUnavailable"].every((key) => typeof localeDicts.get("zh")[key] === "string" && typeof localeDicts.get("en")[key] === "string" && localeDicts.get("zh")[key] !== key));

	// --- W5/W9：取数只在打开与手动刷新时发生（无定时器、无轮询） --------------------
	const pnBeforeRefresh = panelFetches.length;
	treeByClass(pnReadyTree, "dshsl-pn-refresh").props.onClick();
	await settle();
	const pnAfterRefresh = panelDialogOf9(pnEntry);
	const pnRefreshCalls = panelFetches.length - pnBeforeRefresh;
	check("W5: 手动刷新是**第二次**取数（不在打开之后再自己拉：一次渲染 = 一次路由调用，无自动轮询）",
		pnRefreshCalls === 1 && panelFetches.length === 2 && pnAfterRefresh !== null && treeText(treeByClass(flatten(pnAfterRefresh.tree), "dshsl-pn-placement")) === panelPayload.placementLine);

	// --- W6：台账尾与派生读数**由宿主渲染**，客户端不自造措辞 ------------------------
	check("W6: 「最后主张 / 未消解存疑」这两个词在客户端半边一次都不出现 —— 面板显示的是宿主 renderTaskView 给的字节",
		!SOURCE.includes("最后主张") && !SOURCE.includes("未消解存疑") && panelPayload.tasksTail.derived.every((line) => panelLines(pnReadyTree).indexOf(line) !== -1));
	check("W6: ... 台账尾的原始行同样逐字来自宿主（客户端不做「末 N 行」这个决定）",
		panelPayload.tasksTail.lines.every((line) => panelLines(pnReadyTree).indexOf(line) !== -1));

	// --- W7：未读行显示为未读；翻页只读 --------------------------------------------
	const pnRowNodes = treeAllByClass(pnReadyTree, "dshsl-pn-row");
	check("W7: 会话区的行按宿主的行显示 —— 有 verdict 的行照给，未读的行**显示为未读**（客户端不给它补一个 verdict）",
		pnRowNodes.length === 2 && treeText(pnRowNodes[0]).indexOf(PN_VERDICT_LINE) !== -1 && treeText(pnRowNodes[1]).indexOf(PN_UNREAD_NOTE) !== -1 && treeText(pnRowNodes[1]).indexOf("verdict=") === -1);
	check("W7: 段尾的翻页提示逐字来自宿主（客户端不自己数未读行）",
		panelPayload.sessions.tail.every((line) => panelLines(pnReadyTree).indexOf(line) !== -1));
	const pnClipboardBefore = panelClipboardMark();
	const pnHrefBefore = windowStub.location.href;
	const pnBeforePage = panelFetches.length;
	treeByClass(pnReadyTree, "dshsl-pn-more").props.onClick();
	await settle();
	check("W7: 「读更多」是**只读**翻页 —— 它只再取一次同一个只读路由（带上 offset），不导航、不写剪贴板、不改任何宿主状态",
		panelFetches.length - pnBeforePage === 1 && panelFetches[panelFetches.length - 1] === "/team-link/panel?session=session-cur&offset=12"
			&& panelClipboardMark() === pnClipboardBefore && windowStub.location.href === pnHrefBefore);
	check("W7: 翻页 URL 由纯函数给（session 与 offset 都编码，offset=0 不出现在 URL 里）",
		panelUrlOf("session-cur", 0) === "/team-link/panel?session=session-cur" && panelUrlOf("session-cur", 12) === "/team-link/panel?session=session-cur&offset=12" && panelUrlOf(undefined, 12) === "/team-link/panel?offset=12");

	// --- W4（C2）：三态徽标 ＋ 段顶档位结论 ----------------------------------------
	const w4Rows = [
		{ id: "session-pn-00", badge: PN_BADGE_LEAD, lines: ["- session-pn-00 — ▶ 运行中 · 创建于 2026-09-27 09:00:00", "活性：" + PN_VERDICT_LINE] },
		{ id: "session-pn-01", badge: PN_BADGE_MEMBER, lines: ["- session-pn-01 — ○ 空闲 · 创建于 2026-09-27 09:00:01", "活性：" + PN_VERDICT_LINE] },
		{ id: "session-pn-02", badge: PN_BADGE_SESSIONS, lines: ["- session-pn-02 — ○ 空闲 · 创建于 2026-09-27 09:00:02", "活性：" + PN_VERDICT_LINE] },
		{ id: "session-pn-03", badge: { state: "unknown", label: "档位未判定（成员名册读不到：服务 agentTeams 当前不可见）" }, lines: ["- session-pn-03 — ○ 空闲 · 创建于 2026-09-27 09:00:03", "活性：" + PN_VERDICT_LINE] },
	];
	const w4Conclusion = "档位结论：团队 t-team 处于 agent-team 档。结论：agent-team 档应叫「单会话兜底档」，不是「另一种平等的形态」—— 多会话不可用时才切，切过去就等于放弃跨会话的全部能力。";
	const w4Payload = { ...panelPayload, form: { present: true, conclusion: w4Conclusion, lines: [w4Conclusion] }, sessions: { ...panelPayload.sessions, rows: w4Rows, tail: [], page: null } };
	const w4Dialog = mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "ready", payload: w4Payload }, onRefresh() {}, onPage() {} });
	const w4Tree = flatten(w4Dialog.tree);
	const w4Badges = treeAllByClass(w4Tree, "dshsl-pn-badge");
	check("W4: 三态徽标逐字由宿主给 —— agent-team·Lead / agent-team·成员 / 多会话，且每枚带自己的 state（可断言、可样式化）",
		w4Badges.map((node) => node.props["data-badge"]).join(",") === "agent-team-lead,agent-team-member,sessions,unknown" && w4Badges.map((node) => treeText(node)).join("|") === [PN_BADGE_LEAD.label, PN_BADGE_MEMBER.label, PN_BADGE_SESSIONS.label, "档位未判定（成员名册读不到：服务 agentTeams 当前不可见）"].join("|"));
	const w4TeamsSection = treeAllByClass(w4Tree, "dshsl-pn-sec").find((node) => node.props["data-section"] === "teams");
	// 段元素的孩子是一层数组（`createElement(section, …, childrenArray)`）：取 [0] 拿到行列表。
	const w4TeamsChildren = w4TeamsSection === undefined ? [] : w4TeamsSection.children[0];
	check("W4: 「当前档位结论」在「团队与角色」段的**顶部**（段标题之后的第一行），逐字来自宿主",
		w4TeamsChildren.length > 1 && w4TeamsChildren[1].props.className === "dshsl-pn-conclusion" && treeText(w4TeamsChildren[1]) === w4Conclusion);
	check("W4 反例（不冒充）: 宿主给的「档位未判定」徽标被**原样显示** —— 客户端自己一个档位词都没有（多会话 / Lead / 成员 只出现在宿主给的字节里）",
		treeText(w4Badges[3]) === "档位未判定（成员名册读不到：服务 agentTeams 当前不可见）" && !SOURCE.includes("agent-team") && !SOURCE.includes("多会话") && !SOURCE.includes("单会话兜底档"));

	// --- 面板与既有列表的面共存（回归锁） ------------------------------------------
	check("§4.3 零回归（面板同批）: 会话列表、搜索、范围切换与空态句一字未变",
		treeAllByClass(pnReadyTree, "dshsl-st-row").length === 2 && treeText(treeByClass(pnReadyTree, "dshsl-st-count")) === fill(tZh("sessionToolsCount"), "count", 2) && treeByClass(pnReadyTree, "dshsl-st-search") !== null && treeByClass(pnReadyTree, "dshsl-st-range") !== null);
	// --- 评审修复轮 🟡#1：面板类名 ↔ 样式规则（一条类名没有规则 = 靠运气长得对） --------
	const pnCssText = String(styleTags[0].textContent);
	const pnCodeClasses = new Set([...SOURCE.matchAll(/className:\s*"([^"]+)"/g)].flatMap((match) => match[1].split(/\s+/)).filter((name) => name.indexOf("dshsl-pn") === 0));
	const pnRuleClasses = new Set([...pnCssText.matchAll(/\.(dshsl-pn[a-z0-9-]*)/g)].map((match) => match[1]));
	const pnUnstyledClasses = [...pnCodeClasses].filter((name) => !pnRuleClasses.has(name)).sort();
	check("🟡#1 面板类名 ↔ 规则: 每一个 dshsl-pn 类都能在样式块里找到规则（此前 13 个类一条规则都没有 —— 正是本文件 :92-100 自己定性的「a class with no rule is appearance by luck, not by contract」的第二个实例），且两侧集合都非空（抽取器真的能区分，不是「两边都空所以相等」）",
		pnCodeClasses.size >= 13 && pnRuleClasses.size >= 13 && pnUnstyledClasses.length === 0);
	check("🟡#1 台账行/落点行保留缩进: .dshsl-pn-line 与 .dshsl-pn-placement 都给了 white-space:pre-wrap（宿主渲染好的四空格缩进不会被 <p> 折叠掉），徽标与段落间距照 .dshsl-relay* 的既有做法给",
		/\.dshsl-pn-line\{[^}]*white-space:pre-wrap/.test(pnCssText) && /\.dshsl-pn-placement\{[^}]*white-space:pre-wrap/.test(pnCssText) && /\.dshsl-pn-badge\{[^}]*border-radius/.test(pnCssText));

	// --- 可读性重设计（2026-09-29）：高度上限 ＋ 层级 ＋ 默认折叠 ------------------
	// 起因是**真机反馈**（owner 截图）：「超长文字弹窗超长，而且文字太密集太多根本不知道应该
	// 看哪里」。下面五条各钉住一条用户要求，且都不解析宿主字节（客户端只做呈现）。
	// ★ 批 2a（设计档 docs/2026-12-13-panel-activities-design.md §5.1 · 用户裁决 D1）：**这一条随单滚动区
	// 改准** —— 高度上限从面板自己（`.dshsl-pn` 的 46vh）挪到「会话列表 ＋ 团队面板」共用的那一个滚动
	// 容器（`.dshsl-st-scroll` 的 min(60vh,640px)）；原来的两个 46vh 上限分别计算、最坏叠成 92vh 正是
	// 用户报的「两根滚动条」，所以 `.dshsl-pn` 与 `.dshsl-st-list` 都不再有 max-height。用户要求
	// （「弹窗不再随内容无限长」）本身一字未变，变的是它由谁提供。
	check("可读性① 面板有高度上限（弹窗不再随内容无限长）: 上限由**唯一**的滚动容器 .dshsl-st-scroll 给（max-height:min(60vh,640px) ＋ overflow-y:auto），.dshsl-pn 与 .dshsl-st-list 都不再有 max-height（两个 46vh 叠成 92vh 的那两根滚动条已去掉）",
		/\.dshsl-st-scroll\{[^}]*max-height:min\(60vh,640px\)/.test(pnCssText) && /\.dshsl-st-scroll\{[^}]*overflow-y:auto/.test(pnCssText)
			&& !/\.dshsl-pn\{[^}]*max-height:/.test(pnCssText) && !/\.dshsl-st-list\{[^}]*max-height:/.test(pnCssText));
	const pnFontSizeOf = (cls) => {
		const match = pnCssText.match(new RegExp("\\." + cls + "\\{[^}]*font-size:(\\d+)px"));
		return match === null ? null : Number(match[1]);
	};
	check("可读性② 段标题比正文大一档、且是独立一行（「不知道应该看哪里」的对策）: .dshsl-pn-h 的字号严格大于 .dshsl-pn-line，且带 cursor:pointer 与 ::before 折叠标记",
		pnFontSizeOf("dshsl-pn-h") !== null && pnFontSizeOf("dshsl-pn-line") !== null
			&& pnFontSizeOf("dshsl-pn-h") > pnFontSizeOf("dshsl-pn-line")
			&& /\.dshsl-pn-h\{[^}]*cursor:pointer/.test(pnCssText)
			&& /\.dshsl-pn-h::before\{[^}]*content:/.test(pnCssText)
			&& /\.dshsl-pn-sec\[data-collapsed="true"\]>:not\(\.dshsl-pn-h\)\{display:none\}/.test(pnCssText));
	const pnSecNodes = treeAllByClass(pnReadyTree, "dshsl-pn-sec");
	const pnCollapsedKeys = pnSecNodes.filter((node) => node.props["data-collapsed"] === "true").map((node) => node.props["data-section"]);
	check("可读性③ 默认**全部折叠** ⇒ 这一屏先当索引（五段标题一屏看得全；夹具读数：五段标题全可见 · 面板 205px · 无需滚动）",
		pnSecNodes.length === 5
			&& pnCollapsedKeys.join(",") === "teams,pending,watchdogs,tasksTail,sessions"
			&& treeAllByClass(pnReadyTree, "dshsl-pn-h").every((node) => node.props["aria-expanded"] === "false"));
	check("可读性③ 点段标题即展开该段（state 驱动、重渲染后生效），**且折叠不改数据** —— 展开前后 panelLines 逐字相同（折叠是呈现，不是删除）",
		(() => {
			const dialog = mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "ready", payload: panelPayload }, onRefresh() {}, onPage() {} });
			const before = panelLines(flatten(dialog.tree));
			const header = treeAllByClass(flatten(dialog.tree), "dshsl-pn-h").find((node) => node.props["data-section"] === "teams");
			// ★ 判据自己兜住「修复前」的形态：旧实现里段标题没有 onClick，直接调用会把整个套件
			// 抛死在半路（红相读数会因此少报后面几条 —— 本文件 :32-42 那条 Y7 纪律说的就是这个）。
			if (header === undefined || typeof header.props.onClick !== "function") return false;
			header.props.onClick();
			dialog.render();
			const after = panelLines(flatten(dialog.tree));
			const opened = treeAllByClass(flatten(dialog.tree), "dshsl-pn-sec").find((node) => node.props["data-section"] === "teams");
			const others = treeAllByClass(flatten(dialog.tree), "dshsl-pn-sec").filter((node) => node.props["data-section"] !== "teams");
			return opened.props["data-collapsed"] === "false"
				&& others.every((node) => node.props["data-collapsed"] === "true")
				&& after.length === before.length
				&& after.join("\u0000") === before.join("\u0000");
		})());
	check("可读性③ 缺数段**不折叠**（它只有一句降级原因，藏起来等于把「这一段读不到」也一起藏了）",
		(() => {
			const gapped = JSON.parse(JSON.stringify(panelPayload));
			gapped.watchdogs = { present: false, unavailable: { reason: "看门狗段读取失败：宿主 policy.get() 抛错" } };
			const tree = flatten(mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "ready", payload: gapped }, onRefresh() {}, onPage() {} }).tree);
			const sec = treeAllByClass(tree, "dshsl-pn-sec").find((node) => node.props["data-section"] === "watchdogs");
			return sec !== undefined && sec.props["data-collapsed"] === "false" && treeByClass(tree, "dshsl-pn-na") !== null;
		})());

	// --- 评审修复轮 🔵#6：面板子树的数组子节点 key 完备 -----------------------------
	const panelElementNodes = (tree, out = []) => {
		if (tree === null || tree === undefined || typeof tree !== "object") return out;
		if (Array.isArray(tree)) { for (const child of tree) panelElementNodes(child, out); return out; }
		if (typeof tree.type === "string") out.push(tree);
		if (tree.children !== undefined) panelElementNodes(tree.children, out);
		return out;
	};
	const keylessPanelNodes = (tree) => panelElementNodes(tree).filter((node) => node.props === undefined || node.props.key === undefined);
	const pnLoadingDialogTree = flatten(mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "loading" }, onRefresh() {}, onPage() {} }).tree);
	const pnFailDialogTree = flatten(mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "error", reason: "宿主 API 不可用" }, onRefresh() {}, onPage() {} }).tree);
	check("🔵#6 React key: 面板子树里**每一个**元素都带 key（评审点名 5 处：placement / fail / loading / refresh / more；同一缺陷类在同一棵子树里实为 10 处 —— 段标题 h3、缺段句、档位结论、徽标 span 与面板根 div 同属数组子节点）",
		keylessPanelNodes(treeByClass(pnReadyTree, "dshsl-pn")).length === 0
			&& keylessPanelNodes(treeByClass(pnFailDialogTree, "dshsl-pn")).length === 0
			&& keylessPanelNodes(treeByClass(pnLoadingDialogTree, "dshsl-pn")).length === 0);
	check("🔵#6 ★ 负相（控制项：这个 walker 真的数得出缺 key 的节点）: 手工造一个无 key 的数组子节点 ⇒ 被数出来（不是「walker 什么都不数所以恒绿」）",
		keylessPanelNodes({ type: "p", props: { className: "dshsl-pn-line" }, children: [] }).length === 1
			&& keylessPanelNodes({ type: "p", props: { className: "dshsl-pn-line", key: "l0" }, children: [] }).length === 0);

	// --- 评审修复轮 🔵#5：面板行直入 DOM 也要过 wellFormed（§8 字符串安全） ----------
	const LONE_HIGH = "\uD800";
	const LONE_LOW = "\uDC00";
	const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
	const treeStrings = (tree) => {
		if (typeof tree === "string") return [tree];
		if (tree === null || tree === undefined || typeof tree !== "object") return [];
		if (Array.isArray(tree)) return tree.flatMap(treeStrings);
		return tree.children === undefined ? [] : treeStrings(tree.children);
	};
	/** 宿主给的每一段字节里都塞一个**半对代理**（孤立高代理 / 孤立低代理各一处）：落点行、段行、
	 * 档位结论、徽标标签、台账尾、派生行、会话行与段尾各一处 ⇒ 面板的每一个字符串出口都被验到。 */
	const pnLonePayload = {
		...panelPayload,
		placementLine: "存储：设置服务（team-link 命名空间）" + LONE_HIGH,
		form: { ...panelPayload.form, conclusion: "档位结论：" + LONE_LOW + "档" },
		teams: { present: true, lines: ["- 团队 " + LONE_HIGH + " 行"] },
		watchdogs: { present: false, lines: [], unavailable: { reason: "看门狗段读取失败：" + LONE_HIGH } },
		tasksTail: { present: true, lines: ["台账 " + LONE_HIGH + " 行"], derived: ["派生 " + LONE_LOW + " 行"] },
		sessions: {
			...panelPayload.sessions,
			rows: [{ id: "session-pn-00", badge: { state: "sessions", label: "多会话" + LONE_HIGH }, lines: ["- session-pn-00 " + LONE_LOW, "活性：verdict=ok"] }],
			tail: ["读窗 " + LONE_HIGH],
		},
	};
	const pnLoneTree = flatten(mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "ready", payload: pnLonePayload }, onRefresh() {}, onPage() {} }).tree);
	const pnLoneText = treeStrings(pnLoneTree).join("|");
	check("🔵#5 wellFormed: 面板渲染出的**每一段**文本都不含孤立代理项（宿主在落点行 / 段行 / 档位结论 / 徽标标签 / 台账尾 / 派生行 / 会话行 / 段尾八处各给了一个半对代理；缺段句那条降级路径的 reason 里也塞了一个）",
		LONE_SURROGATE_RE.test(LONE_HIGH) && !LONE_SURROGATE_RE.test(pnLoneText) && pnLoneText.includes("\uFFFD")
			&& treeText(treeByClass(pnLoneTree, "dshsl-pn-placement")) === "存储：设置服务（team-link 命名空间）\uFFFD");
	check("🔵#5 对照（不冒充）: 没有孤立代理项的响应逐字原样渲染 —— 上面的修复没有把正常字节也改掉",
		treeText(treeByClass(pnReadyTree, "dshsl-pn-placement")) === panelPayload.placementLine && !pnLoneText.includes("\uD800") && !pnLoneText.includes("\uDC00"));

	windowStub.fetch = undefined;
}

windowStub.location.pathname = pathnameBefore;

// ===========================================================================
// 批 2a · Stage 2（设计档 docs/2026-12-13-panel-activities-design.md §5.1 · 用户裁决 D1）：
// **单滚动区** —— 会话列表与团队面板共用**一个** `[data-scroll-owner="session-tools"]` 容器；
// `.dshsl-pn` 与 `.dshsl-st-list` 两个选择器都**不再**有 max-height（设计档 §八 第 6 条逐条对应）。
// 判据钉的是「DOM 里恰一个 ＋ 两个旧滚动容器都不是滚动容器 ＋ 列表与面板真的在同一个容器里」，
// 不是「某个 class 出现过」—— 后者在修复前也能假绿。
// ===========================================================================
const stage2Css = String(styleTags[0].textContent);
const stage2Dialog = mount(pnTools9.makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), { t: tZh, onClose() {}, panel: { phase: "ready", payload: panelPayload }, onRefresh() {}, onPage() {} });
const stage2Tree = flatten(stage2Dialog.tree);
/** 收集一棵 flatten 后的树里所有带该 `data-scroll-owner` 的元素（滚动容器计数用）。 */
const nodesOwnedBy = (tree, owner) => {
	const out = [];
	const walk = (node) => {
		if (node === null || node === undefined || typeof node !== "object") return;
		if (Array.isArray(node)) { for (const child of node) walk(child); return; }
		if (node.props !== undefined && node.props["data-scroll-owner"] === owner) out.push(node);
		walk(node.children);
	};
	walk(tree);
	return out;
};
/** 该子树里有没有 className 命中这一个类的元素。 */
const subtreeHasClass = (node, className) => {
	if (node === null || node === undefined || typeof node !== "object") return false;
	if (Array.isArray(node)) return node.some((child) => subtreeHasClass(child, className));
	const names = node.props === undefined || node.props.className === undefined ? "" : String(node.props.className).split(/\s+/);
	if (names.indexOf(className) !== -1) return true;
	return subtreeHasClass(node.children, className);
};
const stage2Owners = nodesOwnedBy(stage2Tree, "session-tools");
check("§5.1 单滚动区: DOM 里带 data-scroll-owner=\"session-tools\" 的滚动容器**恰一个**，它就是 .dshsl-st-scroll（设计档 §八 第 6 条；修复前：零个 —— 两个 46vh 各自滚动）",
	stage2Owners.length === 1 && stage2Owners[0].props.className === "dshsl-st-scroll");
check("§5.1 单滚动区: 会话列表（.dshsl-st-list）与团队面板（.dshsl-pn）都在**这同一个**容器里 —— 两者不再各自滚动（修复前两条都是 max-height 滚动容器，最坏叠成 92vh）",
	stage2Owners.length === 1 && subtreeHasClass(stage2Owners[0].children, "dshsl-st-list") && subtreeHasClass(stage2Owners[0].children, "dshsl-pn"));
check("§5.1 单滚动区: 搜索框、计数行与页脚留在滚动区**外**（设计档 §5.1 第 4 条：现状不变）",
	stage2Owners.length === 1 && !subtreeHasClass(stage2Owners[0].children, "dshsl-st-search") && !subtreeHasClass(stage2Owners[0].children, "dshsl-st-count") && !subtreeHasClass(stage2Owners[0].children, "dshsl-st-foot"));
check("§5.1 单滚动区 CSS: .dshsl-st-scroll 是唯一的滚动容器（max-height:min(60vh,640px) ＋ overflow-y:auto ＋ overscroll-behavior:contain），且 .dshsl-pn 与 .dshsl-st-list 两条规则都**没有** max-height、也不再把 overflow 设成自动（两个 46vh 上限就是这么去掉的）",
	/\.dshsl-st-scroll\{[^}]*max-height:min\(60vh,640px\)[^}]*overflow-y:auto[^}]*overscroll-behavior:contain/.test(stage2Css)
		&& !/\.dshsl-pn\{[^}]*max-height:/.test(stage2Css) && !/\.dshsl-pn\{[^}]*overflow-y:auto/.test(stage2Css)
		&& !/\.dshsl-st-list\{[^}]*max-height:/.test(stage2Css) && !/\.dshsl-st-list\{[^}]*overflow:auto/.test(stage2Css));

// ===========================================================================
// 批 2a · Stage 3（设计档 docs/2026-12-13-panel-activities-design.md §6.1–§6.6）：
// 会话面板的两个原生活动段（团队待办 240 / 团队名册 241）—— 注册形状、映射表（含边界用例）、
// fail-open、轮询生命周期。判据逐条对 §八 第 1–5 条；映射读的是 __testing 暴露的**真**纯函数，
// 不把期望规则再抄一份进测试。
// ===========================================================================
const actT = moduleExports.__testing;
const actNow = 1800000000000;
const ACT_STATUSES = ["running", "attention", "waiting", "done", "failed", "canceled", "inactive"];
const actIso = (n) => new Date(Date.UTC(2026, 11, 13, 9, 0, n)).toISOString();

/** 再 apply 一次 bundle，并把 `sessionPanelActivities` 换成一个记录桩。
 *  `absent` 模拟老宿主（服务不在）；`injectNeverFires` 是 cordis「依赖不满足 ⇒ 回调不跑」的真形状；
 *  `noInject` 是连 `ctx.inject` 都没有的壳。 */
function activitiesEnv(options = {}) {
	const registered = [];
	const released = [];
	const warnings = [];
	const service = {
		register(activity) {
			if (options.registerThrows === true) throw new Error("duplicate activity id");
			registered.push(activity);
			return () => { released.push(activity.id); };
		}
	};
	const scope = { uiConversation: uiConversationStub, sessions: sessionsServiceStub, workspaces: workspacesServiceStub, uiWorkspace: uiWorkspaceServiceStub };
	if (options.absent !== true) scope.sessionPanelActivities = service;
	scope.get = (name) => scope[name];
	const context = {
		effect(fn) { const disposer = fn(); return typeof disposer === "function" ? disposer : () => {}; },
		locale: {
			register(_namespace, lang, dict) { localeDicts.set(lang, dict); return () => {}; },
			bind() {
				const dict = localeDicts.get(options.lang ?? "zh") ?? {};
				return (key) => (Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key);
			}
		},
		slots: { inject(_name, register) { return register(); }, register() { return () => {}; }, entries() { return []; } },
		sessions: sessionsServiceStub,
		get(name) { return scope[name]; },
		inject(_specs, callback) {
			if (options.injectNeverFires === true) return undefined;
			return callback(scope);
		}
	};
	if (options.noInject === true) delete context.inject;
	const realWarn = console.warn;
	console.warn = (...args) => warnings.push(args.map((value) => String(value)).join(" "));
	const realQuery = documentStub.querySelector;
	documentStub.querySelector = () => ({});
	let thrown = null;
	try { moduleExports.apply(context); } catch (error) { thrown = error; }
	finally { documentStub.querySelector = realQuery; console.warn = realWarn; }
	return { registered, released, warnings, thrown };
}

// --- §八 1–2：注册形状（NF-1 / NF-2 的「服务缺席 ⇒ 零注册零告警」那一半） -----
const actAbsent = activitiesEnv({ absent: true });
const actWaiting = activitiesEnv({ injectNeverFires: true });
const actInjectless = activitiesEnv({ noInject: true });
check("§八 1 服务缺席（0.2.2-rc.5 那种壳）⇒ sessionPanelActivities.register **零调用**、console.warn **零调用**、apply 不抛 —— 静默不注册（NF-1 / US-3）",
	actAbsent.registered.length === 0 && actAbsent.warnings.length === 0 && actAbsent.thrown === null);
check("§八 1 服务缺席的另一种形态（cordis 的真实形状：注入回调永不触发）⇒ 同样零注册零告警、apply 照常跑完",
	actWaiting.registered.length === 0 && actWaiting.warnings.length === 0 && actWaiting.thrown === null);
check("§八 1 连 ctx.inject 都没有的壳 ⇒ 不抛、零注册、零告警（活动段缺席不牵连任何其它面）",
	actInjectless.registered.length === 0 && actInjectless.warnings.length === 0 && actInjectless.thrown === null);
const actEnv = activitiesEnv();
const actTodos = actEnv.registered[0];
const actRoster = actEnv.registered[1];
check("§八 2 服务在场 ⇒ **恰两次** register、零告警",
	actEnv.registered.length === 2 && actEnv.warnings.length === 0 && actEnv.thrown === null);
check("§八 2 两段的 id / order / showOnIsland 与 §6.1 表逐字一致（team-link-todos=240、team-link-roster=241，两段都 showOnIsland:false）—— 顺序即「先看要我做啥，再看名册」",
	actTodos !== undefined && actTodos.id === "team-link-todos" && actTodos.order === 240 && actTodos.showOnIsland === false
		&& actRoster !== undefined && actRoster.id === "team-link-roster" && actRoster.order === 241 && actRoster.showOnIsland === false
		&& typeof actTodos.observe === "function" && typeof actRoster.observe === "function");
check("§6.1/§6.4 段标题是**静态**的（宿主契约 `title: () => string` 不带 sessionId，数据到达不会刷新标题）: title() 给出本插件字典里的段名、两次调用同值，且确实是文案不是 key 名",
	typeof actTodos.title === "function" && actTodos.title() === tZh("activitiesTodos") && actTodos.title() === actTodos.title()
		&& typeof actRoster.title === "function" && actRoster.title() === tZh("activitiesRoster")
		&& tZh("activitiesTodos") !== "activitiesTodos" && tZh("activitiesRoster") !== "activitiesRoster");

// --- §八 3：把一份宿主载荷喂给两段，逐条对 §6.3 / §6.4 的表 -------------------
/** 一份**照 §6.2 结构化行契约**的载荷：团队三轮（现任/同伴/空缺）、一条指向我的换届、
 *  一条指向别人的换届、三个看门狗（到期 / 未到期 / 别人的）、七类台账行（覆盖「分配给我」的每条判据）。
 *  ★ `ok: true` 是载荷的**判别字段**：读面 `readPanelState` 只把 `data.ok === true` 认成 `ready`，
 *  宿主 `buildPanelPayload` 的返回里它恒为 true。缺了它，假 fetch 的「HTTP 200 成功」会被如实读成
 *  「不可用的响应」—— 退避用例的「成功那一拍」就不再是成功（Stage 2 的归因即此，见交付报告）。 */
const actPayload = {
	ok: true,
	teams: {
		present: true,
		lines: ["- alpha — 段行"],
		roles: [
			{ team: "alpha", role: "coordinator", current: "session-me" },
			{ team: "alpha", role: "worker", current: "session-peer-1" },
			{ team: "alpha", role: "reviewer", current: null },
			{ team: "beta", role: "coordinator", current: "session-peer-2" }
		]
	},
	pending: {
		present: true,
		lines: ["- 换届段行"],
		rows: [
			{ team: "alpha", role: "coordinator", current: "session-me", successor: "session-next-abcdef12", expiresAt: actNow + 600000 },
			{ team: "beta", role: "coordinator", current: "session-peer-2", successor: "session-other-successor", expiresAt: actNow + 600000 }
		]
	},
	watchdogs: {
		present: true,
		lines: ["- 看门狗段行"],
		rows: [
			{ id: "wd-expired", team: "alpha", watcher: "session-me", targets: ["session-peer-1234abcd"], silentMinutes: 10, expiresAt: actNow - 1000 },
			{ id: "wd-live", team: "alpha", watcher: "session-me", targets: ["session-peer-1"], silentMinutes: 10, expiresAt: actNow + 3600000 },
			{ id: "wd-theirs", team: "beta", watcher: "session-peer-2", targets: ["session-peer-1"], silentMinutes: 10, expiresAt: actNow - 1000 }
		]
	},
	tasksTail: {
		present: true,
		lines: [],
		derived: [],
		rows: [
			{ team: "alpha", task: "t-1", author: "session-me", kind: "plan", seq: 1, time: actIso(1) },
			{ team: "alpha", task: "t-1", author: "session-me", kind: "claim", seq: 2, time: actIso(2) },
			{ team: "alpha", task: "t-2", author: "session-me", kind: "block", seq: 3, time: actIso(3) },
			{ team: "alpha", task: "t-3", author: "session-me", kind: "plan", seq: 4, time: actIso(4) },
			{ team: "alpha", task: "t-4", author: "session-me", kind: "claim", seq: 5, time: actIso(5) },
			{ team: "alpha", task: "t-4", author: "session-peer-1", kind: "done", seq: 6, time: actIso(6) },
			{ team: "alpha", task: "t-5", author: "session-peer-1", kind: "claim", seq: 7, time: actIso(7) },
			{ team: "alpha", task: "t-6", author: "session-me", kind: "claim", seq: 8, time: actIso(8) },
			{ team: "alpha", task: "t-6", author: "session-peer-1", kind: "retract", seq: 9, time: actIso(9) },
			{ team: "alpha", task: "t-7", author: "session-me", kind: "claim", seq: 10, time: actIso(10) },
			{ team: "alpha", task: "t-7", author: "session-peer-1", kind: "dispute", seq: 11, time: actIso(11) }
		]
	},
	sessions: { present: true, lines: [], rows: [], tail: [], page: null },
	inbox: {
		present: true,
		lines: [],
		rows: [{ task: "t-9", team: "alpha", sender: "session-peer-1", time: actNow - 5 * 60000, text: "请复核 §3 的行号" }]
	}
};
const actReady = (payload) => ({ phase: "ready", payload: payload, reason: "" });
const actItemsOf = (kind, payload, sessionId = "session-me", now = actNow) => actT.panelFeedItems(kind, actReady(payload), sessionId, tZh, now);
const actTexts = (items) => items.map((item) => item.text);
const actTodosItems = actItemsOf("todos", actPayload);
check("§八 3 / §6.3 四类来源逐条对号: 待办段 = 换届(等我确认)=attention ＋ 收件(定向给我且尚无反应)=attention ＋ 看门狗(已到期)=waiting ＋ 台账(分配给我) —— 共 7 条，别人的换届/未到期看门狗/别人的任务都不进来",
	actTodosItems.length === 7
		&& actTodosItems.filter((item) => item.status === "attention").length === 2
		&& actTodosItems.filter((item) => item.status === "waiting").length === 3
		&& actTodosItems.filter((item) => item.status === "running").length === 2
		&& actTodosItems.every((item) => item.id.indexOf("alpha") !== -1 || item.id.indexOf("wd-expired") !== -1 || item.id.indexOf(":inbox:") !== -1));
check("§6.3 文案逐字: 「等你确认的换届：<team>/<role>（继任者 <id 后 8 位>）」—— 继任者只留**后 8 位**（session-next-abcdef12 ⇒ abcdef12），完整 id 留在悬停卡里",
	actTexts(actTodosItems).indexOf("等你确认的换届：alpha/coordinator（继任者 abcdef12）") !== -1
		&& JSON.stringify(actTodosItems[0].details?.description ?? []).indexOf("session-next-abcdef12") !== -1);
check("§6.3 文案逐字: 「<team>：<摘要>（<相对时间>）」—— 收件那一类带团队与相对时间；摘要**不由客户端二次截断**（§九「已接受偏离 #4」：服务端已截到 80 码点并标注省略数，客户端原样显示）",
	actTexts(actTodosItems).indexOf("alpha：请复核 §3 的行号（5分钟）") !== -1
		&& (() => {
			const serverShaped = JSON.parse(JSON.stringify(actPayload));
			serverShaped.inbox.rows[0].text = "长".repeat(80) + "…（已省略 20 字符）";
			const item = actItemsOf("todos", serverShaped).find((entry) => entry.id.indexOf(":inbox:") !== -1);
			return item !== undefined && item.text.indexOf("长".repeat(80) + "…（已省略 20 字符）") !== -1;
		})());
check("§6.3 文案逐字: 「<team> 看门狗 → <target 后 8 位>：已到期」—— 未到期的注册**不**打扰（§6.3 只收「已过 expiresAt」那一条），别人的看门狗也不进我的待办",
	actTexts(actTodosItems).indexOf("alpha 看门狗 → 1234abcd：已到期") !== -1
		&& !actTodosItems.some((item) => item.id.indexOf("wd-live") !== -1 || item.id.indexOf("wd-theirs") !== -1));
check("§6.2 / §6.3 「分配给我」口径逐条: claim(我) ⇒ running；block(我) ⇒ waiting；只有 plan(我) ⇒ waiting；**done / retract 收尾**的不进（属已结束）；别人主张的不进；dispute 不结束任务（我的 claim 仍在 running）",
	actTodosItems.filter((item) => item.status === "running").map((item) => item.id).sort().join(",") === "team-link-todos:task:alpha/t-1,team-link-todos:task:alpha/t-7"
		&& actTodosItems.filter((item) => item.status === "waiting" && item.id.indexOf(":task:") !== -1).map((item) => item.id).sort().join(",") === "team-link-todos:task:alpha/t-2,team-link-todos:task:alpha/t-3"
		&& !actTodosItems.some((item) => item.id.indexOf("t-4") !== -1 || item.id.indexOf("t-5") !== -1 || item.id.indexOf("t-6") !== -1));
check("§6.3 台账项文案形状「<team> t-<n> <一句话>」: 一行给出团队、任务号与**最后一条主张**的 kind（★ 如实：D6-A 的契约没有台账正文列，所以「一句话」只能由 kind/时间/作者组成，不从别处抠正文）",
	(() => {
		const item = actTodosItems.find((entry) => entry.id === "team-link-todos:task:alpha/t-1");
		return item !== undefined && item.text.indexOf("alpha t-1") === 0 && item.text.indexOf("claim") !== -1 && item.text.indexOf("（") !== -1;
	})());
check("§八 3 边界①：超过 20 条 ⇒ 只留 20 条 ＋ **末尾一条汇总项**「另有 N 条待办」（不静默丢行）",
	(() => {
		const many = JSON.parse(JSON.stringify(actPayload));
		many.pending.rows = [];
		many.inbox.rows = [];
		many.watchdogs.rows = [];
		many.tasksTail.rows = [];
		for (let index = 1; index <= 25; index += 1) many.pending.rows.push({ team: "alpha", role: "role-" + index, current: "session-me", successor: "s-" + index, expiresAt: actNow + 600000 });
		const items = actItemsOf("todos", many);
		return items.length === 21 && items[20].text === "另有 5 条待办" && items[20].status === "inactive" && items[20].id === "team-link-todos:more" && items.filter((item) => item.id === "team-link-todos:more").length === 1;
	})());
check("§八 3 边界②（2026-12-13 用户裁决：稳定显示）：名册 n=0 且 m>0 ⇒ **1 条汇总占位**「全员正常（<m> 人）」—— 段不再整段消失（原口径「0 项消失」已被用户裁决推翻）",
	(() => {
		const quiet = JSON.parse(JSON.stringify(actPayload));
		quiet.pending.rows = quiet.pending.rows.filter((row) => row.current !== "session-me");
		const members = new Set(quiet.teams.roles.filter((row) => typeof row.current === "string" && row.current !== "").map((row) => row.current));
		const items = actItemsOf("roster", quiet);
		return items.length === 1 && items[0].id === "team-link-roster:summary" && items[0].status === "inactive"
			&& items[0].text === "全员正常（" + members.size + " 人）" && members.size > 0;
	})());
const actRosterItems = actItemsOf("roster", actPayload);
check("§八 3 / §6.4 名册: 汇总作为该段的一项（「<n> 人需关注（另 <m> 人在跑/空闲）」；位置由宿主 status 分组决定，见 §6.4 的位置登记 ⇒ 排异常项之后）、只列有问题的（等你确认 ⇒ attention），n/m 与载荷对得上（1 条待确认、3 位在位成员 ⇒ 另 2 人）",
	actRosterItems.length === 2 && actRosterItems[0].id === "team-link-roster:summary"
		&& actRosterItems[0].text === "1 人需关注（另 2 人在跑/空闲）"
		&& actRosterItems[1].status === "attention" && actRosterItems[1].text === "alpha/coordinator：等你确认换届（现任 " + "session-me".slice(-8) + "，继任者 abcdef12）"
		&& JSON.stringify(actRosterItems[1].details?.description ?? []).indexOf("session-me") !== -1);
check("§6.4 名册项把**完整会话 id** 放进悬停卡（行内只有 8 位）：details 里同时有现任与继任者的完整 id",
	(() => {
		const text = JSON.stringify(actRosterItems[1]?.details ?? {});
		return text.indexOf("session-me") !== -1 && text.indexOf("session-next-abcdef12") !== -1;
	})());
const actStranger = {
	teams: actPayload.teams,
	pending: { present: true, lines: [], rows: actPayload.pending.rows.filter((row) => row.current !== "session-me") },
	watchdogs: { present: true, lines: [], rows: actPayload.watchdogs.rows.filter((row) => row.watcher !== "session-me") },
	tasksTail: { present: true, lines: [], derived: [], rows: actPayload.tasksTail.rows.filter((row) => row.author !== "session-me") },
	sessions: actPayload.sessions,
	inbox: { present: true, lines: [], rows: [] }
};
check("§八 3 边界③（2026-12-13 用户裁决②「我都不在团队里，为什么也显示」）：**非成员 ⇒ 两段都不出现** —— 工作区里别人的团队不该出现在你的面板上",
	actItemsOf("todos", actStranger, "session-outsider").length === 0 && actItemsOf("roster", actStranger, "session-outsider").length === 0);
check("§八 3 边界③b（2026-12-13 用户裁决①「两段时有时无、切会话就不见了」）：**是本队成员、但没有属于它的事** ⇒ 两段各给一条占位（待办「没有需要你动手的事」＋名册「全员正常（<m> 人）」），不整段消失",
	(() => {
		const quietMember = JSON.parse(JSON.stringify(actPayload));
		quietMember.inbox.rows = [];
		quietMember.pending.rows = [];
		quietMember.watchdogs.rows = [];
		quietMember.tasksTail.rows = [];
		const todos = actItemsOf("todos", quietMember, "session-peer-1");
		const roster = actItemsOf("roster", quietMember, "session-peer-1");
		return todos.length === 1 && todos[0].id === "team-link-todos:idle" && todos[0].status === "inactive"
			&& todos[0].text === "没有需要你动手的事"
			&& roster.length === 1 && roster[0].id === "team-link-roster:summary" && roster[0].text === "全员正常（3 人）";
	})());
const actEmptyPayload = {
	teams: { present: true, lines: ["（无团队）"], roles: [] },
	pending: { present: true, lines: ["（无在飞换届令牌）"], rows: [] },
	watchdogs: { present: true, lines: ["（无注册）"], rows: [] },
	tasksTail: { present: true, lines: ["（无团队：台账不可读）"], derived: [], rows: [] },
	sessions: { present: true, lines: [], rows: [], tail: [], page: null },
	inbox: { present: true, lines: [], rows: [] }
};
check("§八 3 边界④：两段都空（无团队 / 无换届 / 无看门狗 / 无台账行 / 无收件）⇒ 两段各 0 项，且**不抛**",
	actItemsOf("todos", actEmptyPayload).length === 0 && actItemsOf("roster", actEmptyPayload).length === 0);
check("§八 3 边界⑤：pending 是**空数组**（不是缺席）⇒ 照常 0 项，不把「空」当成「缺字段」",
	(() => {
		const onlyTasks = Object.assign({}, actEmptyPayload, { tasksTail: { present: true, lines: [], derived: [], rows: actPayload.tasksTail.rows } });
		const items = actItemsOf("todos", onlyTasks);
		return items.length === 4 && items.every((item) => item.id.indexOf(":task:") !== -1);
	})());
check("§6.1 项字段白名单（红线）: 两段产出的每一项只有 id / status / text / time / details 五个字段 —— 不接 onStop（停止按钮）、不接 action（跳转）、不接 contextMenu；status 落在宿主那七个值里，id 与 text 都是非空字符串",
	[...actTodosItems, ...actRosterItems].every((item) => {
		const keys = Object.keys(item).sort();
		return keys.every((key) => ["details", "id", "status", "text", "time"].indexOf(key) !== -1)
			&& ACT_STATUSES.indexOf(item.status) !== -1
			&& typeof item.id === "string" && item.id !== "" && typeof item.text === "string" && item.text !== ""
			&& item.onStop === undefined && item.action === undefined && item.contextMenu === undefined;
	}));

// --- §八 4：fail-open（NF-2）------------------------------------------------
check("§八 4 取数失败（fetch 抛 / 非 2xx / JSON 畸形 ⇒ 取数层已收敛成一条 reason）: 两段各落成**一条** failed 项，文案「团队数据不可用：<原因>」（NF-2 / US-4）",
	(() => {
		const state = { phase: "error", payload: null, reason: "面板路由返回 HTTP 503" };
		const todos = actT.panelFeedItems("todos", state, "session-me", tZh, actNow);
		const roster = actT.panelFeedItems("roster", state, "session-me", tZh, actNow);
		return todos.length === 1 && todos[0].status === "failed" && todos[0].text === "团队数据不可用：面板路由返回 HTTP 503"
			&& roster.length === 1 && roster[0].status === "failed" && roster[0].text === todos[0].text;
	})());
check("§八 4 / §6.6 载荷畸形（字段缺失 / rows 不是数组）⇒ 也是那一条 failed 项、带可读原因，**绝不抛进宿主面板**",
	(() => {
		const missing = { teams: actPayload.teams };
		const wrongShape = Object.assign({}, actPayload, { pending: { present: true, lines: [], rows: "nope" } });
		const first = actItemsOf("todos", missing);
		const second = actItemsOf("roster", wrongShape);
		return first.length === 1 && first[0].status === "failed" && first[0].text.indexOf("团队数据不可用：") === 0 && first[0].text.indexOf("pending") !== -1
			&& second.length === 1 && second[0].status === "failed" && second[0].text.indexOf("rows") !== -1;
	})());
check("§八 4 映射异常也不外抛: 一个会抛的载荷（getter 抛）⇒ 仍是一条 failed 项，panelFeedItems 本身不抛",
	(() => {
		const hostile = {};
		Object.defineProperty(hostile, "pending", { get() { throw new Error("boom"); }, enumerable: true });
		const items = actT.panelFeedItems("todos", { phase: "ready", payload: hostile, reason: "" }, "session-me", tZh, actNow);
		return items.length === 1 && items[0].status === "failed" && items[0].text.indexOf("boom") !== -1;
	})());
check("§八 3 客户端**不重算**（W2/W6 红线的客户端一半）: 待办/名册的映射只读载荷里的结构化行 —— bundle 里一个 verdict、一行活性文本都不解析（源码里没有 readSurface / 活性 / verdict 的读法），也不新增一次面读",
	!SOURCE.includes("readSurface") && !SOURCE.includes("livenessLine") && !SOURCE.includes("verdict="));

// --- §八 5：轮询生命周期（假定时器）------------------------------------------
/** 假定时器：把 window.setTimeout / clearTimeout 换成可驱动的表。 */
function actFakeTimers() {
	const scheduled = [];
	const original = { setTimeout: windowStub.setTimeout, clearTimeout: windowStub.clearTimeout };
	windowStub.setTimeout = (fn, ms) => { const entry = { id: scheduled.length + 1, fn, ms, cancelled: false, ran: false }; scheduled.push(entry); return entry.id; };
	windowStub.clearTimeout = (id) => { const entry = scheduled.filter((item) => item.id === id)[0]; if (entry !== undefined) entry.cancelled = true; };
	return {
		scheduled,
		pending: () => scheduled.filter((entry) => !entry.cancelled && !entry.ran),
		runNext() { const next = scheduled.filter((entry) => !entry.cancelled && !entry.ran)[0]; if (next === undefined) return false; next.ran = true; next.fn(); return true; },
		stop() {
			windowStub.setTimeout = original.setTimeout;
			if (original.clearTimeout === undefined) delete windowStub.clearTimeout;
			else windowStub.clearTimeout = original.clearTimeout;
		}
	};
}
/** 可见性通道的桩：documentStub 上装一对监听器（真浏览器同名同语义）。 */
const actVisibilityListeners = new Set();
documentStub.addEventListener = (name, fn) => { if (name === "visibilitychange") actVisibilityListeners.add(fn); };
documentStub.removeEventListener = (name, fn) => { if (name === "visibilitychange") actVisibilityListeners.delete(fn); };
documentStub.visibilityState = "visible";
const actFireVisibility = () => { for (const fn of [...actVisibilityListeners]) fn(); };
const actFetchLog = [];
function actFetchStub(mode) {
	return (url) => {
		actFetchLog.push(String(url));
		const state = typeof mode === "function" ? mode(actFetchLog.length) : mode;
		if (state === "reject") return Promise.reject(new Error("network down"));
		const status = typeof state === "number" ? state : 200;
		return Promise.resolve({ status, ok: status === 200, text: () => Promise.resolve(status === 200 ? JSON.stringify(actPayload) : "boom") });
	};
}
const actTimers = actFakeTimers();
windowStub.fetch = actFetchStub();
actFetchLog.length = 0;
const actFeed1 = actT.makePanelFeed("session-me");
const actRelease1 = actFeed1.subscribe(() => {});
check("§八 5 / §6.5 订阅即**立刻补拉一次**（面板打开 / 切会话都落在这一个入口上），且只发一次请求",
	actFetchLog.length === 1 && actFetchLog[0] === "/team-link/panel?session=session-me");
await settle();
check("§八 5 / §6.5 周期 15 秒: 一拍落定后挂的是 15000ms 的定时器（不是 setInterval —— 本 bundle 里一个 setInterval 都没有）",
	actTimers.pending().length === 1 && actTimers.pending()[0].ms === actT.PANEL_FEED_INTERVAL_MS && actT.PANEL_FEED_INTERVAL_MS === 15000 && !SOURCE.includes("setInterval"));
actTimers.runNext();
await settle();
check("§八 5 第二拍: 定时器到点 ⇒ 再发一次（仍是一次渲染一次路由调用），下一拍仍是 15 秒",
	actFetchLog.length === 2 && actTimers.pending()[0].ms === 15000);
actRelease1();
check("§八 5 / §6.5 订阅释放即停表: 最后一个订阅者走了 ⇒ 待跑定时器归零、也不再取数 —— 「释放后 30 秒内零新请求」不是靠运气，而是表本身已经不在",
	actTimers.pending().length === 0 && actFetchLog.length === 2);
// 释放还要**丢弃在飞结果**：一个还没落定的响应不许在释放之后通知订阅者
const actTimersR = actFakeTimers();
let actResolveInFlight = null;
windowStub.fetch = (url) => { actFetchLog.push(String(url)); return new Promise((resolve) => { actResolveInFlight = resolve; }); };
const actFeed5 = actT.makePanelFeed("session-released");
let actNotified = 0;
const actRelease5 = actFeed5.subscribe(() => { actNotified += 1; });
const actMark5 = actFetchLog.length;
actRelease5();
const actPendingAfterRelease = actTimersR.pending().length;
actResolveInFlight({ status: 200, ok: true, text: () => Promise.resolve(JSON.stringify(actPayload)) });
await settle();
check("§八 5 / §6.5 释放后**在飞的响应被丢弃**: 订阅者不再被通知、状态回到 loading、请求数不再增加（泄漏的定时器 / 泄漏的订阅在这里必红）",
	actPendingAfterRelease === 0 && actNotified === 0 && actFeed5.getState().phase === "loading" && actFetchLog.length === actMark5);
// 退避：连续失败 3 次 ⇒ 60 秒；任一次成功 ⇒ 回到 15 秒
const actTimers2 = actFakeTimers();
let actMode = "reject";
windowStub.fetch = (url) => {
	actFetchLog.push(String(url));
	if (actMode === "reject") return Promise.reject(new Error("boom"));
	return Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve(JSON.stringify(actPayload)) });
};
const actFeed2 = actT.makePanelFeed("session-backoff");
const actRelease2 = actFeed2.subscribe(() => {});
await settle();
const actDelay1 = actTimers2.pending()[0]?.ms;
actTimers2.runNext();
await settle();
const actDelay2 = actTimers2.pending()[0]?.ms;
actTimers2.runNext();
await settle();
const actDelay3 = actTimers2.pending()[0]?.ms;
actMode = "ok";
actTimers2.runNext();
await settle();
const actDelay4 = actTimers2.pending()[0]?.ms;
check("§八 5 / §6.5 失败退避: 连续失败 3 次 ⇒ 降为 60 秒（前两拍仍是 15 秒）；第 4 拍成功 ⇒ **回到 15 秒**（任一次成功即复位）",
	actDelay1 === 15000 && actDelay2 === 15000 && actDelay3 === 60000 && actDelay4 === 15000 && actT.PANEL_FEED_BACKOFF_MS === 60000 && actT.PANEL_FEED_BACKOFF_AFTER === 3);
actRelease2();
// 隐藏暂停：可见性通道
const actTimers3 = actFakeTimers();
windowStub.fetch = actFetchStub();
documentStub.visibilityState = "hidden";
actFetchLog.length = 0;
const actFeed3 = actT.makePanelFeed("session-hidden");
const actRelease3 = actFeed3.subscribe(() => {});
const actHiddenFetches = actFetchLog.length;
const actHiddenTimer = actTimers3.pending()[0]?.ms;
actTimers3.runNext();
const actHiddenFetchesAfterTick = actFetchLog.length;
documentStub.visibilityState = "visible";
actFireVisibility();
check("§八 5 / §6.5 页面隐藏 ⇒ **暂停**（不取数，定时器仍在）；恢复可见 ⇒ **立刻补拉一次**",
	actHiddenFetches === 0 && actHiddenTimer === 15000 && actHiddenFetchesAfterTick === 0 && actFetchLog.length === 1);
actRelease3();
documentStub.visibilityState = "visible";
// 切会话：旧表停、新表立刻补拉一次
const actTimers4 = actFakeTimers();
actFetchLog.length = 0;
const actPairTodos = actTodos.observe("session-a");
const actPairRoster = actRoster.observe("session-a");
const actReleaseA1 = actPairTodos.subscribe(() => {});
const actReleaseA2 = actPairRoster.subscribe(() => {});
await settle();
const actSessionARequests = actFetchLog.filter((url) => url.indexOf("session-a") !== -1).length;
const actSessionATimers = actTimers4.pending().length;
actReleaseA1();
actReleaseA2();
const actTimersAfterSwitch = actTimers4.pending().length;
const actPairTodosB = actTodos.observe("session-b");
const actReleaseB = actPairTodosB.subscribe(() => {});
check("§八 5 / §6.5 两段共享一次 fetch（同一会话两段各订阅 ⇒ 只发一次）；**切会话**后旧会话的计时器已停（零待跑）、新会话**立刻补拉一次**（URL 换成新会话）",
	actSessionARequests === 1 && actSessionATimers === 1 && actTimersAfterSwitch === 0
		&& actFetchLog[actFetchLog.length - 1] === "/team-link/panel?session=session-b");
await settle();
actReleaseB();
check("§八 5 释放之后**没有任何待跑定时器**（不止是「不再取数」——表本身已经不在），且订阅者归零",
	actTimers4.pending().length === 0);

// 收尾：把全局桩还原（后面没有别的断言了，但保持收尾干净）
windowStub.setTimeout = setTimeout;
delete windowStub.clearTimeout;
windowStub.fetch = undefined;
documentStub.visibilityState = "visible";
delete documentStub.addEventListener;
delete documentStub.removeEventListener;

// ===========================================================================
// 分歧审计修复轮（批 2a · 2026-12-13）：7 处代码/夹具问题的回归夹具。
// 每条断言名以审计编号开头；红相＝对应实现/夹具回退。
// ===========================================================================

// --- 审计 #2（🟡）：§八 第 4 条必须有**真跑**，不能只喂合成 error --------------------
/** 真跑一次取数：window.fetch 换成给定实现 ⇒ makePanelFeed 走真 panelFetchState 链路；
 *  返回落定后的 state（表已释放、假定时器已还原 —— 不留 15 秒真定时器）。 */
async function actRealFetchState(fetchImpl) {
	const timers = actFakeTimers();
	windowStub.fetch = fetchImpl;
	const feed = actT.makePanelFeed("session-audit-fetch");
	const release = feed.subscribe(() => {});
	await settle();
	await settle();
	const state = feed.getState();
	release();
	timers.stop();
	windowStub.fetch = undefined;
	return state;
}
/** 两段各自映射一次；任何抛出都收进 thrown（断言要证明「不抛」）。 */
function actFailedOf(state) {
	let thrown = null;
	let todos;
	let roster;
	try {
		todos = actT.panelFeedItems("todos", state, "session-audit-fetch", tZh, actNow);
		roster = actT.panelFeedItems("roster", state, "session-audit-fetch", tZh, actNow);
	} catch (error) { thrown = error; }
	return { thrown, todos, roster };
}
const actAuditFetchCases = [
	{ label: "fetch 抛异常", impl: () => { throw new Error("network down"); }, needle: "network down" },
	{ label: "HTTP 503", impl: () => Promise.resolve({ status: 503, ok: false, text: () => Promise.resolve("boom") }), needle: "HTTP 503" },
	{ label: "响应体不是 JSON", impl: () => Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve("not json") }), needle: "不是 JSON" }
];
for (const auditCase of actAuditFetchCases) {
	const state = await actRealFetchState(auditCase.impl);
	const run = actFailedOf(state);
	check("审计 #2（§八 4 / §6.6）真跑「" + auditCase.label + "」: 两段各落**恰一条** failed 项、文案含原因（" + auditCase.needle + "）、且不抛进面板",
		state.phase === "error"
			&& run.thrown === null
			&& run.todos.length === 1 && run.todos[0].status === "failed" && run.todos[0].text.indexOf("团队数据不可用：") === 0 && run.todos[0].text.indexOf(auditCase.needle) !== -1
			&& run.roster.length === 1 && run.roster[0].status === "failed" && run.roster[0].text === run.todos[0].text);
}

// --- 审计 #11（🔵）：「客户端不重算」要有行为断言，不能只看源码字面量 --------------
{
	const noisy = JSON.parse(JSON.stringify(actPayload));
	noisy.sessions = {
		present: true,
		// ★ 判读文本**只在** lines 里（§6.2：结构化 rows 不带判读），行的结构化字段照旧是「谁/什么状态」。
		lines: ["- session-loud — verdict=异常", "- session-loud — 已静默 42 分钟"],
		rows: [{ id: "session-loud", lines: ["- session-loud — ○ 空闲"] }],
		tail: ["verdict=异常"],
		page: null
	};
	const todoTexts = actTexts(actItemsOf("todos", noisy)).join("\n");
	const rosterTexts = actTexts(actItemsOf("roster", noisy)).join("\n");
	check("审计 #11（W2/W6 客户端只显示不重算）: 载荷 sessions 段里塞 verdict=异常 与 已静默 42 分钟 ⇒ 两段活动项文本里**不出现**这些文本（映射只认结构化行，不从活性/判读文本抠读数）",
		JSON.stringify(noisy.sessions.rows).indexOf("verdict=") === -1
			&& actItemsOf("todos", noisy).length === actTodosItems.length
			&& todoTexts.indexOf("verdict=异常") === -1 && todoTexts.indexOf("已静默 42") === -1
			&& rosterTexts.indexOf("verdict=异常") === -1 && rosterTexts.indexOf("已静默 42") === -1);
}

// --- 审计 #12（🔵）：边界② 必须断言 m > 0，否则「0 项」是 m=0 的平凡空段 ----------
{
	const quiet = JSON.parse(JSON.stringify(actPayload));
	quiet.pending.rows = quiet.pending.rows.filter((row) => row.current !== "session-me");
	const reachable = new Set(quiet.teams.roles.filter((row) => typeof row.current === "string" && row.current !== "").map((row) => row.current));
	check("审计 #12（§八 3 边界②）: 该夹具里 m（teams.roles 的在位会话去重数）确实 > 0（现读 " + reachable.size + " 位），因此「1 条全员正常占位」不是 m=0 的平凡空段",
		reachable.size > 0 && actItemsOf("roster", quiet).length === 1 && actItemsOf("roster", quiet)[0].text === "全员正常（" + reachable.size + " 人）");
}

// --- 审计 #4（🔵）§6.4：名册项文案必须含该成员会话 id 后 8 位 ---------------------
{
	const fixture = JSON.parse(JSON.stringify(actPayload));
	const caller = "session-user-abcdef12";
	// ★ 2026-12-13 用户裁决②：两段只对本队现任成员显示 ⇒ 夹具必须**把调用方放进 teams.roles**，
	//   否则（非成员）名册段根本不出现，这条断言测不到文案格式。
	fixture.teams.roles.push({ team: "alpha", role: "coordinator", current: caller });
	fixture.pending.rows = [{ team: "alpha", role: "coordinator", current: caller, successor: "session-next-99999999", expiresAt: actNow + 600000 }];
	const item = actItemsOf("roster", fixture, caller).find((entry) => entry.id.indexOf(":pending:") !== -1);
	check("审计 #4（§6.4）: 名册项文案含**该成员会话 id 后 8 位**（现任 abcdef12）—— 行内只留 8 位、完整 id 只在悬停卡",
		item !== undefined && item.text.indexOf("现任 abcdef12") !== -1
			&& item.text.indexOf(caller) === -1
			&& JSON.stringify(item.details?.description ?? []).indexOf(caller) !== -1);
}

// --- 审计 #13（🔵）§九 已接受偏离 #4：客户端不得二次截断收件摘要 -----------------
{
	const serverShaped = "长".repeat(80) + "…（已省略 20 字符）";
	const fixture = JSON.parse(JSON.stringify(actPayload));
	fixture.inbox.rows = [{ task: "t-13", team: "alpha", sender: "session-peer-1", time: actNow - 5 * 60000, text: serverShaped }];
	const item = actItemsOf("todos", fixture).find((entry) => entry.id.indexOf(":inbox:") !== -1);
	check("审计 #13（§九 已接受偏离 #4）: 载荷里 >80 码点的服务端摘要**原样**出现在活动项里 —— 客户端不二次截断（否则两处省略数对不上原文）",
		item !== undefined && item.text.indexOf(serverShaped) !== -1
			&& item.text.indexOf("…（已省略 60 字符）") === -1);
}

// --- 审计 #14（🔵）§九 已接受偏离 #3：inbox 不可用不得静默跳过 --------------------
{
	const fixture = JSON.parse(JSON.stringify(actPayload));
	const reason = "本会话面读取失败（boom）—— 收件段不可用：不用空数据算读数";
	fixture.inbox = { present: false, lines: [], rows: [], unavailable: { reason } };
	let thrown = null;
	let items = [];
	try { items = actItemsOf("todos", fixture); } catch (error) { thrown = error; }
	const notice = items.filter((entry) => entry.id === "team-link-todos:inbox:unavailable");
	check("审计 #14（§九 已接受偏离 #3）: inbox.present === false ⇒ **不静默跳过**，落一条提示项（waiting / failed 皆可），文案含 unavailable.reason，且映射不抛",
		thrown === null && notice.length === 1
			&& (notice[0].status === "waiting" || notice[0].status === "failed")
			&& notice[0].text.indexOf(reason) !== -1
			&& !items.some((entry) => entry.id.indexOf(":inbox:t-9") !== -1));
}

// --- 审计 #1 配套（🔵）§6.4 位置登记：汇总项在宿主排序后恒为名册段最后一项 --------
{
	const ACT_HOST_STATUS_RANK = { attention: 0, running: 1, waiting: 2, done: 3, failed: 3, canceled: 3, inactive: 3 };
	const ordered = actRosterItems.slice().sort((left, right) => ACT_HOST_STATUS_RANK[left.status] - ACT_HOST_STATUS_RANK[right.status]);
	check("审计 #1 配套（§6.4 位置登记）: 名册汇总项（inactive）按宿主 status 分组（attention → running → waiting → 已结束）排序后**恒为名册段最后一项**；它不是靠伪造 attention 排前（原始数组首位只为活过 20 条截断）",
		ordered.length === 2 && ordered[ordered.length - 1].id === "team-link-roster:summary"
			&& actRosterItems[0].status === "inactive" && ordered[0].status === "attention"
			&& actRosterItems[0].id === "team-link-roster:summary"
			&& actRosterItems.filter((entry) => entry.id === "team-link-roster:summary").length === 1);
}

// ===========================================================================
// 批 2a · 交付评审修复轮（2026-12-13）：评审 🔵#5–🔵#9 的回归夹具。
// 每条断言名以评审编号开头；红相＝对应实现回退（改前必红、改后必绿）。
// ===========================================================================

// --- 评审 🔵#5（§6.4）：名册汇总的 n 按**人**去重，不按行 -------------------------
{
	const fixture = JSON.parse(JSON.stringify(actPayload));
	fixture.pending.rows = [
		{ team: "alpha", role: "coordinator", current: "session-me", successor: "session-next-11111111", expiresAt: actNow + 600000 },
		{ team: "alpha", role: "worker", current: "session-me", successor: "session-next-22222222", expiresAt: actNow + 600000 }
	];
	const items = actItemsOf("roster", fixture);
	const summary = items.filter((entry) => entry.id === "team-link-roster:summary");
	const attention = items.filter((entry) => entry.id.indexOf(":pending:") !== -1);
	check("评审 🔵#5（§6.4）: 同一现任的**两条**在飞换届只算「1 人需关注」（按 current 去重，不是 problems.length 的 2 人）；两条异常项仍各自成项（2 件事不合并成一件事）",
		summary.length === 1 && summary[0].text.indexOf("1 人需关注") !== -1 && summary[0].text.indexOf("2 人需关注") === -1
			&& attention.length === 2 && attention[0].id !== attention[1].id);
}

// --- 评审 🔵#6（§6.3）：同一任务同毫秒的入站消息 id 不撞车 ------------------------
{
	const fixture = JSON.parse(JSON.stringify(actPayload));
	fixture.inbox.rows = [
		{ task: "t-9", team: "alpha", sender: "session-peer-1", time: actNow, text: "同刻一" },
		{ task: "t-9", team: "alpha", sender: "session-peer-2", time: actNow, text: "同刻二" },
		{ task: "t-9", team: "alpha", sender: "session-peer-1", time: actNow, text: "同刻三重" }
	];
	const ids = actItemsOf("todos", fixture).filter((entry) => entry.id.indexOf(":inbox:") !== -1).map((entry) => entry.id);
	check("评审 🔵#6（§6.3）: 同一任务、同一毫秒的三条入站消息 ⇒ **三个互不相同**的项 id（sender ＋ 行序进 id；改前三条都叫 ...:inbox:t-9:1800000000000，宿主按 id 只认一条 ⇒ 两条被吞）",
		ids.length === 3 && new Set(ids).size === 3);
}

// --- 评审 🔵#7（§6.4 悬停卡）：details 形状对齐宿主 0.3.0-rc.1 --------------------
{
	const shaped = [...actTodosItems, ...actRosterItems].filter((entry) => entry.details !== undefined);
	check("评审 🔵#7（§6.4 悬停卡）: 每一项的 details 都是宿主 0.3.0-rc.1 `SessionPanelActivityItemDetails` 的真实形状 —— 键集恰 {description}（不是槽工厂那层 PanelDetailsProps 的 {lines}）、值是**非空字符串数组**；完整会话 id 与到期时刻都在里面（行内只留后 8 位）",
		shaped.length >= 2
			&& shaped.every((entry) => JSON.stringify(Object.keys(entry.details)) === JSON.stringify(["description"]))
			&& shaped.every((entry) => Array.isArray(entry.details.description)
				&& entry.details.description.length > 0
				&& entry.details.description.every((line) => typeof line === "string" && line !== ""))
			&& JSON.stringify(actRosterItems[1].details.description).indexOf("session-me") !== -1);
}

// --- 评审 🔵#8（§6.3）：相对时间的月 / 年桶 -------------------------------------
{
	const fixture = JSON.parse(JSON.stringify(actPayload));
	const inboxTextAt = (days) => {
		fixture.inbox.rows = [{ task: "t-9", team: "alpha", sender: "session-peer-1", time: actNow - days * 86400000, text: "x" }];
		const item = actItemsOf("todos", fixture).find((entry) => entry.id.indexOf(":inbox:") !== -1);
		return item === undefined ? "" : item.text;
	};
	const days29 = inboxTextAt(29);
	const days45 = inboxTextAt(45);
	const days400 = inboxTextAt(400);
	check("评审 🔵#8（§6.3）: 相对时间补齐月 / 年桶（与宿主 relative-time.ts 同界：<30 天 天、<365 天 月、其余 年）—— 29 天 ⇒「29天」、**45 天 ⇒「1个月」**（改前是「45天」）、400 天 ⇒「1年」",
		days29.indexOf("（29天）") !== -1 && days45.indexOf("（1个月）") !== -1 && days45.indexOf("45天") === -1 && days400.indexOf("（1年）") !== -1);
}

// --- 评审 🔵#9（§6.5 有界开销）：observe 不建表，首个 subscribe 才建 -------------
{
	const timers = actFakeTimers();
	windowStub.fetch = actFetchStub();
	const hasOnly = (keys) => keys.indexOf("session-observe-only") !== -1;
	const before = actT.panelFeedTableKeys();
	const snapshot = actTodos.observe("session-observe-only");
	const afterObserve = actT.panelFeedTableKeys();
	const idleView = snapshot.getSnapshot();
	const afterSnapshot = actT.panelFeedTableKeys();
	const release = snapshot.subscribe(() => {});
	const afterSubscribe = actT.panelFeedTableKeys();
	release();
	const afterRelease = actT.panelFeedTableKeys();
	timers.stop();
	windowStub.fetch = undefined;
	check("评审 🔵#9（§6.5）: 只 observe、从不 subscribe 的会话**不进轮询表**（改前 observe 就建表 ⇒ 宿主键在）；首个 subscribe 才建表；订阅归零 ⇒ 表项被删；无表时 getSnapshot 是空数组，不编读数",
		!hasOnly(before) && !hasOnly(afterObserve) && !hasOnly(afterSnapshot) && idleView.length === 0
			&& hasOnly(afterSubscribe) && !hasOnly(afterRelease));
}

// ===========================================================================
// D7（docs/2026-12-13-d7-member-activity-design.md §三 / §四 / §五）：成员活性读数与提醒设置
// ---------------------------------------------------------------------------
// 五类判据（设计档 §六 第 2–3 条）：失联 / 接近阈值 / 读数不可得 / 看门狗半句 / 三个开关；
// 外加会话工具弹窗里那一节「提醒设置」（六个控件 ＋ 保存成功/失败两相）。
// 全部走 `__testing` 暴露的**真**纯函数与真组件，不把期望规则再抄一份进测试。
// ===========================================================================
const d7T = moduleExports.__testing;
d7T.panelReminderReset();
const D7_ME = "session-me";
const D7_DEAD = "session-d7-dead0001";
const D7_NEAR = "session-d7-near0002";
const D7_UNK = "session-d7-unk00003";
/** 一份「有成员活性读数」的载荷：四个在位的现任（我 / 一个已失联 / 一个接近阈值 / 一个读数不可得），
 *  外加该队一份 alerting 快照。默认把 pending / 看门狗 / 台账 / 收件都清空 —— 每条判据只看它要的那一类。 */
const d7Payload = (options = {}) => {
	const payload = JSON.parse(JSON.stringify(actPayload));
	payload.teams.roles = [
		{ team: "alpha", role: "coordinator", current: D7_ME },
		{ team: "alpha", role: "worker", current: D7_DEAD },
		{ team: "alpha", role: "reviewer", current: D7_NEAR },
		{ team: "alpha", role: "extra", current: D7_UNK }
	];
	payload.teams.members = [
		{ team: "alpha", role: "coordinator", session: D7_ME, verdict: "ok", state: "idle", silentMinutes: 1, lastActivityAt: actNow - 60000 },
		{ team: "alpha", role: "worker", session: D7_DEAD, verdict: "dead", state: "unknown", silentMinutes: 45, lastActivityAt: actNow - 45 * 60000 },
		{ team: "alpha", role: "reviewer", session: D7_NEAR, verdict: "silent-idle", state: "idle", silentMinutes: 25, lastActivityAt: actNow - 25 * 60000 },
		{ team: "alpha", role: "extra", session: D7_UNK, verdict: "unknown", state: "unknown", silentMinutes: null, lastActivityAt: null }
	];
	payload.teams.alerting = [Object.assign({ team: "alpha", silentMinutes: 30, nearRatio: 0.8, remindEveryMinutes: 0, muted: false, hiddenMembers: [] }, options.alerting === undefined ? {} : options.alerting)];
	if (options.members !== undefined) payload.teams.members = options.members;
	if (options.pending !== true) payload.pending.rows = [];
	if (options.watchdogs !== true) payload.watchdogs.rows = [];
	if (options.tasks !== true) payload.tasksTail.rows = [];
	if (options.inbox !== true) payload.inbox.rows = [];
	return payload;
};
const d7Roster = (payload, sessionId = D7_ME, now = actNow) => actItemsOf("roster", payload, sessionId, now);
const d7ItemOf = (items, session) => items.find((item) => item.id.indexOf(":member:alpha/" + session) !== -1);

// --- ① 失联（failed）：verdict ∈ {dead, silent-idle} 且静默 ≥ 阈值 --------------
const d7FailedItems = d7Roster(d7Payload());
const d7FailedItem = d7ItemOf(d7FailedItems, D7_DEAD);
check("D7 ① 失联（failed）: verdict=dead 且静默 45 ≥ 阈值 30 ⇒ 一条 failed 项「<会话后 8 位> 已失联 · 最后动静 <相对时间>」（45 分钟 ⇒「45分钟」），完整会话 id 与最后动静在悬停卡里"
	+ (d7FailedItem === undefined ? "（实测：没有这一项）" : ""),
	d7FailedItem !== undefined && d7FailedItem.status === "failed"
		&& d7FailedItem.text === "dead0001 已失联 · 最后动静 45分钟"
		&& JSON.stringify(d7FailedItem.details?.description ?? []).indexOf(D7_DEAD) !== -1);

// --- ② 接近阈值（waiting）：静默 ≥ 阈值 × 接近比例 且未失联 -------------------
const d7NearItem = d7ItemOf(d7FailedItems, D7_NEAR);
check("D7 ② 接近阈值（waiting）: verdict=silent-idle、静默 25 ≥ 30 × 0.8 = 24 且 < 30 ⇒ 一条 waiting 项「<会话后 8 位> 已静默 25 分钟（阈值 30）」",
	d7NearItem !== undefined && d7NearItem.status === "waiting" && d7NearItem.text === "near0002 已静默 25 分钟（阈值 30）");
check("D7 ② 负相（判据真的能区分）: 同一个 jig 里静默 1 分钟的成员（我）**不**成项 —— 上面两条不是「每个成员都列一条」",
	(d7ItemOf(d7FailedItems, D7_ME) ?? null) === null);

// --- ③ 读数不可得（unknown）：不列成项，只在汇总里说一句 ------------------------
const d7UnknownSummary = d7FailedItems.find((item) => item.id === "team-link-roster:summary");
check("D7 ③ 读数不可得: verdict=unknown 的成员**不列成项**，汇总里如实加「1 人读数不可得」；n 只数判得出的人（失联 1 ＋ 接近 1 = 2），m = 4 − 2 = 2"
	+ (d7UnknownSummary === undefined ? "（实测：没有汇总项）" : ""),
	(d7ItemOf(d7FailedItems, D7_UNK) ?? null) === null
		&& d7UnknownSummary !== undefined
		&& d7UnknownSummary.text === "2 人需关注（另 2 人在跑/空闲） · 1 人读数不可得");

// --- ④ muted：失联 / 接近阈值两类都不进（换届待确认照常） ----------------------
const d7Muted = d7Roster(d7Payload({ alerting: { muted: true }, pending: true }));
const d7MutedSummary = d7Muted.find((item) => item.id === "team-link-roster:summary");
check("D7 ④a muted=true ⇒ 名册**不列**失联/接近阈值（n 只剩「等你确认」那 1 人），而「等你确认换届」照常是 attention 项；读数不可得那句照常如实给",
	(d7ItemOf(d7Muted, D7_DEAD) ?? null) === null && (d7ItemOf(d7Muted, D7_NEAR) ?? null) === null
		&& d7Muted.filter((item) => item.status === "attention").length === 1
		&& d7MutedSummary !== undefined && d7MutedSummary.text === "1 人需关注（另 3 人在跑/空闲） · 1 人读数不可得");

// --- ⑤ hiddenMembers：该会话**永不出现在两段**（含人数统计） ------------------
const d7Hidden = d7Roster(d7Payload({ alerting: { hiddenMembers: [D7_DEAD] } }));
const d7HiddenSummary = d7Hidden.find((item) => item.id === "team-link-roster:summary");
check("D7 ⑤ hiddenMembers: 被隐藏的会话一次都不出现（不成项、也不在人数统计里）—— 4 位在位变成 3 位；另两条判据不受牵连（接近阈值仍在，n=1、m=2）"
	+ (d7HiddenSummary === undefined ? "（实测：没有汇总项）" : ""),
	(d7ItemOf(d7Hidden, D7_DEAD) ?? null) === null
		&& d7HiddenSummary !== undefined
		&& d7HiddenSummary.text.indexOf("另 2 人") !== -1 && d7HiddenSummary.text.indexOf("1 人需关注") !== -1
		&& (d7ItemOf(d7Hidden, D7_NEAR) ?? null) !== null
		&& !d7Hidden.some((item) => JSON.stringify(item).indexOf(D7_DEAD) !== -1));

// --- ⑤b 别人的团队不在我的名册段里说话 ------------------------------------------
const d7OtherTeamPayload = d7Payload();
d7OtherTeamPayload.teams.roles.push({ team: "beta", role: "coordinator", current: "session-peer-2" });
d7OtherTeamPayload.teams.members.push({ team: "beta", role: "worker", session: "session-beta-dead9", verdict: "dead", state: "unknown", silentMinutes: 90, lastActivityAt: actNow - 90 * 60000 });
d7OtherTeamPayload.teams.members.push({ team: "beta", role: "extra", session: "session-beta-unk9", verdict: "unknown", state: "unknown", silentMinutes: null, lastActivityAt: null });
d7OtherTeamPayload.teams.alerting.push({ team: "beta", silentMinutes: 30, nearRatio: 0.8, remindEveryMinutes: 0, muted: false, hiddenMembers: [] });
const d7OtherItems = d7Roster(d7OtherTeamPayload);
const d7OtherSummary = d7OtherItems.find((item) => item.id === "team-link-roster:summary");
check("D7 ⑤b 别人的团队不进我的名册段: 我不在 beta 里 ⇒ beta 的失联成员**不成项**、它的「读数不可得」也不计进我的汇总（k 仍是 alpha 的 1）",
	!d7OtherItems.some((item) => JSON.stringify(item).indexOf("beta-dead9") !== -1)
		&& d7OtherSummary !== undefined && d7OtherSummary.text.indexOf("1 人读数不可得") !== -1
		&& d7OtherSummary.text.indexOf("2 人读数不可得") === -1);

// --- ⑥ remindEveryMinutes：同一 (team, session, verdict) 在间隔内不重复冒头 ----
d7T.panelReminderReset();
const d7RemindPayload = d7Payload({ alerting: { remindEveryMinutes: 5 } });
const d7RemindFirst = d7Roster(d7RemindPayload, D7_ME, actNow);
const d7RemindSecond = d7Roster(d7RemindPayload, D7_ME, actNow + 60000);
const d7RemindLater = d7Roster(d7RemindPayload, D7_ME, actNow + 6 * 60000);
check("D7 ⑥ remindEveryMinutes=5: 第一次冒头；同一读数在 1 分钟后**不再冒头**（其余项照常）；过了 6 分钟又重新冒头 —— 读数没变 ⇒ 不重复打扰，读数变了/到期 ⇒ 照常提醒",
	(d7ItemOf(d7RemindFirst, D7_NEAR) ?? null) !== null
		&& (d7ItemOf(d7RemindSecond, D7_NEAR) ?? null) === null
		&& (d7ItemOf(d7RemindLater, D7_NEAR) ?? null) !== null
		&& (d7ItemOf(d7RemindSecond, D7_DEAD) ?? null) === null && (d7ItemOf(d7RemindLater, D7_DEAD) ?? null) !== null);
d7T.panelReminderReset();

// --- ⑦ 看门狗那半句：同一份 teams.members 读数 ---------------------------------
const d7WatchPayload = d7Payload({ watchdogs: true });
d7WatchPayload.watchdogs.rows = [{ id: "wd-d7", team: "alpha", watcher: D7_ME, targets: [D7_DEAD], silentMinutes: 10, expiresAt: actNow - 1000 }];
const d7WatchItem = actItemsOf("todos", d7WatchPayload).find((item) => item.id === "team-link-todos:watchdog:wd-d7");
check("D7 ⑦ 看门狗行补上「已静默 <n> 分钟」: 用同一份 teams.members 读数（dead 45 分钟）—— 「alpha 看门狗 → dead0001：已静默 45 分钟（已到期）」",
	d7WatchItem !== undefined && d7WatchItem.text === "alpha 看门狗 → dead0001：已静默 45 分钟（已到期）");
const d7WatchUnknownPayload = d7Payload({ watchdogs: true });
d7WatchUnknownPayload.watchdogs.rows = [{ id: "wd-d7", team: "alpha", watcher: D7_ME, targets: [D7_UNK], silentMinutes: 10, expiresAt: actNow - 1000 }];
const d7WatchUnknown = actItemsOf("todos", d7WatchUnknownPayload).find((item) => item.id === "team-link-todos:watchdog:wd-d7");
check("D7 ⑦ 反例（不编数）: 目标是 verdict=unknown 的成员 ⇒ 只出「已到期」，不从阈值反推一个静默分钟数",
	d7WatchUnknown !== undefined && d7WatchUnknown.text === "alpha 看门狗 → unk00003：已到期");
const d7WatchHiddenPayload = d7Payload({ watchdogs: true, alerting: { hiddenMembers: [D7_DEAD] } });
d7WatchHiddenPayload.watchdogs.rows = [{ id: "wd-d7", team: "alpha", watcher: D7_ME, targets: [D7_DEAD], silentMinutes: 10, expiresAt: actNow - 1000 }];
check("D7 ⑦ 隐藏成员永不出现在两段: 看门狗的目标被隐藏 ⇒ 这一行连同它的 8 位 id 一起不出现在待办段",
	!actItemsOf("todos", d7WatchHiddenPayload).some((item) => item.id === "team-link-todos:watchdog:wd-d7" || JSON.stringify(item).indexOf("dead0001") !== -1));

// --- ⑧ 会话工具弹窗里的「提醒设置」（设计档 §四 的第二个入口） -----------------
/** UI 夹具：面板是**当前会话**（session-cur，来自 sessions 列表）为本队现任成员的那一份。 */
const d7UiPayload = () => {
	const payload = d7Payload();
	payload.teams.roles.push({ team: "alpha", role: "coordinator", current: "session-cur" });
	return payload;
};
const d7MountDialog = (payload, panelFetch, onRefresh) => {
	windowStub.fetch = panelFetch;
	const dialog = mount(makeSessionToolsDialog(scene(popularList, NO_WORKSPACES), primitivesStub), {
		t: tZh,
		onClose() {},
		panel: payload === null ? { phase: "loading" } : { phase: "ready", payload },
		onRefresh: typeof onRefresh === "function" ? onRefresh : function () {},
		onPage() {}
	});
	return dialog;
};
/** 这棵（扁平化后的）树里的**元素**节点，按渲染顺序（文本节点跳过）。 */
const d7Nodes = (tree, out = []) => {
	if (tree === null || tree === undefined || typeof tree !== "object") return out;
	if (Array.isArray(tree)) {
		for (const child of tree) d7Nodes(child, out);
		return out;
	}
	if (typeof tree.type === "string") out.push(tree);
	d7Nodes(tree.children, out);
	return out;
};
const d7Tree = (dialog) => flatten(dialog.tree);
const d7Flat = (dialog) => d7Nodes(d7Tree(dialog));
const d7NodeOf = (nodes, test) => nodes.find(test) ?? null;
const d7SectionOf = (nodes) => d7NodeOf(nodes, (node) => node.props !== undefined && node.props["data-section"] === "alerting" && node.props.className === "dshsl-pn-sec");
const d7ControlsOf = (nodes) => ({
	fields: nodes.filter((node) => node.props !== undefined && typeof node.props["data-field"] === "string").map((node) => node.props["data-field"]),
	save: d7NodeOf(nodes, (node) => node.props !== undefined && node.props["data-action"] === "alerting-save")
});
const d7UiDialog = d7MountDialog(d7UiPayload(), function () { return Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve("{}") }); });
const d7UiNodes = d7Flat(d7UiDialog);
const d7UiSection = d7SectionOf(d7UiNodes);
const d7UiControls = d7ControlsOf(d7UiNodes);
check("D7 ⑧ 弹窗里有「提醒设置」一节（复用 dshsl-pn-sec 折叠段，data-section=alerting），且它在团队面板 .dshsl-pn **之后**、页脚之前"
	+ (d7UiSection === null ? "（实测：没有这一节）" : ""),
	d7UiSection !== null && d7UiSection.props["data-collapsed"] === "true"
		&& (() => {
			const panelAt = d7UiNodes.findIndex((node) => node.props !== undefined && node.props.className === "dshsl-pn");
			const sectionAt = d7UiNodes.findIndex((node) => node === d7UiSection);
			const footerAt = d7UiNodes.findIndex((node) => node.props !== undefined && node.props.className === "dshsl-st-foot");
			return panelAt !== -1 && sectionAt > panelAt && footerAt !== -1 && sectionAt < footerAt;
		})());
check("D7 ⑧ 六个控件齐了: 阈值 / 比例 / 间隔三个输入 ＋ 静音 checkbox ＋ 隐藏成员列表（空名单 ⇒ 没有删除按钮）＋ 保存按钮；初值就是载荷里那一份 alerting（30 / 80 / 0 / 未静音）",
	d7UiControls.fields.indexOf("silentMinutes") !== -1 && d7UiControls.fields.indexOf("nearRatioPercent") !== -1
		&& d7UiControls.fields.indexOf("remindEveryMinutes") !== -1 && d7UiControls.fields.indexOf("muted") !== -1
		&& d7UiControls.fields.indexOf("addText") !== -1 && d7UiControls.save !== null
		&& d7UiNodes.some((node) => node.props !== undefined && node.props["data-field"] === "silentMinutes" && String(node.props.value) === "30")
		&& d7UiNodes.some((node) => node.props !== undefined && node.props["data-field"] === "nearRatioPercent" && String(node.props.value) === "80")
		&& d7UiNodes.some((node) => node.props !== undefined && node.props["data-field"] === "remindEveryMinutes" && String(node.props.value) === "0")
		&& d7UiNodes.some((node) => node.props !== undefined && node.props["data-field"] === "muted" && node.props.checked === false)
		&& !d7UiNodes.some((node) => node.props !== undefined && node.props.className === "dshsl-pn-del")
		&& d7UiNodes.some((node) => node.props !== undefined && node.props["data-field"] === "silentMinutes" && node.props.type === "number"));
// 保存：成功 ⇒ POST 到 /team-link/alerting?session=<当前会话>，请求体是五个字段；成功后就地刷新。
const d7SaveCalls = [];
let d7RefreshCount = 0;
const d7SavedDialog = d7MountDialog(d7UiPayload(), function (url, options) {
	d7SaveCalls.push({ url: String(url), options: options ?? {} });
	return Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve(JSON.stringify({ ok: true, team: "alpha", alerting: { silentMinutes: 15, nearRatio: 0.9, remindEveryMinutes: 5, muted: true, hiddenMembers: ["session-x"] } })) });
}, function () { d7RefreshCount += 1; });
const d7SavedNodes = d7Flat(d7SavedDialog);
const d7SavedSave = d7ControlsOf(d7SavedNodes).save;
if (d7SavedSave !== null && typeof d7SavedSave.props.onClick === "function") d7SavedSave.props.onClick();
await settle();
await settle();
const d7SavedPost = d7SaveCalls.length === 0 ? null : d7SaveCalls[0];
const d7SavedBody = d7SavedPost === null ? null : JSON.parse(d7SavedPost.options.body);
check("D7 ⑧ 保存: POST 到 /team-link/alerting?session=session-cur（不是 GET、不是别处），请求体带 team ＋ 五个字段；成功后就地刷新一次（onRefresh）并显示「已保存」"
	+ (d7SavedPost === null ? "（实测：没有发出请求）" : ""),
	d7SavedPost !== null && d7SavedPost.url === "/team-link/alerting?session=session-cur"
		&& d7SavedPost.options.method === "POST" && d7SavedBody !== null
		&& d7SavedBody.team === "alpha" && d7SavedBody.silentMinutes === 30 && d7SavedBody.nearRatio === 0.8
		&& d7SavedBody.remindEveryMinutes === 0 && d7SavedBody.muted === false
		&& JSON.stringify(d7SavedBody.hiddenMembers) === "[]"
		&& d7RefreshCount === 1 && JSON.stringify(d7Tree(d7SavedDialog)).indexOf(tZh("alertingSaved")) !== -1);
// 保存：失败 ⇒ 一句可读原因、不抛、不刷新。
let d7FailureThrown = null;
let d7FailureNodes = [];
let d7FailureRefreshes = 0;
let d7FailureDialogRef = null;
try {
	const d7FailureDialog = d7MountDialog(d7UiPayload(), function () {
		return Promise.resolve({ status: 403, ok: false, text: () => Promise.resolve(JSON.stringify({ ok: false, error: "调用方不是团队 alpha 的现任成员" })) });
	}, function () { d7FailureRefreshes += 1; });
	d7FailureDialogRef = d7FailureDialog;
	d7FailureNodes = d7Flat(d7FailureDialog);
	const d7FailureSave = d7ControlsOf(d7FailureNodes).save;
	if (d7FailureSave !== null && typeof d7FailureSave.props.onClick === "function") d7FailureSave.props.onClick();
	await settle();
	await settle();
} catch (error) {
	d7FailureThrown = error;
}
const d7FailureAfter = d7FailureNodes.length === 0 ? [] : d7Flat(d7FailureDialogRef);
check("D7 ⑧ 保存失败 fail-open: 403 的 error 原文就地显示成「保存失败：…」、不抛、不刷新（可改完再存）",
	d7FailureThrown === null && d7FailureRefreshes === 0
		&& JSON.stringify(d7FailureAfter).indexOf(tZh("alertingFailed").replace("{reason}", "调用方不是团队 alpha 的现任成员")) !== -1);
// ★ 2026-12-14 用户真机反馈（原话：「重启了DSH，没有提醒设置」）后改准：
//   这一节是**显式打开的工具体** ⇒ 非成员也照样出现（只读 + 保存禁用 + 一句说明）；
//   只有「载荷里连一个 alerting 快照都没有（工作区根本没有团队）」时才整节不出现。
const d7OutsiderPayload = d7Payload();
const d7OutsiderNodes = d7Flat(d7MountDialog(d7OutsiderPayload, function () { return Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve("{}") }); }));
const d7BarePayload = d7Payload();
d7BarePayload.teams.alerting = [];
const d7BareNodes = d7Flat(d7MountDialog(d7BarePayload, function () { return Promise.resolve({ status: 200, ok: true, text: () => Promise.resolve("{}") }); }));
check("D7 ⑧ 反例（2026-12-14 用户真机反馈后改准）: 非成员 ⇒ 「提醒设置」**照样出现**但只读（渲染 alertingReadOnly 那句、保存按钮 disabled），不再整节隐藏；只有载荷里一个 alerting 快照都没有时才整节不出现",
	d7SectionOf(d7OutsiderNodes) !== null
		&& JSON.stringify(d7OutsiderNodes).indexOf(tZh("alertingReadOnly")) !== -1
		&& d7SectionOf(d7BareNodes) === null);
windowStub.fetch = undefined;

// --- ⑨ 字典/导出面：新文案两边都有、测试面真的在场 ----------------------------
check("D7 ⑨ 中英字典都声明了 D7 的每一句（缺一句会静默渲染成 key 名）",
	["activitiesWatchdogSilent", "activitiesRosterFailed", "activitiesRosterSilent", "activitiesRosterUnknown",
		"alertingTitle", "alertingSilentLabel", "alertingNearLabel", "alertingEveryLabel", "alertingMutedLabel",
		"alertingHiddenTitle", "alertingHiddenAdd", "alertingHiddenRemove", "alertingSave", "alertingSaved", "alertingFailed"]
		.every((key) => typeof localeDicts.get("zh")?.[key] === "string" && typeof localeDicts.get("en")?.[key] === "string")
		&& typeof d7T.panelMemberAlerts === "function" && typeof d7T.panelReminderAllowed === "function" && typeof d7T.AlertingSection === "function");

console.log("");
if (failures === 0) console.log("ALL PASS");
else console.log(`${failures} FAILURE(S)`);
console.log(`assertion total: ${assertions} (failed: ${failures})`);
process.exitCode = failures === 0 ? 0 : 1;
