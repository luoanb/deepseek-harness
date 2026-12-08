# 智能体循环插件入口与 Agent 工厂（`index.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/core/agent-loop/src/index.ts`
>
> 所属产品能力：智能体循环
>
> 上位依据：《代码契约规则》、ITR-20261208-004
>
> 适用范围：`dsh-agent-loop` 插件的服务入口，以及 Agent 的创建、恢复、接管、发布与拆除
>
> 下位产物：实现代码、`tests/` 下的创建、恢复、生命周期与拆除测试
>
> 变更依据：[`ITR-20261208-004-智能体循环契约现状整理`](../../../../../iterations/ITR-20261208-004-智能体循环契约现状整理.md) · [`BIN-20261208-004-智能体循环契约现状整理`](../../../../../inputs/BIN-20261208-004-智能体循环契约现状整理.md) 输入 001

## 文件定位

- 文件角色：`dsh-agent-loop` 的插件入口、`AgentLoop` 服务与 `AgentFactory` 实现。
- 所属组件：智能体循环（`@deepseek-ai/dsh-agent-loop`）。
- 核心对象：Agent 与会话的生命周期、声明式 agent 配置、launcher 身份覆盖、可回滚的创建与恢复事务、存活 Agent 的共享拆除。
- 协作对象：`ctx.agents`、`ctx.sessions`、`ctx.sessionData`、`ctx.sessionProjections`、`ctx.llm`、`ctx.systemPrompt`、`ReactLoopAgent`、`inboxProjectionDefinition`。

## 作用

让 profile 配置、`ctx.agents`、SDK 或 Host 用同一入口创建、恢复、fork 或接管 Agent，并把“获取会话数据 → 构造 Session → 执行 setup → 发布 → 逆序拆除”收敛为一个失败可回滚、取消可传播、卸载可等待的事务；插件卸载时，所有存活 Agent 与启动任务都达到静默后才释放资源。

## 职责边界

负责：

- 提供 `agentLoop` 服务，注册 `modelSelection` 与 `inbox` 两个会话投影，并把自身注册为 `AgentFactory`。
- 解析并校验 Config，应用 launcher 提供的会话身份，按配置启动声明式 Agent。
- 通过 `ctx.sessionData` 获取、创建或恢复 `SessionData`，构造 Session 与 `ReactLoopAgent`。
- 执行 setup 及其提交、进入 Agent 与会话注册表、串行通知 `agent/created`。
- 失败回滚、调用方与工厂取消、共享拆除、失败聚合，以及声明式启动失败上报。

不负责：

- turn 与 step 的模型请求、工具派发和事件分派；由 `agent.ts` 负责。
- 待处理输入的投影与 claim 结算；由 `inbox.ts` 负责。
- 会话持久化后端、Session 事件定义与投影注册表实现。

## 外部操作

`ctx.agentLoop`：服务名 `agentLoop`，注入 `agents`、`sessions`、`llm`、`tools`、`systemPrompt`、`sessionProjections`、`sessionData`。

`create(id: SessionId, options?: AgentOptions, meta?: { cwd?: string }) -> Promise<Agent>`

- 输入条件：插件仍活动；`options.maxTokens` 缺省或为正安全整数。
- 输出语义：在给定身份上创建并发布一个由本服务持有的 Agent；调用方不持有句柄。
- 操作级错误：配置冲突、注册冲突、setup 失败、取消；清理完成后才以原始错误拒绝。

`createAgent(ownerCtx: Context, options: CreateAgentOptions) -> Promise<AgentHandle>`

`createFromData(ownerCtx: Context, data: SessionData, options: CreateAgentFromDataOptions) -> Promise<AgentHandle>`

`resume(ownerCtx: Context, options: ResumeAgentOptions) -> Promise<AgentHandle>`

- 输入条件：`ownerCtx` 所属纤维处于活动状态；`resume` 还要求已挂载 `sessionPersistence`。
- 输出语义：返回的句柄只在调用方需要自行拆除时使用；`dispose()` 幂等地等到同一静默点。
- 操作级错误：`resume` 无持久化后端时明确报错；其余失败同 `create`。`createFromData` 在 `restore` 模式下、调用方信号未中止时先落盘恢复标记。

`agent-loop/config-start-failed` 事件 `{ sessionId, error }`

- 输出语义：声明式 agent 在发布前失败时发出一次瞬时通知；监听器抛错或拒绝只记日志，不影响其他 agent。
- 输入条件：工厂仍活动；由工厂拆除引起的启动失败不上报。

