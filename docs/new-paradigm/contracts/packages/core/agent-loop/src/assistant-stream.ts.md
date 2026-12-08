# 模型尝试流式装配（`assistant-stream.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/core/agent-loop/src/assistant-stream.ts`
>
> 所属产品能力：智能体循环
>
> 上位依据：《代码契约规则》、ITR-20261208-004
>
> 适用范围：单次模型尝试的紧凑流、内容块与实时帧的同步装配及结算
>
> 下位产物：实现代码、`tests/` 下的流装配、中断与落账测试
>
> 变更依据：[`ITR-20261208-004-智能体循环契约现状整理`](../../../../../iterations/ITR-20261208-004-智能体循环契约现状整理.md) · [`BIN-20261208-004-智能体循环契约现状整理`](../../../../../inputs/BIN-20261208-004-智能体循环契约现状整理.md) 输入 001

## 文件定位

- 文件角色：一次模型尝试的流式状态机，同时服务持久化与实时展示。
- 所属组件：智能体循环。
- 核心对象：带时间戳的 chunk 流、可持久化的紧凑记录、完成或中断的内容块、有序的进程内帧。
- 协作对象：`AssistantStreamAccumulator`、`BlockAssembler`、`agent.ts` 的 step 循环、`agent/assistant-stream` 监听者。

## 作用

把模型返回的一次流折叠成三份一致结果：可直接写入 `assistant/message` 或 `assistant/attempt` 的紧凑流、供消息组装的内容块、以及发给界面的有序帧；落账成功后关闭该尝试，落账失败时以放弃帧收尾并把错误交回调用方。

## 职责边界

负责：

- 为一次尝试分配生命周期内唯一的尝试标识，并按帧分配递增 revision。
- 为每个 chunk 打一次时间戳，同时推进持久化累积器与内容块装配器。
- 发布 `start`、`chunk`、`end` 三类帧；终帧区分已提交与已放弃。
- 提供落账所需的紧凑流、内容块、可见中断前缀、用量、结束原因与重放状态。

不负责：

- 决定何时重试、何时写 `assistant/message` 或 `assistant/attempt`；由 `agent.ts` 负责。
- 会话事件的持久化与序列号分配；由调用方的 `Session.append` 负责。
- 帧的消费、渲染或跨进程传输。

## 外部操作

`new AssistantStreamAttempt(sessionId, attempt, nextRevision, turn, step, emit)`

- 输入条件：`attempt` 在所属 Agent 生命周期内单调递增；`emit` 接收本尝试的全部帧。
- 输出语义：构造出尚未开始的尝试，`attemptId` 为 `"<sessionId>:<attempt>"`。

`start() -> void`

- 输出语义：发布 `start` 帧，携带尝试标识、revision、turn 与 step。

`push(chunk: StreamChunk) -> void`

- 输入条件：已发布 `start`。
- 输出语义：为该 chunk 记录一次时间戳，推进持久化流与内容块，然后发布 `chunk` 帧，`index` 从 0 连续递增。

`settle(eventType: 'assistant/message' | 'assistant/attempt', append: () => SessionSeq) -> void`

- 输入条件：尝试尚未结束。
- 输出语义：先同步执行落账并取得序列号，再发布 `outcome.kind` 为 `committed` 的终帧。
- 操作级错误：落账抛出时先发布 `abandoned` 终帧，再把原错误抛回调用方。

`abandon() -> void`

- 输出语义：不落账，直接发布 `abandoned` 终帧；用于流失败或装配无法继续。

`ended: boolean`

- 输出语义：终帧发出后为真；调用方据此避免二次结算。

`stream`、`blocks()`、`interruptedBlocks()`、`usage`、`finish`、`replayState`

- 输出语义：分别返回同一批 chunk 的紧凑流快照、完整内容块、可安全展示的中断前缀、最新用量、结束原因与重放状态。

## 公共类型

`AssistantStreamAttempt`：本文件的唯一导出类。

`AssistantStreamFrame`：`start`（尝试标识、revision、turn、step）、`chunk`（尝试标识、revision、从 0 连续的 index、时间戳与 chunk）、`end`（尝试标识、revision、chunk 数量、`committed` 或 `abandoned` 结果）。

## 稳定错误

- 本文件不定义自有错误码；`settle` 的落账错误原样抛回，调用方负责归入步骤失败或 `AggregateError`。

## 整体保证

- 一次正常尝试的帧序列为 `start`、若干 `chunk`、一个 `end`；`ended` 在终帧发出后为真，调用方据此保证不重复结算。
- `revision` 由调用方分配且逐帧递增；chunk 帧的 `index` 从 0 连续，终帧的 `index` 等于该尝试已发布的 chunk 数量。
- 同一个 chunk 只调用一次 `Date.now()`；实时帧与持久化紧凑流引用同一份带时间戳的记录，因此重放时间与直播时间一致。
- `settle` 只有在落账返回后才发布 `committed`，终帧携带该事件的序列号与事件类型；落账失败不会留下“已提交”帧。
- 中断后的可见内容只保留文本块与推理块，并与完整内容块来自同一装配器；未完成的工具调用块不进入中断消息。
- 当流缺少显式结束原因时，`finish` 返回默认的停止原因，而不是留空。
