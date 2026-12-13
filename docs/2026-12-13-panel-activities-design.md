# dsh-team-link · 批 2：团队面板迁移到会话面板原生活动段 —— 设计档

- 日期：2026-12-13
- 状态：（**评审后追加过三处**：D5 裁决 B 的 `inbox` 段；2026-12-13 16:4x 的「面读预算 11+1」**已作废**；同日 16:46 的**裁决 B** —— 预算如实改 13，见 §6.2）**设计评审已通过**（`advisor(type=design)`，2026-12-13，令牌有效至 2026-12-20）；评审的 9 条意见已改 8 条（🟡#5 属父侧交接单、不在本批），处置记录见 §九末。**仍有一处待用户裁决：D5（收件数据源）**，见 §九。
- 需求档：[`2026-12-13-panel-activities-requirements.md`](2026-12-13-panel-activities-requirements.md)
- 相关读数：[`verification-log.md`](verification-log.md) 的「2026-12-13 0.3.0-rc.1 真机读数」节（§七.1–§七.9）

## 一、要解决的问题（一句话）

团队信息现在只藏在插件自建的「会话工具」弹窗里。用户已经在用宿主自带的**会话面板**看「这个会话在干什么」，团队的事却不在那儿 —— 于是每次都要额外开一个弹窗。批 2 把「**这个会话要我做啥**」与「**团队名册**」两段搬进会话面板，顺手修掉弹窗里两处观感问题。

## 二、目标（可验收）

1. 0.3.0-rc.1 上打开会话面板，能看到「团队待办」「团队名册」两段；内容与本插件状态卡一致。
2. **第一眼先看「要我做啥」**：待办段在前、名册段在后；段内排序沿用宿主的 `attention → running → waiting → 已结束`。
3. 名册段**只列有问题的**（失联 / 快到期的 / 等你确认的），其余压成段标题里的一行汇总。
4. 旧入口（侧栏「会话工具」+ 旧面板）**原样可用**；它的两处观感问题按 §五 修好。
5. 0.2.2-rc.5 上**零变化**：服务缺席 ⇒ 不注册、不告警。

## 三、非目标

1. 不退役 `GET /team-link/panel`（本批仍以它为数据源；退役是批 2b）。
2. 不接宿主活动项的 `onStop`（团队项没有「停止」这个动作）。
3. 不做任何写操作：所有活动项只读。
4. 不改宿主代码，不新增宿主依赖。

## 四、关键裁决（用户 2026-12-13，逐条落点）

| # | 议题 | 用户裁决 | 落点 |
| --- | --- | --- | --- |
| D1 | 弹窗里两个 46vh 滚动区叠成满屏 | **合成一根滚动容器**（合计上限约 60% 屏高） | §五.1 |
| D2 | 「存储：仅进程内存（重启即失）」把人吓到 | **改成「还没落盘」的口气**（并给出目标路径） | §五.2 |
| D3 | 会话面板第一眼看什么 | **先看「这个会话要我做啥」**，团队全貌退居第二段 | §六.1 / §六.3 |
| D4 | 名册怎么列 | **只列有问题的 + 一行汇总** | §六.4 |

## 五、前置：旧弹窗的两处观感修正

### 5.1 单滚动区（D1）

**现状（代码读数）**：`.dshsl-st-list{max-height:46vh;overflow:auto}`（`lib/client.js:106`）与会话列表各自滚动，`.dshsl-pn{max-height:min(46vh,420px);overflow-y:auto}`（`lib/client.js:136`）团队面板又各自滚动 —— 两个上限分别计算，最坏叠成 92vh + 标题/搜索框/页脚，整屏占满且两根滚动条。

**改法**：
1. 在「搜索框之后、页脚之前」新增一个滚动容器 `div.dshsl-st-scroll`，把**会话列表 + 团队面板**一起放进去；
2. `.dshsl-st-scroll{max-height:min(60vh,640px);overflow-y:auto;overscroll-behavior:contain}`；
3. `.dshsl-st-list` 去掉 `max-height` / `overflow`；`.dshsl-pn` 去掉 `max-height` / `overflow-y`；
4. 搜索框、计数行、页脚留在滚动区外（现状不变）。