`configuredAgentIdentities` 上下文键（`CONFIGURED_AGENT_IDENTITIES_KEY`）

- 输入条件：launcher 在任何 Loader 条目挂载前用 `ctx.provide()` 设置。
- 输出语义：按配置 `id` 覆盖该条目的 `sessionId` 与 `resumeSessionId`；未命中的条目保留配置身份。

## 公共类型

`Config`

- `maxParallelToolCalls`：正整数，默认 10，可在运行时修改，`1` 表示串行。
- `agents[]`：`id`（必填）、`sessionId`、`resumeSessionId`（与 `sessionId` 互斥，空字符串等同于未设置）、`provider`、`model`、`reasoningEffort`、`maxTokens`、`cwd`。

`LauncherAgentIdentity`

- `id`：要创建或恢复的精确会话身份。
- `resume`：真表示恢复既有持久化历史，假表示按该身份首次创建。

`ConfiguredAgentIdentities`：以配置 `id` 为键的 `LauncherAgentIdentity` 只读映射。

其余输入类型 `AgentOptions`、`CreateAgentOptions`、`CreateAgentFromDataOptions`、`ResumeAgentOptions`、`AgentHandle` 与 `SessionData` 由 `dsh-agent`、`dsh-session-data` 定义，本文件只消费其既有语义。

## 稳定错误

- `agent "<id>": sessionId and resumeSessionId are mutually exclusive`：声明式条目同时给出两种身份。
- `agents "<first>" and "<id>" use duplicate exact session identity "<sessionId>"`：两个条目声明同一精确身份。
- `agent maxTokens must be a positive safe integer`：`maxTokens` 不是正安全整数（`TypeError`）。
- `cannot resume: session persistence is not configured (load a dsh-session-persistence backend)`：`resume` 找不到后端。
- `agent "<id>" creation aborted`：调用方信号在获取数据或初始化期间中止且其 reason 不是 `Error`；reason 本身是 `Error` 时直接抛出该错误。
- `agent "<id>" disposal failed` 与 `agent loop disposal failed`：拆除收集到失败，多个失败时为 `AggregateError`。
- `agent loop is not active`：工厂开始拆除后仍尝试创建或继续。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/core/agent-loop/src/agent.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/agent.ts.md
  type: lifecycle
  required: true
  interaction: 构造驱动、执行 setup、用 runMaintenance 限定发布与拆除、等待 whenIdle
  failure: 构造或拆除失败使初始化回滚，或并入拆除失败聚合
- target_source: packages/core/agent-loop/src/inbox.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/inbox.ts.md
  type: data-reference
  required: true
  interaction: 注册 inbox 投影并为每个会话取得 reader
  failure: 投影注册失败使服务加载失败
- target_source: packages/core/agent-loop/src/constants.ts
  target_contract: docs/new-paradigm/contracts/packages/core/agent-loop/src/constants.ts.md
  type: data-reference
  required: true
  interaction: Config 的默认并发上限取自共享常量
```

## 整体保证

- 同一身份在一个进程内不会出现两个已发布 Agent；重复发布由注册表拒绝，本文件不在冲突时静默复用。
- 发布顺序固定：未落盘事件写入会话 → 进入会话注册表并通知 → 恢复中断 claim → setup → setup 提交 → 进入 Agent 注册表 → 串行 `agent/created` 完成，之后才视为就绪。
- 初始化失败保留已写入的事件与排队输入（随后以 `keepInbox` 取消），不把失败批次回放成新一轮；已投递的创建通知会收到对应的拆除通知。
- 拆除逆序且幂等：停止驱动并等待静默 → 卸载 scope → flush 并关闭会话写路径 → 注销 Agent 与会话；并发所有者等待同一结果。
- 工厂拆除后不再接受新创建，并等待存活 Agent 与启动任务全部结束；失败被收集而不是吞掉。
- 声明式启动失败被包含在单个配置条目内：其他 agent 继续启动，失败经 `agent-loop/config-start-failed` 暴露。
- 声明式 agent 在按 `sessionId` 恢复或创建前，若同一身份仍占用注册表，先等待其 `agent/disposed` 与 `session/disposed` 完成；工厂开始拆除时放弃等待。
- `modelSelection` 与 `inbox` 投影在服务生命周期内可读，即使尚无任何 Agent 或全部 Agent 已卸载。
- 只有 `SessionPersistenceNotFoundError` 会触发“恢复失败后首次创建”；损坏、占用冲突和后端错误继续抛出，健康占用不会被静默替换。
