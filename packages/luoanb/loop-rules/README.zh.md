---
description: "在调用模型的边界按循环计数选择提示词片段并注入（loop-rules），供维护者与插件作者配置片段何时到达模型。"
kind: "package-reference"
---

# @deepseek-ai/dsh-loop-rules

[English](README.md) | 中文

## 概述

本包在调用模型的边界，按会话的循环计数选择并注入配置好的提示词片段。一条规则由两部分组成：对三个取值的条件——当前轮次、即将发出的步骤、本轮内的工具调用——以及一段静态片段。每条命中的规则都会拼成一条带来源标识的消息，追加到该步的输入末尾，模型看得到，界面也能显示。求值不记忆历史：一直成立的条件会一直命中，精确值则只命中一次。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把它挂在它所读取的计数旁边。两行都需要：本插件依赖 `ctx.loopCounts`，缺少它时保持挂起。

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

### 条件能读什么

| 字段 | 含义 |
|---|---|
| `turn` | 当前已打开的轮次 |
| `step` | 该轮中即将发出的步骤 |
| `toolCalls` | 本轮内记录的工具调用；每开始新一轮都从 0 重新计数 |

三个值都是"即将调用模型那一刻"的位置或计数。`step` 数的是这次调用本身，所以 `step: 3` 对应本轮第三次调用，不会差一。`toolCalls` 在每轮开始时从 0 重新计数。

### 条件能表达什么

| 运算符 | 例子 | 命中时机 |
|---|---|---|
| `eq`、`neq` | `step eq 3` | 仅在取值相等的那些步骤 |
| `gt`、`gte` | `toolCalls gte 20` | 从该值起，每次都命中 |
| `lt`、`lte` | `turn lte 2` | 取值未超过上界时 |
| `every` | `toolCalls every 20` | 取值除以除数且余数匹配时 |

同一条规则内的条件之间是**与**。多条规则可以在同一步同时命中。

### 重复是条件，不是开关

没有 `once` 或 `per-turn` 之类的选项，是否重复完全由配置的条件决定：

| 意图 | 条件 |
|---|---|
| 只在第三次调用时一次 | `step eq 3` |
| 第 3 到第 5 次调用期间 | `step gte 3` 加上 `step lte 5` |
| 每二十次调用一次 | `toolCalls every 20` |
| 从此每次调用都命中 | `step gte 1` |

能这样写，是因为求值不记忆任何东西：每次调用前都重新计算同一个条件。

### 什么会到达模型

命中的片段按配置顺序用空行拼接，作为一条来源标识为 `loop-rules` 的用户消息追加到该步，并保留在会话日志里。拼接结果超过 `maxInjectionChars` 时会被截断，并在末尾追加固定说明 `[remaining rule text omitted by maxInjectionChars]`。被下游改写为空的第 1 步不会收到任何内容，因此规则本身无法凭空造出一次模型调用。

`enabled: false` 的规则留在表里但永不触发；省略该字段即视为启用。规则表是运行期可改的字段：在设置里修改后，下一次调用模型即生效，不需要重启；未通过校验的修改不会生效，上一版规则继续有效。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包只注册一个 `agent/pre-step` 监听器，别的都不做。下游决定进入后，它读取 `ctx.loopCounts.stateOf(agent.session)`，用载荷与计数组成三个取值，选出规则，然后带着一条额外消息返回决定。

两个选择由这个形状决定。监听器自身不持有状态，规则就不可能和日志漂移：它命中的依据，正好就是那一刻计数给出的值。字段用位置而不是累计总量，是因为人会想"第 3 步"，而那一刻的累计步数是少一个的。

`rules.ts` 保持纯函数：校验只在加载时跑一次，`matches`、`selectRules`、`renderInjection` 都是对值的普通函数，因此每个运算符无需会话即可测试。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [循环计数](../loop-counts/README.zh.md) —— 本插件读取的投影。
- [会话投影子系统](../../../docs/subsystems/session-projection.zh.md) —— 计数如何折叠与检查点。
- [术语表：循环层级](../../../docs/glossary.zh.md#loop-hierarchy) —— 轮次、步骤、回合与交换组。

-----

<a id="model-experience"></a>
## 模型体验

### 配置的规则片段

#### 模型看到什么

一条用户消息，按配置顺序携带命中的片段。消息来源是 `loop-rules`，每个片段各占一个具名条目，因此对话记录能把文字归到产生它的规则上。

#### Token 影响

恰好是配置的文字，受 `maxInjectionChars` 限制；没有规则命中的请求不增加任何内容。保留的历史会一直带着每个注入片段，直到压缩遮蔽它，所以频繁命中的规则会累积。

#### KV Cache 影响

只追加：消息跟在既有历史之后，不改变可复用的请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明何时不该用本插件。它们是当前的包约束，不是任务清单。

- **只支持静态片段** —— 没有占位符替换；片段无法报告选中它的那个计数。
- **只读三个值** —— 条件读不到工具名、失败、时间或其它事实。
- **没有独立冷却** —— 重复由条件表达，因此永远成立的条件会在每次调用时注入。
- **无法撤回** —— 已注入的片段会留在历史里直到压缩；规则变错也收不回来。
- **限制是整条的** —— `maxInjectionChars` 限制拼好的一条消息，而不是单条规则，所以一条过长的规则会挤掉后面的。
- **没有客户端视图** —— 插件不暴露投影；界面显示的是消息，不是规则状态。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>
