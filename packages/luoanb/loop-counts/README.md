---
description: "Per-Session counts of the loop granularity ladder's structural rungs (loopCounts), for maintainers and plugin authors choosing, mounting, or reading the loopCounts service."
kind: "package-reference"
---

# @deepseek-ai/dsh-loop-counts

English | [中文](README.zh.md)

## Summary

This package gives host plugins per-Session counts of the loop granularity ladder's structural rungs: turns opened, turns that entered a step, steps, tool calls, and tool results. The counts fold from the complete durable log, so resume and compaction do not change them. A policy that bounds turns, steps, or tool calls reads one value at its decision boundary instead of rescanning the log or keeping private counters. The figures stay on the host: the unit declares no client view and adds no model input.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin in a composition that also mounts the projection registry. It accepts no configuration.

```yaml
- name: '@deepseek-ai/dsh-session-store'
- name: '@deepseek-ai/dsh-session-data-persisted'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-loop-counts'
```

### When to choose it

Choose it when a plugin must decide from how much work a Session has already done — a turn budget, a step cap, or a tool-call threshold — and that decision must survive a resume. Skip it when the plugin needs only the positions the loop already publishes: `agent/pre-step` carries `turn` and `step`, and `ctx.agents.turnBoundaryOf(session)` reports the latest turn and step boundaries without any extra projection.

### What the counts mean

| Field | Counted event | Meaning |
|---|---|---|
| `turnStarts` | `turn/start` | Turns opened, including an empty or rejected turn |
| `productiveTurns` | first `step/start` of a turn | Turns that entered at least one step |
| `steps` | `step/start` | Steps entered |
| `toolCalls` | `tool/call` | Recorded tool calls |
| `toolResults` | `tool/result` | Recorded tool results |
| `toolCallsInTurn` | `tool/call` after the latest `turn/start` | Recorded tool calls in the open turn |

Two counting rules follow from the events themselves, not from this package. `toolCalls` includes the synthetic `tool/call` the loop writes for a model call that cancellation prevented from dispatching. `toolResults` includes the synthetic results a failed step writes for unanswered calls, so it can exceed `toolCalls`. Both fields count recorded events, not dispatched executions. `toolCallsInTurn` counts the same `tool/call` events but restarts at 0 on every `turn/start`, so a per-turn budget needs no subtraction.

### Read the counts at a decision boundary

Reads are synchronous and need no I/O. Take the Session from the payload and ask the service:

| Boundary | Session from | Typical use |
|---|---|---|
| `agent/pre-step` | `payload.agent.session` | step or tool-call cap before entering the step |
| `agent/request-error` | `payload.agent.session` | failure budget per turn |
| `agent/turn-stopping` | `payload.agent.session` | turn budget before the turn closes |
| `tools/pre-execute`, `tools/post-execute` | `exec.agent?.session` | per-call accounting |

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

`readerFor(session)` returns a bound reader for repeated reads during one activity. Counts include the currently open turn and step, because the counted boundary events are already committed when the next boundary runs.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the package realizes the behavior above; the observable contract is covered in [Use this package](#use-this-package).

### Design concept

The package registers one host-only projection unit and publishes one service. The unit declares no `wire` view, so the registry never derives a client value from it: nothing reaches a snapshot, a list summary, or a wire contract. Reads go through the retained registration handle, which the service keeps private.

`sessionStats` already counts turns and steps for clients, but its `turns` counts distinct turns that closed a step. A budget needs attempts, including the empty turn a rejection closes, so this unit declares its own key and its own two turn figures instead of changing a client-visible unit. `session-turn-outline` is the existing precedent for a second turn-level unit beside `sessionStats`.

### The fold

`loopCounts` folds five boundary events and returns the same state reference for everything else, so the change feed stays quiet. `lastProductiveTurn` is the only internal cursor: it makes the first entered step of a turn the single `productiveTurns` increment, so later steps in the same turn advance `steps` without advancing `productiveTurns`.

The state is plain JSON, so `dsh-session-projection-cache` can checkpoint it like any other registered unit. A checkpoint is a shortcut, never the source of truth: dropping it costs a full refold, and a `stateVersion` mismatch discards the row instead of migrating it.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `ctx.loopCounts` service, registration, synchronous reads |
| [`src/projection.ts`](src/projection.ts) | The `loopCounts` unit: key, state schema, fold, view |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Session projections subsystem](../../../docs/subsystems/session-projection.md) — the unit contract, drive semantics, and checkpoint rules.
- [Session subsystem](../../../docs/subsystems/session.md) — the durable log and every event this fold reads.
- [Core subsystem turn flow](../../../docs/architecture.md#turn-flow) — where each boundary event is appended.
- [Glossary: loop hierarchy](../../../docs/glossary.md#loop-hierarchy) — turn, step, round, and exchange.

-----

<a id="model-experience"></a>
## Model Experience

None, as the counts stay on the host and no event payload or prompt reads them.

#### KV Cache effect

None; the package adds no message, tool schema, or system-prompt section, so every request prefix is unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when these counts are the wrong input. They are current package constraints, not a task backlog.

- **Structural rungs only** — the ladder above turns is not counted here: a `round` belongs to a goal or Ralph policy that already owns its own counter, and `exchange` has no implementation.
- **Recorded events, not dispatches** — synthetic calls and recovery results move `toolCalls` and `toolResults`, so neither equals the number of tool bodies that ran.
- **Whole-log totals** — the counters never reset and have no per-turn view; a policy wanting "steps in this turn" combines them with the `turn`/`step` fields already in `agent/pre-step`.
- **Two turn figures** — `sessionStats.turns` and `productiveTurns` differ by definition; neither replaces the other.
- **No client view** — the unit declares no `wire`, so a UI that should display these counts needs a separate client-facing projection.
- **Checkpoint cost when cached** — mounting `dsh-session-projection-cache` stores one extra row per Session for this key.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
