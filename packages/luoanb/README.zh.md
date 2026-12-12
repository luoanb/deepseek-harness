---
description: "放在官方包组之外的本地新增插件，供维护者核对本仓库在已发布引擎之上增加了什么。"
kind: "package-group"
---

# luoanb/ — 本地新增

[English](README.md) | 中文

## 概述

本组存放本仓库在已发布引擎之上新增的包。它们单独成组而不是放进官方分组，这样上游同步、代码评审和发布检查都能把我们的新增与官方能力区分开。成员刻意保持精简：目前只有一个包。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 提供什么 |
|---|---|
| [`loop-counts/`](loop-counts/README.zh.md) | 会话级的循环粒度阶梯结构层计数，宿主插件通过 `ctx.loopCounts` 读取 |
| [`loop-rules/`](loop-rules/README.zh.md) | 在调用模型的边界，按这些计数的规则命中情况注入配置好的提示词片段 |

-----

<a id="related-documentation"></a>
## 相关文档

- [会话投影子系统](../../docs/subsystems/session-projection.zh.md) —— 这些包所依赖的单元契约。
- [会话子系统](../../docs/subsystems/session.zh.md) —— 计数折叠所依据的持久日志。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
