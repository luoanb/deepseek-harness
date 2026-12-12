# 规则草稿与校验（`drafts.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/drafts.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：线格式解析、可编辑草稿、校验码与回写序列化
>
> 下位产物：实现代码与 `tests/drafts.spec.ts`
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md)

## 文件定位

- 文件角色：纯数据模块，无 React、无 Context、无 I/O。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`RuleDraft`、`ConditionDraft`、`DraftErrorCode`。
- 协作对象：控制器用它解析与校验，`preview.ts` 用它声明的字段与运算符。

## 作用

在宿主线格式与页面草稿之间往返：把数字操作数变成可编辑文本（避免输入过程被破坏），校验时给出与文案无关的错误码，保存时再还原成宿主接受的安全整数。

## 职责边界

负责：

- `parseRules`：宽容解析缺失字段，缺条件时补一条默认比较。
- `ruleIssues` / `firstError`：按书写顺序给出每条规则的首个错误码，id 重复按先出现者判定。
- `serializeRules`：写回 `{ id, enabled, when, text }`，id 去空白、操作数转整数。
- `summarizeRule`：列表一行摘要。

不负责：

- 错误文案（由 `locales.ts` 的 `err*` 键提供）。
- 宿主加载期校验；那由宿主插件 `resolveConfig` 负责并保持 fail loud。
- 试算判定。

## 外部操作

`parseRules(value: unknown): RuleDraft[]` — 不可用值返回空表。

`ruleIssues(rules: readonly RuleDraft[]): (DraftErrorCode | null)[]` — 每规则一个码，`null` 表示可保存。

`serializeRules(rules: readonly RuleDraft[]): JsonValue[]` — 调用方须先通过校验。

## 依赖

- `@deepseek-ai/dsh-util-values` 的 `JsonValue` 类型。

## 变更影响

- 校验码集合与 `locales.ts` 的 `err*` 一一对应；新增码必须同时补文案。
- 序列化形状必须与宿主 `ConfigInput` 一致，否则保存会被宿主拒绝。
