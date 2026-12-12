---
description: "Count-driven prompt-fragment injection at the model-call boundary (loop-rules), for maintainers and plugin authors configuring when a fragment reaches the model."
kind: "package-reference"
---

# @deepseek-ai/dsh-loop-rules

English | [中文](README.zh.md)

## Summary

This package injects configured prompt fragments at the model-call boundary, chosen by the session's loop counts. A rule pairs conditions over three values — the current turn, the step about to be sent, and the tool calls recorded in that turn — with a static fragment. Every matching rule is appended to that step's input as one source-attributed message, so the model sees it and the interface can show it. Evaluation is stateless: a condition that keeps holding keeps firing, and an exact value fires once.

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

Mount it beside the counts it reads. Both rows are needed: this plugin requires `ctx.loopCounts` and stays pending without it.

```yaml
- name: '@deepseek-ai/dsh-loop-counts'
- name: '@deepseek-ai/dsh-loop-rules'
  config:
    rules:
      - id: plan-first
        enabled: true
        when:
          - field: step
            op: eq
            value: 3
        text: Before continuing, restate the remaining plan in one line.
    maxInjectionChars: 4096
```

### What a condition can read

| Field | Meaning |
|---|---|
| `turn` | The turn currently open |
| `step` | The step about to be sent in that turn |
| `toolCalls` | Tool calls recorded in that turn; the count restarts at 0 on each turn |

All three are positions or counts at the moment the model is about to be called. `step` counts the call itself, so `step: 3` applies to the third call of the turn — it does not lag by one. `toolCalls` restarts at 0 when a new turn opens.

### What a condition can express

| Operator | Example | Fires |
|---|---|---|
| `eq`, `neq` | `step eq 3` | only where the value matches |
| `gt`, `gte` | `toolCalls gte 20` | from that value onward, every time |
| `lt`, `lte` | `turn lte 2` | while the value is below the bound |
| `every` | `toolCalls every 20` | whenever the value divides by the divisor with the given remainder |

Conditions in one rule are combined with **and**. Several rules may match the same step.

### Repetition is a condition, not a setting

There is no `once` or `per-turn` option. The configured condition decides:

| Intent | Condition |
|---|---|
| once, at the third call | `step eq 3` |
| during calls 3 through 5 | `step gte 3` plus `step lte 5` |
| every twentieth call | `toolCalls every 20` |
| on every call from here on | `step gte 1` |

This works because evaluation remembers nothing: the same condition is recomputed before every call.

### What reaches the model

Matching fragments are joined in configuration order with a blank line between them, appended to the step as one user message whose source is `loop-rules`, and kept in the session log. When the joined text exceeds `maxInjectionChars`, it is truncated and the fixed notice `[remaining rule text omitted by maxInjectionChars]` is appended. A first step that the downstream chain rewrote to empty receives nothing, so a rule cannot create a model call by itself.

A rule with `enabled: false` stays in the table but never fires; omit the field to enable it. The rule table is a live field: a Settings edit applies on the next model call without restarting, and an edit that fails validation leaves the previous rules in force.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The package registers one `agent/pre-step` listener and nothing else. After the downstream chain decides to enter, it reads `ctx.loopCounts.stateOf(agent.session)`, builds the three values from the payload and those counts, selects rules, and returns the decision with one extra message.

Two choices follow from that shape. The listener holds no state of its own, so a rule cannot drift from the log: what it fires on is exactly what the counts say at that moment. And the fields are positions rather than cumulative totals, because a user thinks "step 3", while the cumulative step count at that moment is one less.

`rules.ts` stays pure: validation runs once at load, and `matches`, `selectRules`, and `renderInjection` are plain functions over values, so every operator is testable without a session.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Loop counts](../loop-counts/README.md) — the projection this plugin reads.
- [Session projections subsystem](../../../docs/subsystems/session-projection.md) — how the counts are folded and checkpointed.
- [Glossary: loop hierarchy](../../../docs/glossary.md#loop-hierarchy) — turn, step, round, and exchange.

-----

<a id="model-experience"></a>
## Model Experience

### Configured rule fragments

#### What the model sees

One user-role message carrying the matched fragments in configuration order. The message source is `loop-rules` and each fragment is one named section, so the transcript attributes the text to the rule that produced it.

#### Token effect

Exactly the configured text, capped by `maxInjectionChars`; a query with no matching rule adds nothing. Retained history keeps every injected fragment until compaction shadows it, so a rule that fires often accumulates.

#### KV Cache effect

Append-only: the message follows the existing history and leaves the reusable request prefix unchanged.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the plugin is the wrong tool. They are current package constraints, not a task backlog.

- **Static fragments only** — no placeholder interpolation; a fragment cannot report the count that selected it.
- **Three values only** — conditions cannot read tool names, failures, time, or any other fact.
- **No separate cooldown** — repetition is expressed by the condition, so a condition that always holds injects on every call.
- **No retraction** — an injected fragment stays in history until compaction; a rule that becomes wrong cannot take it back.
- **Global bound** — `maxInjectionChars` limits the joined message, not each rule, so one long rule can crowd out the ones after it.
- **No client view** — the plugin exposes no projection; the interface shows the message, not a rule status.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
