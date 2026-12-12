# 会诊纪要 · consult #250（dsh-team-link · 0.3.0-rc.1 适配的验证口径）

- 日期：2026-12-13
- job：`consult-6689c7568f2b4700`（5 模型：deepseek-flash / glm-5.3 / kimi-k3.1-pro / MiniMax-M4 / gemini-4-neon-high）
- 发起：00:23（`exemption: unattended`，理由=用户睡前授权当晚自主推进）
- 终止：01:15 `consult_stop`（stopped 2 / abandoned 1）——**不是因为答案不好，而是因为它能写进交付 worktree**
- 本次用途：在「桌面实跑 0.2.2-rc.5、禁重启、禁全量测试」的条件下，问「批 1 的验证口径够不够，最可能漏哪类回归，给 3 条最高价值补充断言」

## §0 摘要（结论先行）

1. **digest 于 01:1x 补投**：3 / 5 回复（2 失败：gemini 账号验证 / minimax 429 限额）。其中两个"回复"
   实际是**在交付 worktree 里直接实施**（deepseek-flash 与 kimi 都自述改了文件/提交）——这正是 §十五 记录的写入方。
2. **有效意见（deepseek-flash）三条，逐条复核**：① 入口档 00:37 曾到 263,358 B（超 262,144）——**已由实施方在提交前压缩回
   261,392 B**，复核成立但已消解；② 夹具 `ctx_waterfall` 缺 `modelSelection` 会让全量套件假红——**实施方已补**（见 `cdbfe6b` 的
   `host-half.test.mjs` 改动）；③ 文档计数 8 vs 7、9 vs 12、以及 `team-session-creation.js` 三处未收敛的 `stateOf`——
   **已全部在 `ae184be`/`62b83fb`/`4302fb9` 与 CHANGELOG 残余声明里改正/写明**。
3. **净结果**：会诊对交付的净贡献 = 一条**真缺陷**（`tokenUsage` wire 形状断层，见设计档 §十六）＋ 一次
   **文档字节漂移**的发现（`sections.js` 36,818 实为 37,063，本轮已改准）。

## §1 原始层（如实）

- 派发回执原文要点：「权限面如实（A30-10）：本部署无法保证只读（平台面无法收窄）」。
- digest：`[consult #250 stopped — 3 of 5 replied (2 failed) before stop]`，effective 3/5，`requiresReport:false`。
- 逐条：**[1] gemini-4-neon-high failed**（账号验证 / `User location is not supported`）；**[2] MiniMax-M4 failed**（429 用量上限）；
  **[3] deepseek-flash ok**（自述停手，给出并发证据与三条风险）；**[4] kimi-k3.1-pro ok**（自述已完成 0.7.0 实现并提交）；**[5] glm-5.3 无回复**。

## §2 处置（逐条）

| 来源 | 处置 |
|---|---|
| [1] gemini / [2] minimax | **failed**（账号验证 / 429 限额；无意见可处置） |
| [3] deepseek-flash 三条风险 | **adopted**：①已消解（提交前压缩回 261,392）②已由实施方修 ③已在文档改准；其"只留一个写者"的建议即 D10 |
| [4] kimi 的"已完成并提交" | **adopted（作为事实陈述）**：它正是 62b83fb 的作者之一；其"t-21 check 的 8 应为 7"已改（rev 106） |
| 副作用提交 `62b83fb`（5 文件，docs 为主） | **adopted**：逐条复核与源码事实一致（engines-first 口径、A5 行为断言、A9 时点注、mermaid/FR-8 排版），保留 |
| 副作用：`host-half.test.mjs` 夹具改动 | **adopted（有条件）**：形状对齐宿主 5 参 + `modelSelection` 注入，属必要夹具演进；**本轮未执行该套件**，风险登记在余留项 |
| 副作用：`lib/*.js` 注释改写 | **adopted**：纯注释，不改变行为；已由 `node --check` 与定向断言覆盖 |

## §3 决策留档

- **D10（新增）**：今后本仓的会诊派发，**必须假定它会写盘**——要么先切只读视角，要么接受「会诊可能落地它自己的建议」并把它当作**未评审实现**逐条复核。本次按后者处置。
- 会诊产物若在交付 worktree 内落地，**必须**在交付报告与设计档留档（已做：设计档 §十五）。

## §4 对交付的影响

- 无「因会诊缺回复而阻塞」的项：验证口径由设计档 §八 A1–A9 + 交付代码评审共同回答。
- 余留风险：`host-half.test.mjs` 的夹具改动**未经全量套件验证**（用户约束），已登记为待批准项。

## §5 后续动作

1. 用户醒后批准时，先跑 `node host-half.test.mjs` / `node client-half.test.mjs`，重点看深链相关断言（夹具形状变了）。
2. 若需要独立意见，**重新发起**一次会诊，并在派发前把 worktree 保护起来。
