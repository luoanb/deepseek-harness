# 智能体循环驱动器（`agent.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/core/agent-loop/src/agent.ts`
>
> 所属产品能力：智能体循环
>
> 上位依据：《代码契约规则》、ITR-20261208-004
>
> 适用范围：单个会话的 turn 与 step 推进、输入唤醒、取消、请求日志、失败恢复与助手流落账
>
> 下位产物：实现代码、`tests/` 下的循环、取消、拦截、请求与工具测试
>
> 变更依据：[`ITR-20261208-004-智能体循环契约现状整理`](../../../../../iterations/ITR-20261208-004-智能体循环契约现状整理.md) · [`BIN-20261208-004-智能体循环契约现状整理`](../../../../../inputs/BIN-20261208-004-智能体循环契约现状整理.md) 输入 001

## 文件定位

- 文件角色：`Agent` 的具体驱动实现，把会话日志推进为 turn 与 step。
- 所属组件：智能体循环。
- 核心对象：活动所有权（空闲、维护任务、turn 驱动）、turn 与 step 位置、请求头与请求上下文、助手流、工具批次、取消信号。
- 协作对象：`Session`、`ctx.systemPrompt`、`ctx.tools`、`ctx.llm`、`ctx.agents`、`AgentModel`、`ReactLoopInbox`、`RuntimeContextProjection`、`AssistantStreamAttempt`。

## 作用

一个会话的模型工作由它推进：有唤醒输入时打开 turn，逐个 step 组装提示、记录请求头、派生并冻结模型历史、流式取得回复、执行工具，直到没有待办；取消、失败、重试与未答工具调用的收尾都在 turn 边界内写入会话日志。

## 职责边界

负责：

- 维护活动所有权与 `agent/status`，同一时刻只允许一个 turn 驱动或维护任务。
- 接收 `send`、`followup`、`steer`、`inject`，按唤醒与中止状态选择队列边界。
- `cancel` 的队列清理与活动中止；`runMaintenance` 的准入；`whenIdle` 的静默等待。
- turn 与 step 的开启、结束及结束原因。
- `agent/pre-step`、`agent/request`、`agent/request-error`、`agent/turn-stopping` 的分派与决策应用。
- 记录 `request/header`、`request/context` 与工具增删的 `developer/message`。
- 助手流帧以及 `assistant/message`、`assistant/attempt` 的落账。
- 失败步骤的未答工具结果补记；请求与消息的冻结复用。

不负责：

- inbox 队列的持久化与折叠；由 `inbox.ts` 负责。
- 运行时上下文提醒文本；由 `runtime-context.ts` 负责。
- 工具并发、执行日志与结果记录；由 `dsh-tools` 负责。
- 适配器选择、默认值解析与重试策略；由 `dsh-llm` 负责。
- 会话持久化；由 `ctx.sessionData` 后端负责。

## 外部操作

`send(message: UserMessage, target: InboxTarget, wakeup: boolean) -> void`

- 输出语义：把消息插入指定待处理列表；`wakeup` 为真时启动或登记一次唤醒。活动已被中止时，唤醒消息改投下一 turn。

`followup(message) -> void`、`steer(message) -> void`、`inject(message) -> void`

- 输出语义：分别等价于投递到 `next-turn` 并唤醒、投递到 `next-step` 并唤醒、投递到 `next-step` 但不唤醒。

`cancel(cause: AgentCancelCause, options?: { keepInbox?: boolean }) -> void`

- 输出语义：除非 `keepInbox`，先清空待处理输入，再中止当前活动；空闲时仍清理队列，但不中止活动、不登记唤醒，因此不影响随后到达的输入。

`runMaintenance<T>(job: (signal: AbortSignal) => Promise<T>) -> Promise<T>`

- 输入条件：Agent 处于空闲阶段。
- 输出语义：同步占用空闲阶段后运行任务；期间公共状态仍为 `idle`，后到的唤醒输入留在队列中。
- 操作级错误：已有 turn 或维护任务时同步抛出。

`whenIdle() -> Promise<void>`

- 输出语义：在当前整体活动达到静默后兑现，并跟随被替换的后继活动。

`status: 'idle' | 'running'`

- 输出语义：仅当状态变化时发出 `agent/status`。

会话日志：`turn/start`、`step/start`、`system/message`、`user/message`、`request/header`、`request/context`、`assistant/message`、`assistant/attempt`、`developer/message`、`tool/result`、`step/end`、`turn/end`。

实时事件与扩展点：`agent/status`、`agent/error`、`agent/assistant-stream`；水瀑 `agent/pre-step`、`agent/request`、`agent/request-error`；串行 `agent/turn-stopping`。

## 公共类型

`AgentStatus`：`'idle' | 'running'`。

`CancelOptions`：`keepInbox` 保留排队与 steering 输入，仍中止活动 turn。

`PreStepDecision`：`{ kind: 'reject' }` 或 `{ kind: 'enter'; messages; startsRequestSeries? }`。

`TurnEndReason`：本文件写入 `completed`、`max-tokens`、`blocked`、`error`、`aborted`；`interrupted` 只由恢复路径写入，本文件不产生。

## 稳定错误

