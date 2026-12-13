# D7 小单：成员活性读数 ＋ 失联/接近阈值的可配置提醒

- 日期：2026-12-13
- 状态：**口径已确认**（用户 2026-12-13 23:2x：① 默认值认可 ②「删掉」= `hiddenMembers` 永久隐藏 ③ 每队一份 ④ **要在会话工具里能显式设置**）⇒ 可以开工。
- 上游缺口：`docs/2026-12-13-panel-activities-design.md` §九 **D7**（本轮登记的三个「没有数据源」）。
- 用户要求（2026-12-13 23:1x 原话）：「最好失联 / 接近阈值的提醒可以配置隔多久提醒或者是否静默或者是否删掉」。

## 一、要解决的问题

会话面板的名册段目前只判得出「等你确认换届」一类，因为载荷里**没有每个成员的活性读数**：`teams.roles` 只有 `{team, role, current}`。于是三件事做不出来：

1. 名册的「失联（failed）」「接近静默阈值（waiting）」两类；
2. 看门狗行只出「已到期」，出不了「已静默 <n> 分钟」；
3. 名册明细的「最后动静」。

## 二、数据源（加性，不解析文本）

`buildPanelPayload` 里本来就有本次渲染的 `sessions.rows`（含 `verdict` 五态与静默时长）——把 `teams.roles` 与它**按会话 join**，得到：

```text
teams.members[] = { team, role, session, state, verdict, silentMinutes }
  state      : "running" | "idle" | "unknown"   // 由宿主 agent 存在性判，不猜
  verdict    : "ok" | "goal-disarmed" | "silent-idle" | "long-running" | "dead" | "unknown"
  silentMinutes: number | null                   // 读不到就是 null，不拿阈值冒充
```

- 既有 `lines` / `roles` 一字不改（只加 `members`）；
- 读不到活性的成员 `verdict: "unknown"`、`silentMinutes: null` —— **宁可不判，也不从文本行抠读数**（W2/W6 红线）。

## 三、映射（设计档 §6.4 欠的两类 ＋ §6.3 那半句）

| 判据 | 状态 | 文案 |
| --- | --- | --- |
| `verdict ∈ {dead, silent-idle}` 且静默 ≥ 阈值 | `failed` | 「<会话后 8 位> 已失联 · 最后动静 <相对时间>」 |
| 静默 ≥ 阈值的 80%（接近） | `waiting` | 「<会话后 8 位> 已静默 <n> 分钟（阈值 <阈值>）」 |
| 看门狗行 | — | 补上「已静默 <n> 分钟」（同一份读数） |
| 读数不可得 | — | 不列（`verdict: unknown`），名册汇总里如实计一句「<k> 人读数不可得」 |

## 四、可配置提醒（用户点名的三个开关）

**落点**：`policy.teams[].alerting`（**顶层键仍是 11 个**，不新增顶层键；per-team 字段由 `normalizePolicy` 放行并给默认值）。

```json
{ "alerting": { "silentMinutes": 30, "nearRatio": 0.8, "remindEveryMinutes": 0, "muted": false, "hiddenMembers": [] } }
```

| 开关 | 语义 | 默认 |
| --- | --- | --- |
| `silentMinutes` | 判「失联」的静默阈值（分钟） | **30** |
| `nearRatio` | 「接近阈值」的比例（≥ 阈值 × 该值 ⇒ waiting） | **0.8** |
| `remindEveryMinutes` | 同一条提醒**至少隔多久**再冒出来；`0` = 每次都显示 | **0** |
| `muted` | `true` ⇒ 只保留「等你确认换届」，失联/接近阈值**不进待办/名册**（读数仍留在悬停卡里） | `false` |
| `hiddenMembers` | 这个列表里的会话**永不出现在名册/待办**（逐个「删掉这类提醒」） | `[]` |

**两个入口（用户要求 ④ 点名要会话语界面）**：

1. **工具面**：`team_link_roster` 新增第七个封闭动词 `action=alerting`（`get` 读、`set` 写；只改 `alerting` 一项，**不碰角色/信任**）。不用确认框（可逆、非破坏性）；`normalizePolicy` 补默认值、收敛非法值（非法 ⇒ 拒绝并说明）。
2. **界面面（旧「会话工具」弹窗里，用户点名要的）**：团队面板下方新增一节「**提醒设置**」（默认折叠，与另外五段同一套折叠样式）：

