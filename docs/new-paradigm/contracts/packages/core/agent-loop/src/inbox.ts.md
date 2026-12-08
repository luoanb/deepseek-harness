# 智能体收件箱投影与命令面（`inbox.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/core/agent-loop/src/inbox.ts`
>
> 所属产品能力：智能体循环
>
> 上位依据：《代码契约规则》、ITR-20261208-004
>
> 适用范围：Agent 待处理输入的持久投影、splice 规范化、claim 结算与实时通知
>
> 下位产物：实现代码、`tests/` 下的 inbox 投影、拆分与结算测试
>
> 变更依据：[`ITR-20261208-004-智能体循环契约现状整理`](../../../../../iterations/ITR-20261208-004-智能体循环契约现状整理.md) · [`BIN-20261208-004-智能体循环契约现状整理`](../../../../../inputs/BIN-20261208-004-智能体循环契约现状整理.md) 输入 001

## 文件定位

- 文件角色：`inbox` 会话投影的定义，以及驱动使用的 `ReactLoopInbox` 命令面。
- 所属组件：智能体循环。
- 核心对象：`next-turn` 与 `next-step` 两条待处理消息队列，以及未开 step 的 claim（`pending`、`interrupted`）。
- 协作对象：`Session.append`、`ctx.sessionProjections`、`AgentEventDispatch`、`agent.ts` 的 turn 驱动。

## 作用

把 Agent 的待处理输入与 claim 结算保存为可重放的会话事件：每条变更只记一条规范化 splice，投影在提交返回前完成折叠，因此 Agent 重启、fork 或冷读都能还原同样的队列；领取、丢弃与插入同时发出实时通知，供界面和其他插件观察。

## 职责边界

负责：

- 定义 `inbox` 投影：队列、claim 与 wire 视图，`stateVersion` 为 3；注册由 `index.ts` 完成。
- 把 `agent/inbox/spliced`、`step/start`、`turn/end`、`session/end-seed` 折叠为当前状态。
- 提供领取、追加、前插、替换、删除、splice、清空、归还与恢复 claim 的命令。
- 规范化 splice 坐标并保证两条队列内消息身份唯一。
- 发出 `agent/inbox/claimed`、`agent/inbox/discarded`、`agent/inbox/inserted`。

不负责：

- 决定 turn 何时开始、结束或分派 `agent/turn-stopping`；由 `agent.ts` 负责。
- 生成消息内容、解析消息语义或渲染提醒文本。
- 定义 `agent/inbox/spliced` 等会话事件；由 `dsh-agent` 与 `dsh-session` 定义。

## 外部操作

`inbox` 投影 `apply(state, event) -> InboxProjectionState`

- 输入条件：`agent/inbox/spliced` 的 `start`、`removedCount` 必须落在目标队列边界内。
- 输出语义：splice 后若无删除，只更新队列；无 `outcome` 的删除把被删消息追加到 `claim.pending`；`outcome: 'canceled'` 的删除把消息移出两种 claim，除非同一 splice 又插回；`step/start` 清空 `claim.pending`；`turn/end` 仅在原因为 `interrupted` 时把 `claim.pending` 转为 `claim.interrupted`；`session/end-seed { inherited: true }` 清空两种 claim。

`nextTurn`、`nextStep`、`hasPending`（只读）

- 输出语义：直接读取当前投影的队列；`hasPending` 为任一队列非空。

`claim(target: InboxTarget, turn: number) -> UserMessage[]`

- 输入条件：`target` 为 `next-turn` 时同时消耗一条排队 prompt。
- 输出语义：返回本次边界领取的批次，即全部 `next-step`，`target` 为 `next-turn` 时再追加一条 `next-turn`；逐条发出 `agent/inbox/claimed`。

`append(target, message)`、`prepend(target, message)`

- 输出语义：在队尾追加或队首前插一条消息，并发出 inserted。

`replace(messageId, newMessage) -> boolean`、`remove(messageId) -> boolean`

- 输出语义：在两条队列中定位并原位替换或删除；消息已不在队列时返回 `false` 且不写事件。替换与删除都以 `canceled` 丢弃被移除的消息并发出 discarded，因此被替换的旧消息同时退出 claim。

`clear() -> void`

- 输出语义：先清 `next-step` 再清 `next-turn`，所有被删消息以 `canceled` 丢弃；此后本次 claim 的批次不再由 `returnClaims` 归还。

`returnClaims() -> void`、`restoreInterrupted() -> void`

- 输出语义：分别把 `claim.pending` 或 `claim.interrupted` 按原顺序前插回 `next-turn`，跳过已在队列中的身份，并发出 inserted。

`splice(target, start, deleteCount, inserted) -> UserMessage[]`

- 输出语义：按 `Array.prototype.splice` 的坐标语义应用变更并返回被删消息；实际无变化时不写事件。

## 公共类型

`InboxProjectionState`

- `queues`：`next-turn` 与 `next-step` 两条只读 `UserMessage[]`。
- `claim.pending`：已从队列移除、尚未被 step 或 turn 结算的消息。
- `claim.interrupted`：中断 turn 留下的、属于未开 step 的消息。

`InboxSplice`：`agent/inbox/spliced` 的数据，包含 `target`、`start`、可选 `removedCount`、`inserted` 与可选 `outcome: 'canceled'`。

## 稳定错误

- `message "<id>" is already pending`：插入后两条队列出现同一消息身份。
- `invalid persisted inbox splice at session seq <seq>`：持久化 splice 的坐标越界或非法，读取时明确失败而不是跳过。

## 整体保证

- 每次实际变更恰好追加一条 `agent/inbox/spliced`；投影在 `Session.append()` 返回前同步折叠，实时通知在提交之后发出。
- 两条队列内 `MessageId` 全局唯一；replace 与 append 都不能引入重复身份。
- 删除语义只有两种：普通删除无 `outcome`，进入 `claim.pending`；丢弃删除带 `canceled`，连同两种 claim 中的同一身份一起移除。
- claim 的批次顺序稳定：先 `next-step` 的全部消息，再一条 `next-turn`；归还时保持 claim 内顺序并跳过已排队消息。
- `turn/end` 只把未开 step 的批次保存为 `interrupted`；fork 的 `session/end-seed { inherited: true }` 不继承父会话未开 step 的 claim。
- splice 坐标按 `trunc`、负 `start` 与超界夹取规范化，与 `Array.prototype.splice` 一致；空操作不写事件。
- `clear()` 先清 `next-step` 再清 `next-turn`，与队列优先级一致。
- wire 视图即 `queues` 对象；只有队列变化时才替换该引用，仅 claim 变化时保持原引用，使订阅方按引用判断队列变更。
- 持久化 splice 非法时读取失败；投影不回退、不猜测、不静默丢弃非法事件。