- `agent "<id>" already has active work`：非空闲时请求维护任务。
- `agent "<id>" has no provider/model: set AgentOptions.provider and AgentOptions.model or record a model selection`：step 准备时无法确定路由。
- `agent/request proposed "<provider>/<model>" after step preparation fixed "<provider>/<model>"; use agent.model.select() before step preparation`：请求钩子越权改路由。
- `agent/request proposed reasoning effort "..." after step preparation fixed "..."; use agent.model.select() before step preparation`：请求钩子越权改推理强度。
- `Step failed and its pending tool results could not be recorded`：补记未答工具结果失败，与原错误合并为 `AggregateError`。
- `Assistant stream failed and its durable settlement was rejected`：流失败且其落账也被拒绝，合并为 `AggregateError`。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/core/agent-loop/src/inbox.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/inbox.ts.md
  type: synchronous-call
  required: true
  interaction: 领取、归还、清空与插入待处理输入
  failure: 队列写入失败仍中止活动并把错误交给调用方
- target_source: packages/core/agent-loop/src/runtime-context.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/runtime-context.ts.md
  type: data-reference
  required: true
  interaction: 在 pre-step 回退与每次尝试中取得待准入的上下文快照
- target_source: packages/core/agent-loop/src/assistant-stream.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/assistant-stream.ts.md
  type: lifecycle
  required: true
  interaction: 为每次模型尝试发布帧并取得落账所需的内容块与流
  failure: 装配失败按流失败路径收尾
- target_source: packages/core/agent-loop/src/index.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/index.ts.md
  type: data-reference
  required: true
  interaction: 读取 agentLoop 服务当前的并行工具调用上限
```

## 整体保证

- 单活动：任一时刻至多一个 turn 驱动或维护任务拥有该 Agent；`runMaintenance` 在非空闲时同步拒绝。
- turn 边界：turn 在领取输入前以 `turn/start` 打开；已打开的 turn 一定会尝试以 `turn/end` 结束；每个已开始的 step 在 `step/end` 前完成失败收尾。
- 结束原因：pre-step 拒绝记为 `blocked`；首个 step 被改写为空时记为 `completed` 且不消耗模型请求；正常完成记为 `completed`；任一步触顶记为 `max-tokens`，后续正常完成不降级；失败记为 `error`（`LlmError` 保留原 failure，其余扁平为 `UNKNOWN`）；取消记为 `aborted`，只复制 cause 的 kind 与 reason 文本。
- 输入边界：turn 的首个 step 领取全部 `next-step` 与一条 `next-turn`，后续 step 只领取 `next-step`；因失败或取消结束且批次尚未开始时，批次在 `turn/end` 前归还队列（队列已被 `clear` 时除外）；pre-step 拒绝则按 claim 结算语义丢弃该批次；仅当 turn 即将结束且 `next-step` 已空时分派 `agent/turn-stopping`。
- 取消：loop 自建信号只由 `cancel` 中止；`keepInbox` 为假时先清空队列再中止；空闲时取消不武装后续工作；`disposed` 取消不登记唤醒。
- 请求准备：`agent/request` 只能调整控制参数，改变 provider、model 或推理强度会在准入前抛出；未注册适配器抛 `NO_ADAPTER` 时允许中间件接管，否则由 `prepareCall` 绑定适配器；适配器默认字段在下次提案前移除，使当前路由重新解析。
- 重试：只有 `agent/request-error` 返回 `{ kind: 'retry' }` 才以已提交历史重试；重试不重跑提示装配、`agent/pre-step` 或用户准入，但会重新记录压缩后的 system 重建。
- 请求日志：实例首个请求记 `request/header`（日志已有头时为 `resume`，否则 `initial`）；header 变化记 `change`；无变化但显式开启新系列或会话 surface 换代（压缩或替换）记 `series`；header 等价只看 config、tools 与适配器默认字段。`request/context` 仅在 provider、model、contextWindow 或 systemPromptUpdate 变化时记录。
- 请求冻结：每次请求的 header、消息对象与消息数组在构造时冻结；同一驱动只冻结尚未处理过的消息，并在后续请求中复用同一份消息身份；冻结不覆盖仍可中止的取消信号。
- 助手流：取消中断且已有可见内容时落 `assistant/message { interrupted: true }`，无可见内容时落 `assistant/attempt`；流失败落 `assistant/attempt`；两者都先落账再发布结束帧。
- 工具：只把该 step 捕获的 `ToolStep` 与模型调用批次交给 `ctx.tools.execute`；`additionalContexts` 进入 `next-step`；工具要求继续时在同一 turn 内进入下一个 step 再发请求；批次失败时先入队已产生的额外上下文再抛出。
- 失败恢复：失败 step 在结束前为每个未答调用补 `tool/result`（已记录调用为 `TOOL_OUTCOME_UNKNOWN`，未记录为 `TOOL_NOT_STARTED`），已提交结果不改写。
- 唤醒：活动中止后到达的唤醒输入归入下一 turn；维护或已中止活动上的唤醒被登记并在收敛时重放；`disposed` 不登记，拆除不等待模型 turn。
- `whenIdle` 跟随被替换的活动，直到连续观察到同一静默活动。
