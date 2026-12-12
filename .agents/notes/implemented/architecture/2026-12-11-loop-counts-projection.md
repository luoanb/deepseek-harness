# Agent Note: Loop ladder counts as a host-only projection

Status: implemented

English | [中文](2026-12-11-loop-counts-projection.zh.md)

## Problem

A plugin that wants to bound turns, steps, or tool calls has no per-Session count to read. `sessionStats` reports turns and steps for clients, but no tool-call figure, and its `turns` counts only turns that closed a step, so it understates attempts. `turnBoundaryOf` reports positions, not totals. A policy that rescanned the log on every boundary would repeat work and still need its own recovery story after a resume.

## Decision

Sessions carry one host-only projection unit, `loopCounts`, folded from `turn/start`, `step/start`, `tool/call`, and `tool/result`, and published through the `ctx.loopCounts` service for synchronous reads.

The unit declares no `wire` view. The counts are decision input for host plugins, not a client read model, so keeping them off the wire keeps every client snapshot, list summary, and wire contract unchanged. `stateOf(session)` and `readerFor(session)` read through the retained registration handle, which the service keeps private.

The key is separate from `sessionStats` rather than an added field set. A new key leaves a client-visible unit's state version and view untouched, and `session-turn-outline` already establishes a second turn-level unit beside `sessionStats`. The cost is two turn figures with different meanings, documented in the package README.

Both turn figures exist because they answer different questions. `turnStarts` counts attempts, including a turn a rejection closes empty, which a budget needs. `productiveTurns` counts turns that entered a step, which matches how an operator reads progress. Counting the second at the first `step/start` of a turn keeps it on the same event as `steps` and needs only the `lastProductiveTurn` cursor.

`toolCalls` and `toolResults` count recorded events, not dispatched executions. The loop writes synthetic call and result events during cancellation and failed-step recovery, and separating those out would require inspecting tool content — a business judgment this generic unit must not make.

## Alternatives considered

- **Extend `sessionStats` with the missing fields.** Rejected: it changes a client-visible unit's state version and view, and mixes display semantics with policy semantics in one fold.
- **Keep counters in each consuming plugin.** Rejected: two consumers drift, and an in-memory counter cannot survive a resume without a second recovery path beside the projection registry.
- **Add durable session events for the counts.** Rejected: the counts are a pure function of events already in the log. A stored copy would become a second source of truth, and the project rule is that model-visible state needs events, not that every derived figure does.
- **Fold `round` and `exchange` too.** Rejected: `round` belongs to a goal or Ralph policy that owns its own counter, and `exchange` has no implementation to derive from.

## Consequences

- The counts replay exactly from the log after a resume, and `dsh-session-projection-cache` can checkpoint them without any configuration.
- Two turn figures with different definitions coexist; the README states both and neither replaces the other.
- A UI that should display these counts needs its own client-facing projection, because this unit has no view.
- The package mounts in no shipped bundle; it is registered as an optional product package until a policy consumes it.