**验收（可机器验）**：展开全部五段后，弹窗内容区高度 ≤ `min(60vh,640px)`＋页脚；DOM 里带 `data-scroll-owner="session-tools"` 的滚动容器**恰一个**（实现时加上该属性，供夹具断言计数）。

### 5.2 存储落点文案（D2）

**现状（代码读数）**：`policyPlacementLine()`（`lib/policy-store-lifecycle.js:351-356`）三态。本机首启、`policy.json` 尚未创建时报 `⚠ 存储：仅进程内存（重启即失）—— 原因：no-register`；而 `policyPath` 其实**已解析成功**（`C:\Users\jufds\.dsh\team-link\policy.json`），只是 `fileUsable` 要等第一次成功写入或读到既有文件才为真（`:188` / `:260`）。

**改法**：**只加一种文案，不动 `kind`** ——

```text
判据：serviceObserved === true && policyPath.ok === true && fileReason === null && fileUsable === false
新文案：存储：尚无数据（首次写入会落盘到 <policyPath.file>）
```

- `kind` 仍是 `memory`（不谎报已落盘），`policyTeamsSourceLabel()` 与其余三态逐字不变；
- 文案里必须带**绝对路径**（「落点可核」这条红线）；
- 文件已存在但为空 / 损坏 ⇒ 仍走原来的「文件损坏（不覆盖；请人工处理）」，不被这条新文案吃掉。

**判据的现场证据（评审 🟡#4 要求核对）**：首启态实读是 `serviceObserved=true`、`policyPath.ok=true`、`fileReason=null`（`lib/policy-store-lifecycle.js:88`：路径解析成功即置 `null`）、`fileUsable=false`；面板上那行**没有**「；另：<fileReason>」后缀，正是 `also=null` 的可见证据（§七.2 的实拍读数）。⇒ 新文案会触发，不存在「永不触发」。

**夹具必须按「本机首启实测形态」构造**（评审 🟡#4 后半条）：不得用本档自己的判据去造数据自证 —— 用例照 §七.2 那条真实报文形状（`⚠ 存储：仅进程内存（重启即失）—— 原因：no-register`，且**不带** also）。

**验收**：新形态出现且含目标路径；文件态 / 设置服务态 / 不可写态 / 损坏态四条**逐字不变**（夹具断言锁旧四态）。

## 六、会话面板里的两段

### 6.1 注册形状与顺序（D3）

沿用本仓已用的**可选注入**范式（`ctx.inject(['uiWorkspace'], …)`，`lib/client.js:289`；服务缺席则回调不跑，天然满足 NF-1）：

```js
ctx.inject(['sessionPanelActivities'], (scope) => scope.effect(() =>
  scope.sessionPanelActivities.register({ id, title, order, showOnIsland: false, observe(sessionId) { … } })
));
```

| 段 | id | order | 上岛 | 说明 |
| --- | --- | --- | --- | --- |
| 团队待办 | `team-link-todos` | **240** | ❌ | 「这个会话要我做啥」 |
| 团队名册 | `team-link-roster` | **241** | ❌ | 「谁有问题」＋汇总 |

- **order 取 240/241**：宿主现有活动是 200 子智能体 / 220 侧栏对话 / 250 共享任务 / 300 后台任务 / 400 自动电脑操作（宿主 `ui-session-panel/README.zh.md`）；插在 220 与 250 之间，靠前但不抢「子智能体」。
- **为什么不上会话岛**：宿主把会话岛定义为「**只有此刻正在进行的工作**才出现在这里」，并只统计 `running` / `attention` 两项。团队待办/名册多数时间是静态状态，放上去会让岛常亮并失真 ⇒ 两段都 `showOnIsland: false`（与宿主「共享任务」同款选择）。

**宿主契约（读码取得；评审 🟡#1 / 🟡#3 要求写死，不留省略号）**：

