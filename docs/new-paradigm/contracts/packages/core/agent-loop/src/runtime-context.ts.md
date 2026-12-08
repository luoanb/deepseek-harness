# 运行时上下文快照投影（`runtime-context.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/core/agent-loop/src/runtime-context.ts`
>
> 所属产品能力：智能体循环
>
> 上位依据：《代码契约规则》、ITR-20261208-004
>
> 适用范围：运行时上下文快照的恢复、变化判定、提醒文本与来源标记
>
> 下位产物：实现代码、`tests/runtime-context.spec.ts`
>
> 变更依据：[`ITR-20261208-004-智能体循环契约现状整理`](../../../../../iterations/ITR-20261208-004-智能体循环契约现状整理.md) · [`BIN-20261208-004-智能体循环契约现状整理`](../../../../../inputs/BIN-20261208-004-智能体循环契约现状整理.md) 输入 001

## 文件定位

- 文件角色：驱动侧的运行时上下文快照投影，维护“最近保留快照”的可恢复状态。
- 所属组件：智能体循环。
- 核心对象：已提交的运行时上下文消息、其结构化 `sections`、系统提醒文本。
- 协作对象：`Session` 事件流、`createUserMessage`、`dsh-system-prompt` 的上下文章节来源、`agent.ts` 的准入流程。

## 作用

把当前运行时上下文作为一条可替换的系统提醒交给模型：内容未变化时不重复发送，变化时生成带“替换旧版本”措辞的新快照，上下文清空时发出明确的失效提示；同时从会话日志恢复最近快照，使压缩、分叉与重启后不会把旧快照误当成当前状态。

## 职责边界

负责：

- 构造时从会话日志恢复最近保留的快照，并只在 surface 仍包含该节点时采用。
- 跟随本会话的 `session/event`：新快照更新保留值，替换 surface 覆盖该节点时清除。
- 按 `sections` 的变化决定是否提出新消息，并生成首次、替换与清空三种文本。
- 转义正文中会提前闭合 `<system-reminder>` 的结束标签。
- 为 `runtime-context` 消息来源登记 `MessageSourceMap` 类型。

不负责：

- 收集、排序或格式化上下文内容；由 `dsh-system-prompt` 负责。
- 把候选消息写入会话；由 `agent.ts` 在准入后调用 `Session.append`。
- 判断何时需要刷新运行时事实；由 step 准备流程负责。

## 外部操作

`new RuntimeContextProjection(ctx: Context, session: Session)`

- 输出语义：完成一次恢复扫描并订阅该会话事件；恢复结果区分“从未出现过快照”与“出现过但已无保留”，用于选择首次或替换措辞。

`project(sections: readonly ContextSnapshotSection[]) -> UserMessage | undefined`

- 输入条件：`sections` 是本次装配得到的具名贡献，顺序即渲染顺序。
- 输出语义：需要更新时返回一条 `source.kind` 为 `runtime-context`、`form` 为 `snapshot` 的用户消息；无需更新时返回 `undefined`。
- 操作级错误：无；生成失败不会修改已提交状态。

## 公共类型

`RuntimeContextProjection`：本文件的导出类。

`MessageSourceMap['runtime-context']`：`{ kind: 'runtime-context' } & ContextFormed`，记录 `form` 与原始 `sections`，供恢复与比较使用。

## 稳定错误

- 本文件不定义自有错误码，也不抛出面向调用方的稳定错误。

## 整体保证

- 与保留快照相同的 `sections`（按 JSON 深度相等）不产生新消息；比较只针对结构化 `sections`，不比较措辞。
- 从未出现过快照且本次 `sections` 为空时不产生消息；其余情况下本次为空时生成“不再适用”的清空提示，覆盖保留快照已被压缩或替换清除的情形。
- 首次快照使用首次介绍语；之后的快照声明替换早先版本，包括压缩摘要中保留的版本。
- 正文中的 `<system-reminder>` 结束标签被转义，大小写与标签内空白变体同样处理；记录的 `sections` 保留原文，不被转义。
- 候选消息在提交前不推进状态；只有观察到本会话的 `session/event` 才更新保留值，因此被拒绝或取消的提案不会漏掉更新，也不会重复提交。
- 恢复只采用最新一条仍位于 surface 的运行时上下文消息；被替换 surface 覆盖的快照被清除，不继续作为比较基线。
- 监听只响应本会话的事件；其他会话的同名消息不影响本投影。
