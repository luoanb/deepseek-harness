---
description: "面向维护者与插件作者的会话级循环粒度阶梯结构层计数（loopCounts），用于选择、挂载或读取 loopCounts 服务。"
kind: "package-reference"
---

# @deepseek-ai/dsh-loop-counts

[English](README.md) | 中文

## 概述

本包为宿主插件提供会话级的循环粒度阶梯结构层计数：开启的轮次、进入过步骤的轮次、步骤、工具调用与工具结果。计数折叠自完整的持久日志，因此恢复与压缩都不会改变它们。要限制轮次、步骤或工具调用的策略，只需在自己的决策边界读取一个值，不必重新扫描日志或自建计数器。这些数字留在宿主侧：单元不声明客户端视图，也不增加任何模型输入。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

同时挂载了投影注册表的组合即可挂载此插件。它不接受任何配置。

```yaml
- name: '@deepseek-ai/dsh-session-store'
- name: '@deepseek-ai/dsh-session-data-persisted'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-loop-counts'
```

### 何时选择本包

当插件必须依据会话已完成的工作量做决定——轮次预算、步骤上限或工具调用阈值——并且该决定必须在恢复后仍然成立时，选择本包。若插件只需要循环已经发布的位置，则跳过它：`agent/pre-step` 载荷自带 `turn` 与 `step`，`ctx.agents.turnBoundaryOf(session)` 无需额外投影即可报告最近的轮次与步骤边界。

### 各计数的含义

| 字段 | 计数事件 | 含义 |
|---|---|---|
| `turnStarts` | `turn/start` | 开启的轮次，含空轮与被拒绝的轮 |
| `productiveTurns` | 每轮的首次 `step/start` | 至少进入过一个步骤的轮次 |
| `steps` | `step/start` | 已进入的步骤 |
| `toolCalls` | `tool/call` | 已记录的工具调用 |
| `toolResults` | `tool/result` | 已记录的工具结果 |
| `toolCallsInTurn` | 最近一次 `turn/start` 之后的 `tool/call` | 当前轮内已记录的工具调用 |

两条计数规则来自事件本身，而不是本包。`toolCalls` 含取消时为模型调用补写的合成 `tool/call`。`toolResults` 含失败步骤为未答调用补写的合成结果，因此可能多于 `toolCalls`。两个字段统计的都是已记录事件，而不是已分发执行。`toolCallsInTurn` 统计同样的 `tool/call` 事件，但每次 `turn/start` 都从 0 重新开始，所以按轮预算不需要做减法。

### 在决策边界读取计数

读取是同步的，不需要 I/O。从载荷取到会话后向服务取值：

| 边界 | 会话来源 | 典型用途 |
|---|---|---|
| `agent/pre-step` | `payload.agent.session` | 进入步骤前的步骤或工具调用上限 |
| `agent/request-error` | `payload.agent.session` | 每轮失败预算 |
| `agent/turn-stopping` | `payload.agent.session` | 轮次关闭前的轮次预算 |
| `tools/pre-execute`、`tools/post-execute` | `exec.agent?.session` | 逐调用记账 |

```ts
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-loop-counts'

declare const ctx: Context
declare const agent: Agent
declare const payload: { agent: Agent }
declare const budget: number

const counts = ctx.loopCounts.stateOf(payload.agent.session)
if (counts.toolCalls >= budget) agent.cancel({ kind: 'hook', reason: 'tool-call budget' }, { keepInbox: true })
```

`readerFor(session)` 返回绑定该会话的读取函数，供一次活动内反复读取。计数包含当前已打开但尚未结束的轮次与步骤，因为下一个边界运行时，被计数的边界事件已经提交。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节解释本包如何实现上述行为；可观察契约已在[使用本包](#use-this-package)中完整说明。

### 设计理念

本包注册一个宿主侧投影单元并发布一个服务。单元不声明 `wire` 视图，因此注册表不会从中派生客户端值：没有任何计数进入快照、列表摘要或 wire 契约。读取经由保留的注册句柄，句柄由服务私有持有。

`sessionStats` 已为客户端统计轮次与步骤，但它的 `turns` 只数关闭过步骤的轮次。预算需要的是尝试次数，包括被拒绝关闭的空轮，因此本单元声明自己的键与自己的两个轮次数字，而不去改动客户端可见的单元。`session-turn-outline` 就是 `sessionStats` 旁第二个轮次级单元的既有先例。

### 折叠

`loopCounts` 只折叠五个边界事件，对其余事件返回同一状态引用，因此变更流保持安静。`lastProductiveTurn` 是唯一的内部游标：它使每轮首个进入的步骤成为 `productiveTurns` 的唯一增量，同一轮的后续步骤只推进 `steps` 而不推进 `productiveTurns`。

状态是纯 JSON，因此 `dsh-session-projection-cache` 可以像其他已注册单元一样为它做检查点。检查点只是捷径，永远不是真源：丢弃它的代价是一次完整重折，而 `stateVersion` 不匹配会丢弃该行而不是迁移它。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`ctx.loopCounts` 服务、注册、同步读取 |
| [`src/projection.ts`](src/projection.ts) | `loopCounts` 单元：键、状态 schema、折叠、视图 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [会话投影子系统](../../../docs/subsystems/session-projection.zh.md) —— 单元契约、驱动语义与检查点规则。
- [会话子系统](../../../docs/subsystems/session.zh.md) —— 持久日志以及本折叠读取的每个事件。
- [核心子系统轮次流程](../../../docs/architecture.zh.md#turn-flow) —— 每个边界事件的追加位置。
- [术语表：循环层级](../../../docs/glossary.zh.md#loop-hierarchy) —— 轮次、步骤、回合与交换组。

-----

<a id="model-experience"></a>
## 模型体验

没有，因为计数留在宿主侧，没有任何事件载荷或提示词读取它们。

#### KV Cache effect

没有；本包不增加消息、工具 schema 或系统提示词章节，因此每个请求前缀都保持不变。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明何时不该把这些计数当作输入。它们是当前的包约束，不是任务清单。

- **只覆盖结构层** —— 轮次以上的阶梯不在本包内：`round` 属于已自有计数器的 goal 或 Ralph 策略，`exchange` 尚无实现。
- **统计已记录事件，而非分发** —— 合成调用与恢复结果会移动 `toolCalls` 与 `toolResults`，所以两者都不等于实际运行的工具体数量。
- **全程累计** —— 计数器从不清零，也没有按轮视图；需要“本轮步骤数”的策略应把它与 `agent/pre-step` 已有的 `turn`/`step` 字段组合使用。
- **两个轮次数字** —— `sessionStats.turns` 与 `productiveTurns` 定义不同，任何一方都不能替代另一方。
- **没有客户端视图** —— 单元不声明 `wire`，因此要显示这些计数的界面需要另建面向客户端的投影。
- **启用缓存时有检查点成本** —— 挂载 `dsh-session-projection-cache` 会为该键在每个会话多存一行。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
