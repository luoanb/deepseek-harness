---
description: "Plugins page card for the loop-rules namespace: edit, order, trial, and save count-driven prompt rules from the Web UI."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-loop-rules

English | [中文](README.zh.md)

## Summary

This package adds the Step prompt injection page to the Web client's Plugins view for the `loop-rules` namespace. The page lists the configured rules with a per-rule trial verdict, edits one rule's conditions and prompt, previews the text those rules would inject at a chosen trial snapshot, and moves selected rules between deployments through a versioned copy/paste document. Starter templates fill an empty table; saving validates the whole table and writes it back through Settings, so rules take effect on the next model call. The page appears only while the Host serves the namespace, so a deployment without the rule plugin shows nothing.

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

Mount it in a Web composition beside the rule plugin; the Web app bundle already does so.

```yaml
- name: '@deepseek-ai/dsh-loop-counts'
- name: '@deepseek-ai/dsh-loop-rules'
- name: '@deepseek-ai/dsh-client-ui-settings-loop-rules'
```

### What the page edits

| Control | Effect |
|---|---|
| Rule table | Authored order, which is also injection order; each row shows its verdict at the trial counts |
| Enabled switch | Keeps a rule in the table while excluding it from selection |
| Move up / down | Reorders the selected rule from the editor header; the next save persists it |
| Conditions | Field, operator, and the operand the operator needs, with the count's range beside the operand and a sentence explaining when it fires |
| Prompt to inject | The text injected when the rule matches; its character count is shown |
| Trial counts | Turn, step, and the turn's tool calls the verdicts and the preview evaluate against |
| Preview | The fragment the table would inject at the trial counts, with the character bound and truncation note |
| Export | Opens a checkbox dialog and copies the selected rules as a versioned JSON document |
| Import | Pastes such a document and stages it, replacing the whole table or appending to it |
| Save | Writes the whole table with the revision it read |

An empty table offers three starter templates (opening contract, checkpoint every three steps, tool budget) and a blank rule. Saving validates first: an empty or duplicate id, empty text, a missing condition, or a non-integer operand is reported on the rule and nothing is written.

### Import and export

Both actions work on clipboard text; the page reads and writes no files.

**Export** opens a dialog with a checkbox per rule, all selected by default. The read-only text area shows the document that **Copy JSON** places on the clipboard:

```json
{
  "kind": "dsh-loop-rules",
  "version": 1,
  "rules": [
    { "id": "opening", "enabled": true, "when": [{ "field": "turn", "op": "eq", "value": 1 }], "text": "Restate the goal." }
  ]
}
```

`kind` separates the document from arbitrary JSON. `version` is `1`; import rejects any other value and names a newer version explicitly, so a document from a later deployment is never silently misread. Only the rule table travels; `maxInjectionChars` stays deployment-owned.

**Import** takes a pasted document and stages it; saving still applies it. **Replace all rules** makes the staged table exactly the imported one. **Append to current rules** keeps the current table and adds the imported rules; when an imported id is taken, the rule gains a `-2`, `-3` suffix and the dialog reports how many were renamed. A document that fails validation (not JSON, wrong `kind`, unknown version, empty table, or an invalid rule) stages nothing and lists the located failures.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The page reads `ctx.remote.settings.describe()`, picks the `loop-rules` namespace, and stages its `rules` array as editable drafts. Every edit republishes a snapshot with freshly computed validation codes; saving validates the drafts, serializes them back to the authored shape, and calls `mutate` with the revision it read, so a concurrent edit is refused instead of silently overwritten.

`preview.ts` evaluates the staged table against the trial counts with the same comparison, periodic, ordering, joining, and truncation rules as the Host plugin, and returns the exact text the Host would inject. The trial is local: it reads no Session, changes no configuration, and produces no session event, which keeps the answer deterministic and testable.

The namespace is the same one the Host rule plugin declares as a live field, so a saved table needs no restart: the plugin re-reads it before the next model call.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Loop rules](../loop-rules/README.md) — the plugin that consumes this table.
- [Loop counts](../loop-counts/README.md) — the projection the rules read.
- [Settings controller](../../api/settings-controller/README.md) — the describe/mutate surface this page uses.

-----

<a id="model-experience"></a>
## Model Experience

None, as the page only edits configuration through Settings and adds no model input of its own.

#### KV Cache effect

None; the package contributes no message, tool schema, or system-prompt section.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when the page is incomplete. They are current package constraints, not a task backlog.

- **The preview is a trial, not the live Session** — the page evaluates a snapshot the user chooses; reading the current session's counts would need a Session binding the Plugins view does not have.
- **Whole-table saves** — every save rewrites the complete `rules` array, so concurrent editors are refused rather than merged.
- **Leaving the page discards staged edits** — the page follows the shared settings-form convention and offers no separate discard control or confirmation.
- **No undo** — a saved delete is final; deleting before saving only drops the staged rule.
- **No drag ordering** — rules move one position at a time with buttons.
- **Empty rules are inert** — the Host plugin ships with no rules, so the page starts empty.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
