# 循环粒度计数折叠单元（`projection.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/loop-counts/src/projection.ts`
>
> 所属产品能力：循环粒度计数
>
> 上位依据：《代码契约规则》、ITR-20261211-001
>
> 适用范围：`loopCounts` 投影单元的键、版本、折叠状态、日志事件映射与对外计数视图
>
> 下位产物：实现代码、`tests/projection.spec.ts` 中的折叠与检查点测试
>
> 变更依据：[`ITR-20261211-001-循环粒度计数`](../../../../../iterations/ITR-20261211-001-循环粒度计数.md) · [`ITR-20261212-004-工具计数按轮`](../../../../../iterations/ITR-20261212-004-工具计数按轮.md) · [`BIN-20261211-001-循环粒度计数`](../../../../../inputs/BIN-20261211-001-循环粒度计数.md) 输入 001–015 · [`BIN-20261212-005-工具计数按轮`](../../../../../inputs/BIN-20261212-005-工具计数按轮.md) 输入 001–002

## 文件定位

- 文件角色：一个纯折叠的会话投影定义模块，不含副作用。
- 所属组件：循环粒度计数（`@deepseek-ai/dsh-loop-counts`）。
- 核心对象：六项计数（五项累计 + 一项按轮）、判定"每轮首次步骤"的内部游标、状态与视图的校验 schema。
- 协作对象：`ctx.sessionProjections` 注册表驱动折叠；`ctx.loopCounts` 服务持有并读取结果；`session-projection-cache` 可选检查点。

## 作用

把每个会话已提交的日志折叠成循环粒度阶梯结构层的计数：开启过多少轮、其中多少轮真正进入了步骤、进入过多少步骤、记录过多少工具调用与工具结果，以及当前轮记录过多少工具调用。调用方读到的是一个纯 JSON 值，任何时刻都能由日志重算得到同一结果。

## 职责边界

负责：

- 声明投影键 `loopCounts`、状态版本与初始化状态。
- 定义每个计入事件如何推进计数，以及其他事件如何保持状态不变。
- 声明对外的六项计数视图，不暴露内部游标。

不负责：

- 注册、驱动与生命周期的持有；由 `index.ts` 负责。
- 计数的持久化；`session-projection-cache` 在挂载时自动检查点，本文件不写入任何存储。
- 由计数派生的任何策略或判断。
- 轮次以上的 `round` 与 `exchange` 粒度。

## 外部操作

`loopCountsProjectionDefinition`

- 输出语义：一个 `ProjectionDefinition` 形状的定义对象，键为 `loopCounts`，状态版本为 `2`，不声明 `wire`，因此只服务宿主侧读取。
- 折叠语义：对每个已提交事件返回新状态或同一状态引用；计入事件恰好推进一次，其他事件返回同一引用。

事件映射：

- `turn/start`：`turnStarts` 加一，`toolCallsInTurn` 归零。
- `step/start`：`steps` 加一；当该轮尚未计入 `productiveTurns` 时，`productiveTurns` 加一，随后把内部游标更新为该轮次号。
- `tool/call`：`toolCalls` 与 `toolCallsInTurn` 各加一。
- `tool/result`：`toolResults` 加一。
- 其余事件：状态不变。

操作级错误：无。本文件是纯函数，不抛出、不记录、不发起 I/O。

## 公共类型

`LoopCounts`

- `turnStarts`：非负整数，以 `turn/start` 计，含被 `agent/pre-step` 拒绝、被改写为空、以及开始即失败的轮次。
- `productiveTurns`：非负整数，至少进入过一个步骤的轮次；同一轮次的后续步骤不重复计入。
- `steps`：非负整数，以 `step/start` 计。
- `toolCalls`：非负整数，以 `tool/call` 计，含取消时为未分发调用补写的合成调用事件。
- `toolResults`：非负整数，以 `tool/result` 计，含失败步骤为未答调用补写的合成结果事件，因此可能大于 `toolCalls`。
- `toolCallsInTurn`：非负整数，以 `tool/call` 计，最近一次 `turn/start` 之后的事件；每次开始新一轮时归零。

## 稳定错误

无。本文件不产生稳定错误；键与版本冲突由投影注册表按自身契约拒绝。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/luoanb/loop-counts/src/index.ts
  target_contract: docs/new-paradigm/contracts/packages/luoanb/loop-counts/src/index.ts.md
  type: data-reference
  required: true
  interaction: 注册本文件导出的定义，并通过注册句柄读取折叠状态
```

## 整体保证

- 单调性：五项累计计数只增不减；`toolCallsInTurn` 只在 `turn/start` 归零，轮内单调递增。
- 可重算：对同一段日志前缀，从初始状态顺序折叠的结果与从任一检查点续折的结果相同。
- 引用稳定：不计入的事件返回同一状态引用，注册表的变更流因此不为它们发布新值。
- 口径一致：`turnStarts` 与 `productiveTurns` 都只由各自声明的单一事件推进，不存在第二条写入路径。
- 包含在途：计数包含当前已打开但尚未结束的轮次与步骤；读取时刻在事件提交之后，因此不存在"已发生但未计入"的窗口。
- 无客户端面：定义不含 `wire`，本键不会进入客户端快照、列表摘要或 wire 契约。
