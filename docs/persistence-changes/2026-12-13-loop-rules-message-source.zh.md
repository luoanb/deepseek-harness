---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-13-loop-rules-message-source

[English](2026-12-13-loop-rules-message-source.md) | 中文

## 概述

为 Session 消息来源新增 loop-rules 来源类型。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有记录仍然有效：已发布记录中没有该新类型；MessageSource 是可合并扩展的联合类型，读取方拿 kind 与已知取值比较、对未知取值落空处理，因此未安装 loop-rules 包的构建仍能渲染这类记录而不会失败。写入版本保持不变；用旧构建重读含该新类型的会话不再受支持，与本仓库不承诺降级支持的口径一致。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/luoanb/loop-rules：25 个测试通过，其中 plugin.spec.ts 写入了一条来源类型为 loop-rules 的消息。pnpm run gen-persistence-catalog 后执行 pnpm run verify-persistence-catalog：目录已列出 loop-rules 来源类型。

<a id="dev-note"></a>
## 开发备注

无。