- `observe(sessionId)` 返回**快照对象**：`{ getSnapshot(): Item[], subscribe(cb): () => void }`（宿主 `@deepseek-ai/dsh-client-ui-session-panel/lib/client.js` 的 `Observation`：`const snapshot = activity.observe(sessionId); this.release = snapshot.subscribe(...)`）。
- 宿主按**会话**对观察者做**引用计数**：`hold(sessionId)` 令 `refs += 1`；`refs` 归零时逐个 `release()` 并清空（同文件 `held.refs` 那一段）。
- 面板**隐藏时卸载**（退出动画结束后），会话切换时面板按新会话重新挂载 ⇒ 对应会话 `refs` 归零 ⇒ 我们的订阅被释放。
- **项字段白名单**（同文件 `sameItem` 的逐字段比较）：`{ id, status, text, icon?, time?, weight?, onStop?, action?, contextMenu?, details? }`；`status ∈ { running, attention, waiting, done, failed, canceled, inactive }`。
- **本插件只产出 `id / status / text / time / details` 五个字段**；`onStop`（停止按钮）、`action`（跳转）、`contextMenu` 一律不接 —— 团队项没有这些动作。
- **更新机制是「快照替换」**：每次轮询重算整个 `Item[]` 并通知订阅者，不做增量推送。

### 6.2 数据来源（不新增依赖，NF-4）

复用既有**只读**路由 `GET /team-link/panel?session=<id>`（同源、带 cookie，走 `lib/client.js` 已有的 `panelUrl` / `readPanelState` / `panelSections`）。

**载荷字段（读码）**：现有 `placementLine / form / teams / pending / watchdogs / tasksTail / sessions` 七项（`lib/read-surface.js:731` 起），**其中没有「收件 / 未读」**。

**D5 已裁决（用户 2026-12-13 16:2x）：走 B** —— 给这条自家只读路由**新增一节 `inbox`**（不改宿主、不新增依赖，NF-4 不破）。

- 派生口径必须与 `team_link_team_read` 的**收件视图**同源：取调用方会话最近 20 条消息里带 `ref=t-<n>` 且尚无后续反应的那些；两处读数打架视为缺陷。
- 形状沿用既有段约定：`inbox: { present, lines: string[], rows?: [...] }`；无会话身份时 `present: false` + `unavailable.reason` 如实降级。
- 既有七项**一字不改**（`host-half` 里锁载荷形状的断言只做**加法**，不改旧期望）。
**结构化行契约（D6 裁决 A，2026-12-13 16:5x；**加性**，既有 `lines` / `derived` 一个字节不改**）**：

| 段 | 新增 | 字段 | 用途 |
| --- | --- | --- | --- |
| `teams` | `roles[]` | `{ team, role, current }` | §6.4 名册的现任会话 |
| `pending` | `rows[]` | `{ team, role, current, successor, expiresAt }` | §6.3「换届在等**我**确认」＝ `current === 调用方会话` |
| `watchdogs` | `rows[]` | `{ id, team, watcher, targets, silentMinutes, expiresAt }`（`expiresAt` 是**毫秒数**，不是格式化串） | §6.3「看门狗到期」 |
| `tasksTail` | `rows[]` | `{ team, task, author, kind, seq, time }`（每队末 20 条的解析行） | §6.3「分配给我」＝ 该任务号**最近一条主张的 `author` === 调用方会话** |

- 来源都是本档已有的内存结构（`policy.get()` 的 roles/pending/watchdogs ＋ `parseTasksRow`），**零额外 IO**；
- 既有四段的 `lines` / `tasksTail.derived` **逐字不变**（用键集锁 ＋ 逐字对照两条断言钉住）；
- 「分配给我」的口径写死：`tasks.md` 里该 `task` 的**最后一条**主张（`plan` / `claim` / `block` 都算；`done` / `retract` 不算）的 `author` 等于调用方 sessionId。

