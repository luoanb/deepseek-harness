---
kind: upgrade-guide
description: Loop-rule conditions drop toolResults, and toolCalls now counts the open turn instead of the whole Session.
---

# Rule tool counts are per turn, and `toolResults` is removed

English | [中文](guide.zh.md)

## Change

In `@deepseek-ai/dsh-loop-rules`, rule conditions read three values: `turn`, `step`, and `toolCalls`. `toolResults` is no longer a condition field, and `toolCalls` is the number of `tool/call` events recorded in the open turn (`ctx.loopCounts.stateOf(session).toolCallsInTurn`), restarting at 0 on every `turn/start` instead of accumulating across the Session.

Affected: saved `loop-rules` settings whose conditions use `toolResults`, or read `toolCalls` as a whole-Session total; exported rule documents that still contain `toolResults`.

`@deepseek-ai/dsh-loop-counts` keeps cumulative `toolCalls` and `toolResults`, adds `toolCallsInTurn`, and raises its projection state version to 2 so persisted caches rebuild.

## Migration

1. Replace a `toolResults` condition with `toolCalls`, or remove it when the rule only needs a tool-work budget.
2. Re-read `toolCalls` conditions as per-turn counts: `toolCalls >= 10` now means ten calls in the current turn.
3. A saved setting that still uses `toolResults` is rejected when the profile loads; update it before restarting.
4. An exported document with `toolResults` is rejected by Import and names the rule and field; new exports keep `version: 1`.
