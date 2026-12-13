---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-13-loop-rules-message-source

English | [中文](2026-12-13-loop-rules-message-source.zh.md)

## Summary

Adds the loop-rules message source kind to the Session message sources.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-13-loop-rules-message-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-session-auto-resume-source"
    after: "69ed9ae00c118e8da4686b39b5433ffc05321ced01c6f6b2f838d18c0c40b18d"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "856e5a37932fb1f4268c40eb0696ddcd31edfbc9ee143726b66fcbf28df991e0"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-session-auto-resume-source"
    after: "7bfdb1ec9e5e1058ff5f6df57dc626dc4ee54491bd6bda869aef191e878ae1e0"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-session-auto-resume-source"
    after: "bd50c8fc4310fdbbfe3f8a05d441181808fca6b90210f7af5cb2c7ba24103e2f"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid: no released record carries the new kind, and MessageSource is a merge-extensible union whose readers compare kind against the values they know and fall through unknown ones, so a build without the loop-rules package still renders such a record instead of failing. The writer version stays unchanged; rereading a session that contains the new kind with an older build is not supported, consistent with the repository's no-downgrade stance.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/luoanb/loop-rules: 25 tests passed, including plugin.spec.ts writing a message whose source kind is loop-rules. pnpm run gen-persistence-catalog then pnpm run verify-persistence-catalog: the catalog lists the loop-rules source kind.

<a id="dev-note"></a>
## Dev Note

None.