- **面读预算（2026-12-13 裁决 B，用户点板；**此前的「11＋1＝12」口径作废** —— 算术上不成立，已被实现方逐条推翻）**：
  - 事实：`W7` 是**一条合取**（`host-half.test.mjs:9859`）—— 既要求「窗口内 12 行都有真判读」，又要求「这次渲染恰读 12 次」；且第二页（`:9869`）要求读数 `=== 池行数 − 12`（＝4）。窗口缩到 11 会打红前半句，并连带 7 条分页断言（12→24→36 那条链要重算）。
  - **裁决**：窗口**保持 12**，如实承认收件段多读一条 —— 本次渲染 `readSurface` ＝ **会话池 12 ＋ 调用方自己 1 ＝ 13**。
  - **被授权的既有断言改动（本批唯一）**：`pnBudgetReads === 12` → **`13`**；第二页 `=== 池行数 − 12` → **`=== 池行数 − 12 + 1`**（4→5）；句中「恰 12 次」→「**恰 13 次（会话池 12 ＋ 调用方自己 1）**」。其余断言**一字不改**，改点必须在交付报告里逐条列出原文。

### 6.3 团队待办段的映射（D3）

| 数据来源（panel 载荷） | 活动项状态 | 文案形状 |
| --- | --- | --- |
| `pending.rows` 里 `current === 我` | `attention` | 「等你确认的换届：<team>/<role>（继任者 <id 后 8 位>）」 |
| `inbox` 段里定向发给我、尚无反应的项（D5-B 新增） | `attention` | 「<team>：<摘要（截断 40 字）>（<相对时间>）」 |
| `watchdogs.rows` 里 `expiresAt` 已过（或 `silentMinutes` 接近阈值） | `waiting` | 「<team> 看门狗 → <target 后 8 位>：已静默 <n> 分钟／已到期」 |
| `tasksTail.rows` 里「分配给我」的任务（口径见 §6.2） | `running` / `waiting` | 「<team> t-<n> <一句话>」 |

**台账项的 running / waiting 判定规则（评审 🔵#6 要求写死）**：取该任务号**最近一条主张**（`tasks.md` 的 `kind` 字段）—— `claim`（有人接了，未 done）⇒ `running`；`block`（明说等着）⇒ `waiting`；只有 `plan`（没人接）⇒ `waiting`；`done` / `retract` ⇒ 不进待办段（属已结束）。
| 取数失败 / 载荷畸形 | `failed` | 「团队数据不可用：<原因>」 |

- **排序交给宿主**（`attention → running → waiting → 已结束`），插件不自造优先级。
- 段内条目**上限 20 条**，超出时只在末尾给一条汇总项「另有 N 条待办」——宿主自己还有 10 项预算与自动折叠，双保险。

### 6.4 团队名册段的映射（D4）

- **段标题是静态的**（宿主契约读数，2026-12-13：`activities.ts` 的 `title: () => string` **不带 sessionId**，且 `sections.ts` 的 `projectSections` 只在 locale / 槽版本 / 活动列表变化时重读 title ⇒ 数据到达不会刷新标题）⇒ 口径改为：标题恒为「团队名册」，**汇总放进该段的第一行**（`<n> 人需关注（另 <m> 人在跑/空闲）`）。n = 0 且 m > 0 时该段**不渲染**（**宿主行为已读码核实**：面板构建活动条目时只有 `items.length > 0` 才加入渲染列表 —— 宿主 `client.js` 里 `activityEntries` 的构建处，空分栏连标题都不画）。也就是说，「全员正常」时它在面板里**安静地消失**、不占位置；真机再核一次（验收 13）。
- **只把有问题的列成项**：失联 ⇒ `failed`；接近静默阈值 ⇒ `waiting`；等你确认 ⇒ `attention`。
- 每项一行：成员会话 id 后 8 位 + 状态短语；完整会话 id 与最后动静放进宿主悬停卡（`details`）。
- 段顺序固定在待办之后（241 > 240），用户仍可拖动调整（宿主的偏好存在浏览器 `localStorage`，与本插件无关）。

### 6.5 刷新与生命周期（NF-3）

