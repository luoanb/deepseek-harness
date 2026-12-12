---
description: "Local additions kept outside the official package groups, for maintainers reviewing what this repository adds to the shipped harness."
kind: "package-group"
---

# luoanb/ — local additions

English | [中文](README.zh.md)

## Summary

This group holds packages this repository adds on top of the shipped harness. They sit in their own directory rather than inside an official group, so an upstream sync, a reviewer, and a release check can all tell our additions apart from official capabilities. Membership is deliberately small: one package today.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | What it provides |
|---|---|
| [`loop-counts/`](loop-counts/README.md) | Per-Session counts of the loop granularity ladder's structural rungs, read by host plugins through `ctx.loopCounts` |
| [`loop-rules/`](loop-rules/README.md) | Configured prompt fragments injected at the model-call boundary when a rule over those counts matches |

-----

<a id="related-documentation"></a>
## Related documentation

- [Session projections subsystem](../../docs/subsystems/session-projection.md) — the unit contract these packages build on.
- [Session subsystem](../../docs/subsystems/session.md) — the durable log the counts fold from.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
