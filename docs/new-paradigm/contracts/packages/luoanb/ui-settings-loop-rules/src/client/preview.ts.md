# 试算与预览（`preview.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/preview.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：试算计数、单规则判定、命中拼接与截断
>
> 下位产物：实现代码与 `tests/preview.spec.ts`
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md) · [设计说明](../../../../../../designs/规则配置页-设计简报.md)

## 文件定位

- 文件角色：纯函数模块，是宿主求值语义在客户端的本地副本。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`TrialCounts`、`RuleVerdict`、`TrialPreview`。
- 协作对象：页面用判定渲染行标签，用 `preview` 渲染注入文本。

## 作用

回答“在这组试算计数下，这张规则表会触发哪些规则、最终注入什么文本”。答案必须与宿主在同样规则、同样计数下的结果逐字一致，且不读取会话、不修改任何状态。

## 职责边界

负责：

- 定义试算计数与默认值（1/1/0/0）。
- 判定每条规则：停用、未完成、命中、未命中。
- 按书写顺序拼接命中片段，超上限时用与宿主相同的截断说明收尾。

不负责：

- 读取会话投影或计数；计数由页面传入。
- 配置校验与写入；由 `drafts.ts` 与控制器负责。
- 注入消息、产生会话事件。

## 外部操作

`verdictOf(rule, trial): RuleVerdict` — 停用优先于未完成，未完成优先于求值结果。

`preview(rules, trial, maxChars): TrialPreview` — 返回命中下标、文本、是否截断与字符数。

`verdicts(rules, trial): RuleVerdict[]` — 整表判定。

## 依赖

- `./drafts.ts` 的类型与字段、运算符合法集合。
- 常量 `TRUNCATION_NOTICE`、`DEFAULT_MAX_INJECTION_CHARS` 必须与宿主一致。

## 变更影响

- 宿主求值或截断规则变化时，本文件与 `tests/preview.spec.ts` 必须同步；两者不一致会让预览与实际注入产生偏差。