- **表挂在哪**：轮询表只在**有订阅者**期间跑；宿主释放订阅（面板卸载 / 切会话 / 组件销毁）后表必须自停。
- **面板隐藏**：宿主在退出动画结束后卸载面板 ⇒ `refs` 归零 ⇒ 订阅释放 ⇒ 停表；再次显示时重新 `observe` ⇒ **立刻补拉一次**。
- **会话切换**：旧会话 `refs` 归零释放、新会话重新 `observe`；**任意时刻每个会话至多一个 poller**（宿主对每个 (会话, 活动) 只持一个 `Observation`，天然去重）。
- 周期 **15 秒**；`document.visibilityState === 'hidden'` 暂停，恢复可见立刻补拉一次。
- **失败退避**：连续失败 3 次 → 降为 60 秒；任一次成功 → 回到 15 秒。
- 两段共享同一个拉取（一次 fetch 喂两段），不重复请求。

### 6.6 fail-open（NF-2）

任何异常（fetch 抛、HTTP 非 2xx、JSON 畸形、字段缺失）都落成该段一条 `failed` 项并带可读原因，**绝不抛进宿主面板**。

## 七、影响文件清单

| 文件 | 改动 |
| --- | --- |
| `lib/client.js` | ① 新滚动容器与 CSS 收敛（§5.1）；② 两个 activity 注册 + 映射 + 轮询（§6）；③ 消费 `inbox` 段（§6.3 未读行） |
| `lib/read-surface.js` | `buildPanelPayload` **新增 `inbox` 段**（D5-B，§6.2）；既有七项一字不改 |
| `lib/policy-store-lifecycle.js` | 落点行新增「尚无数据」文案（§5.2） |
| `host-half.test.mjs` | 锁落点行的既有断言随文案改准（§5.2 的新形态） |
| `client-half.test.mjs` | 新增：单滚动容器计数、两段注册形状、映射表、轮询/退避、fail-open |
| `docs/2026-12-13-panel-activities-requirements.md` | 状态行与 §二/§五 同批改准 |
| `README.md` / `CHANGELOG.md` | 0.8.0 条目（发布时） |
| 台账 `<repo>/.thincoder/tasks.json`（本地状态、不进仓） | **开工时 `task_add` 登记「批 2a」一条**，`check` 用 §八 第 9 条那两条命令。★ 注意：本机台账已按用户裁决删除（见 verification-log §七.9）；**建台账会让 `adaptation-030` 的 A9 从 SKIP 翻红**，开工时须同步说明这一点（不隐藏） |

## 八、验收判据

**可机器验（夹具）**：
1. 服务缺席 ⇒ `sessionPanelActivities.register` **零调用**、`console.warn` 零调用（NF-1）；
2. 服务在场 ⇒ 恰两次 register，`id`/`order`/`showOnIsland` 与 §6.1 表逐字一致；
3. 载荷喂入后，两段产出的项与 §6.3/§6.4 表逐条对得上；**边界用例逐条覆盖**（评审 🔵#9）：>20 条截断成「另有 N 条」、名册 `n=0 且 m>0`（该段 0 项）、会话不属于任何团队（两段都 0 项）、两段都为空、`pending` 为空数组；**且一次渲染里 `readSurface` 调用总数恰 13**（会话池 12 ＋ 收件段 1），`W7` 两条断言按裁决 B 改准数字（12→13、4→5）＋措辞后全绿，改点逐条列在报告里，其余断言一字不改；
4. fetch 抛错 / 非 2xx / JSON 畸形 ⇒ 一条 `failed` 项且文案含原因（NF-2）；
5. 轮询：15s 周期、隐藏暂停、三次失败退避 60s、成功复位（假定时器）；**订阅释放后 30 秒内零新请求**；**切换会话后旧会话计时器已停、新会话立刻补拉一次**（评审 🟡#1）；
6. 滚动容器：`[data-scroll-owner="session-tools"]` **恰一个**，且 `.dshsl-pn` 与 `.dshsl-st-list` **都**没有 `max-height`（§5.1；评审 🔵#7 要求两个选择器都查）；
7. 落点行五态：新形态出现且含路径，旧四态逐字不变（§5.2）；
8. 旧入口（侧栏「会话工具」）照旧可开、旧面板照旧渲染 —— **US-3 的这条按夹具级验收即可，不再补真机项**（口径显式声明，评审 🔵#7）；
9. `node client-half.test.mjs` → `ALL PASS` / `assertion total: 347 (failed: 0)` / EXIT=0；`node host-half.test.mjs` → `ALL PASS` / `assertion total: 1830 (failed: 0)` / EXIT=0（**批 2a 收官实跑读数**：host 1814→1830（+16）、client 310→347（+37），累计 3 轮全部由父侧亲跑复核）。