```text
▸ 提醒设置
    失联阈值   [ 30 ] 分钟      ← number，>=5
    接近比例   [ 80 ] %         ← number，50–99
    提醒间隔   [ 0  ] 分钟      ← 0 = 每次都显示
    [ ] 静音（失联/接近阈值不进面板，读数仍在悬停卡）
    隐藏成员：<会话后 8 位> [删除]  …  ← hiddenMembers
    [保存]   ← 一次写，成功后原位刷新
```

写面：新增 **`POST /team-link/alerting?session=<id>`**（与两条读路由**同一道准入**：宿主 `auth` 先判、旧宿主回落到 `connection.admit`；**只认 POST**，其它方法 405）。权限：**调用方必须是该团队的现任成员**（`teams.roles[].current === 调用方会话`），否则 403 并说明原因；不弹确认框（可逆），但写盘走既有原子写并留痕一行。

## 五、实现面（预计）

| 文件 | 改动 |
| --- | --- |
| `lib/read-surface.js` | `teams.members[]`（join verdict）＋ 载荷里带出 `alerting` 快照 |
| `lib/policy-store.js` | `normalizePolicy` 放行 `teams[].alerting` 并给默认值（顶层键不变） |
| `lib/index.js` | `team_link_roster action=alerting`（get/set，writer gate 原样） |
| `lib/client.js` | 名册两类映射、看门狗文案补半句、`muted`/`hiddenMembers`/`remindEveryMinutes` 过滤 |
| `host-half.test.mjs` / `client-half.test.mjs` | 新增断言（五类：失联 / 接近 / 读数不可得 / 静默 / 隐藏） |

## 六、验收判据

1. `teams.members` 加性：既有 `teams.lines` / `teams.roles` 逐字不变（键集锁 ＋ 逐字对照）；
2. 名册三类（等你确认 / 失联 / 接近阈值）逐条有断言，各有「读数不可得」的反例；
3. 三个开关各自可验：`muted` ⇒ 两类都不出现；`hiddenMembers` ⇒ 该会话一次都不出现；`remindEveryMinutes` ⇒ 假时钟下 **同一读数在间隔内不重复冒头**；
4. `action=alerting` 的 get/set 往返逐字一致、非法值被拒且零写入；
5. 两套件全绿（起点 host 1831 / client 362）。

## 七、已确认（2026-12-13 23:2x）

1. 默认值：阈值 **30 分钟** · 接近 **80%** · 提醒间隔 **0（每次都显示）** —— **认可**；
2. 「删掉」= **`hiddenMembers` 逐个成员永久隐藏**（从名单删掉即恢复），不是「只删当前一条」—— **按此实现**；
3. 配置**每队一份**（`policy.teams[].alerting`）—— **确认**；
4. 除工具动词外，**必须在「会话工具」弹窗里能显式设置**（见 §四 的第 2 个入口）—— **新增要求，已并入**。

## 八、遗留的小决定（实现时按此，若不同意随时叫停）

- 谁能改：**该队任一现任成员**（不是只有协调者）—— 理由是这是「显示/提醒偏好」、可逆、非信任写；
  ★ **实现落地后的差异（待用户裁决，2026-12-14 00:0x）**：**写路由**按本条落地（任一现任成员 → 200），而**工具动词**沿用该工具既有的 `writerGate`（`policy.writer=coordinator` 时只有现任协调者能写）。同一份数据两个面权限不同 —— 要么把路由收紧到 writerGate，要么把工具面放宽到任一成员。**当前按两面各自的既有铁律实现，未擅自放宽 writerGate。**
- 写面留痕：每次保存往 `decisions.md` 追加**一行**（`alerting | <调用方> | <改前→改后>`），不弹确认框；
- 静态读数：`teams.alerting` 随载荷下发，客户端只渲染、不重算默认值。

1. 上面这张表（阈值 30 分钟 / 接近 80% / 默认每次显示）**认不认可**？
2. 「删掉」你要的是**逐个成员永久隐藏**（`hiddenMembers`），还是**只删当前这条提醒**（下一次静默再提醒）？我按前者设计（更彻底、可逆：从列表里删掉即恢复）。
3. 配置**按团队**存（每队一份）可以吗？还是你想全局一份？