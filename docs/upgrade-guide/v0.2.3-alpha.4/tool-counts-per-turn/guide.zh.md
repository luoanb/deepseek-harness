---
kind: upgrade-guide
description: 循环规则条件不再接受 toolResults，toolCalls 改为按当前轮计数，而不是整段会话累计。
---

# 规则的工具计数改为按轮，`toolResults` 被移除

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-loop-rules` 的规则条件只读取三个值：`turn`、`step`、`toolCalls`。`toolResults` 不再是条件字段；`toolCalls` 表示当前轮内已记录的 `tool/call` 事件数（`ctx.loopCounts.stateOf(session).toolCallsInTurn`），每次 `turn/start` 从 0 重新开始，而不是整段会话累计。

受影响：条件里使用 `toolResults`、或把 `toolCalls` 当作整段会话累计量的已保存 `loop-rules` 设置；仍包含 `toolResults` 的已导出规则文档。

`@deepseek-ai/dsh-loop-counts` 保留累计的 `toolCalls` 与 `toolResults`，新增 `toolCallsInTurn`，并把投影状态版本升到 2，使持久缓存重建。

## 迁移

1. 把 `toolResults` 条件换成 `toolCalls`；规则只需要工具工作量预算时也可以直接删掉该条件。
2. 按“本轮”重新理解 `toolCalls` 条件：`toolCalls >= 10` 现在指当前轮已调用 10 次。
3. 仍使用 `toolResults` 的已保存设置会在 profile 加载时被拒绝；请先修改再重启。
4. 含 `toolResults` 的已导出文档会在导入时被拒绝并指出规则与字段；新导出的文档仍为 `version: 1`。