**被授权的既有断言改动（闭集，全批只有这 5 处；其余一字不改）**：

| # | 断言位置 | 改前 → 改后 | 授权来源 |
| --- | --- | --- | --- |
| 1 | `host-half` W7 第一条：预算数 | `pnBudgetReads === 12` → `=== 13` | 裁决 B（§6.2） |
| 2 | `host-half` W7「翻页只读」：第二页读数 | `pnReads2 === PN_ALL.length - 12` → `… - 12 + 1`（verdict 行数那半**不动**） | 裁决 B |
| 3 | `host-half` W7 第一条：标签措辞 | 「恰 12 次」→「恰 13 次（会话池 12 ＋ 调用方自己 1）」 | 裁决 B |
| 4 | `host-half` 🔵#3 负相：no-register 那一栏 | `⚠ 存储：仅进程内存（重启即失）—— 原因：no-register` → `存储：尚无数据（首次写入会落盘到 <绝对路径>）` | §七（本节早就写明「随文案改准」） |
| 5 | `client-half` 可读性① ＋ §4.3.2 文档顺序 | 上限从 `.dshsl-pn` 改判到唯一滚动容器 `.dshsl-st-scroll`；顺序期望里插入 `dshsl-st-scroll` | §5.1（单滚动区**必然**翻转这两条；用户已批准 D1） |

**需真机眼视（0.3.0-rc.1）**：
10. 打开会话面板看到两段，顺序为「团队待办 → 团队名册」，与状态卡一致；
11. 面板收起再打开、切到别的会话再切回，两段数据仍在且不闪空；
12. 旧弹窗：展开全部五段后整屏不再超长，只有一根滚动条；
13. 名册段在「全员正常」时确实**整段消失**（核 §6.4 的宿主行为读数）。

## 九、风险与未决

1. **名册项在宿主列表里的观感未知**：活动项是「工作量」语气的列表，名册是「状态」——首版先按 §6.4 压到只有异常项，真机看完再调。
2. **10 项预算**：宿主对跨段总数 ≤10 才有全展开；我们把名册压到 0–2 项、待办上限 20 项，正常情况下不会触发自动折叠；触发时的「展开」控件是宿主的，不是我们的。
3. **旧入口并存**：两段上线索后旧弹窗仍是唯一能看全五段的地方（§三.1），所以 §5.1 的修法必须做。
4. **`showOnIsland: false` 是否最优**：如果用户希望「一有换届待确认就让岛亮起来」，可以只把 `attention` 那条改成上岛 —— 属于发布后的调参，不在本批。

### D5（⚠ 待用户裁决，评审 🔵#6 逼出来的真缺口）

**问题**：需求档 US-1 点名「团队里定向发给我的未处理消息」要在待办段里。但批 2a 的数据源（`GET /team-link/panel`）**没有**收件/未读这一节 —— 收件视图只在 `team_link_team_read` 这个**工具**里，浏览器调不到。

| 路子 | 代价 | 风险 |
| --- | --- | --- |
| **A：批 2a 先不做这一条** | 0（需求档 US-1 要删掉这一句） | 待办段首版少一类；用户最关心的「有人给我发消息了」看不到 |
| **B：给自家只读路由加一节 `inbox`** | 服务端 `read-surface.js` 加一段派生（与 `team_link_team_read` 的收件视图同一份逻辑）＋ 客户端加一类映射；仍不新增宿主依赖（NF-4 不破） | 范围变大，多一处要测；派生口径必须与工具那条**同源**，否则两处读数会打架 |

**裁决（用户 2026-12-13 16:2x）：B** —— 给自家只读接口加一节 `inbox`。落点：§6.2 的形状约定 + §6.3 的未读行 + §七 的 `lib/read-surface.js`。**代价如实**：服务端多一段派生，且必须与 `team_link_team_read` 的收件视图同源（两处读数打架视为缺陷）。

### D6（**已裁决 A**，用户 2026-12-13 16:5x；施工契约见 §6.2 的「结构化行契约」）

**问题**：§6.3/§6.4 要的四类输入在 `GET /team-link/panel` 载荷里**没有结构化形态**（`lib/read-surface.js:855-866`：只有 `lines`，仅 `sessions` 与本批新增的 `inbox` 带 `rows`）：

- 「换届 pending 里 `<role>` **指向我**」：pending 行没有「现任会话」字段 ⇒ 判不出指向谁；
- 「看门狗**到期**」：到期是 `toLocaleString()` 的本地化串，不可靠解析（「目标失联」可由 `sessions.rows` 的 verdict 得）；
- 「台账里**分配给我**」：载荷没有任何字段表达「分配给谁」，设计档也没定义它怎么表达；
- 「名册谁在等你确认 / 接近静默阈值」：只能从 `teams.lines` 与活性文本**抠行**，与「客户端只显示、不重算」红线（W2/W6）相抵。

| 路子 | 代价 | 备注 |
| --- | --- | --- |
| **A：给载荷加加性 `rows`** | `pending` / `watchdogs` / `tasksTail` 各加一列结构化行、`teams` 加 `roles: [{role, current}]`；既有 `lines` 一个字节不改 | 与 D5-B 同一种加法；Stage 3 只动 `lib/client.js` |
| **B：客户端解析现有文本行** | 零服务端改动 | **与「客户端不重算」红线相抵，不建议** |
| **C：拆到批 2b** | 批 2a 只交旧弹窗两处 + 收件段 | 面板两段整体挪后 |

**我的建议：A**，并同时定义「分配给我」= `tasks.md` 里该任务号**最近一条主张的 author 字段等于调用方会话 id**（候选 `claim` / `block` / `plan` 三类都算「与我有关」，按 §6.3 的 running/waiting 规则落状态）。

### D7（已知缺口，下一小单）

§6.4 名册的「失联（failed）」「接近静默阈值（waiting）」两类、与 §6.3 看门狗的「已静默 <n> 分钟」文案，**需要「每个成员的活性读数」这个数据源** —— 现载荷里没有（`teams.roles` 只给 team/role/current，`watchdogs.rows` 只有阈值 `silentMinutes` 与到期时刻）。

落地后 §6.4 才能从 1 类（等你确认）扩到 3 类。实现方**没有**去解析活性文本抠分钟数（那是 W2/W6「客户端不重算」红线），这一处按规矩停手报告 —— 如实登记为缺口，不是静默简化。

### 交付方声明、父侧**接受**的口径（非缺口）

1. `tasksTail.rows[].time` 用**台账行自己的 ISO 原文**（§6.2 只对 `expiresAt` 点名毫秒数）—— 客户端负责格式化；
2. 名册段沿用与待办段同一个 **20 条上限**（设计档只给待办段写了上限，名册沿用 + 「另有 N 人需关注」）；
3. 台账项的一句话由**结构化字段组成**（`<team> <task> · <kind> · <本地时间>`），不再去黑板正文里抠（避免第二处解析）；
4. 看门狗按 `watcher === 我` 过滤（否则「会话不属于任何团队 ⇒ 两段 0 项」无法成立）；
5. 文案走 `ctx.locale.bind("dsh-team-link")`（活动段拿不到 slot 的 `t`，与 chat 行同一做法）。

### 评审处置记录（2026-12-13）

设计评审 `advisor(type=design)` 结论 **PASS**（令牌有效至 2026-12-20）。9 条意见逐条处置：**已改 8 条**（🟡#1 轮询生命周期 / 🟡#2 空段语义 / 🟡#3 项形状 / 🟡#4 判据证据与夹具 / 🔵#6 映射规则 / 🔵#7 验收选择器与 US-3 口径 / 🔵#8 台账登记 / 🔵#9 边界用例）；**🟡#5 交接单过期表述不在本批**（父侧交付物，改不改待用户定）；**🔵#6 的「未读」一半升级为 D5**（真缺口，待裁决）。