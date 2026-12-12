# 规则模型与求值（`rules.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/loop-rules/src/rules.ts`
>
> 所属产品能力：循环前的模型输入注入
>
> 上位依据：《代码契约规则》、ITR-20261212-001
>
> 适用范围：条件模型、配置校验、规则选择与注入文本的拼接截断
>
> 下位产物：实现代码与 `tests/` 下的规则求值测试
>
> 变更依据：[`ITR-20261212-001-阶梯计数规则注入`](../../../../../iterations/ITR-20261212-001-阶梯计数规则注入.md) · [`ITR-20261212-004-工具计数按轮`](../../../../../iterations/ITR-20261212-004-工具计数按轮.md) · [`BIN-20261212-001-阶梯计数规则注入`](../../../../../inputs/BIN-20261212-001-阶梯计数规则注入.md) 输入 001–005 · [`BIN-20261212-005-工具计数按轮`](../../../../../inputs/BIN-20261212-005-工具计数按轮.md) 输入 001–002

## 文件定位

- 文件角色：纯函数模块，定义"能用什么条件、条件如何求值、命中后拼成什么"。
- 所属组件：本地新增（`@deepseek-ai/dsh-loop-rules`）。
- 核心对象：规则、条件、求值字段、渲染结果。
- 协作对象：`index.ts` 在加载期调用校验、在运行期调用求值；本文件不接触 `ctx`、不读写会话。

## 作用

把使用者在配置里写的条件翻译成一个确定的判断：给定这一轮的位置和累计计数，这条规则命不命中；再把命中的片段按顺序拼成一段不超上限的文本。它不做任何 I/O，同样的输入永远得到同样的输出。

## 职责边界

负责：

- 声明可配置字段与条件形式，并提供加载期校验。
- 对单条条件与一组条件求值。
- 按配置顺序挑选命中规则。
- 拼接命中片段，超限时截断并追加固定的省略说明。

不负责：

- 读取计数或轮次；由调用方传入。
- 决定是否注入、如何构造消息；由 `index.ts` 负责。
- 文案内容本身。
- 持久化与缓存。

## 外部操作

`resolveConfig(config: RulesInput) -> ResolvedConfig`

- 输入条件：`rules` 省略时为空表；`maxInjectionChars` 省略时为 4096。调用方传入的是普通数组，而不是运行期的可改快照持有者。
- 输出语义：返回校验后的规则表与限额；规则顺序与配置一致，`enabled` 缺省为真。
- 操作级错误：`TypeError`，消息以 `loop-rules:` 开头并指出具体规则；触发条件包括：规则 id 为空或重复、`when` 为空、文本为空、条件字段不在 `RuleField` 集合内、比较条件缺少整数 `value`、周期条件的 `divisor` 不是正整数或 `remainder` 不在 `[0, divisor)` 内、`maxInjectionChars` 不是不小于最小可渲染长度的安全整数。

`matches(condition: RuleCondition, values: RuleValues) -> boolean`

- 输入条件：条件已通过校验，`values` 为四个整数字段。
- 输出语义：比较条件按对应运算符比较；周期条件成立当且仅当 `values[field] % divisor === remainder`。

`selectRules(rules: readonly ResolvedRule[], values: RuleValues) -> ResolvedRule[]`

- 输出语义：按配置顺序返回"已启用且所有条件都成立"（条件之间为"与"）的规则；没有命中或全部停用时返回空数组。

`renderInjection(rules: readonly ResolvedRule[], maxChars: number) -> string`

- 输入条件：`rules` 非空，`maxChars` 通过校验。
- 输出语义：各片段用空行拼接；总长不超过 `maxChars` 时原样返回，超过时在限额内截断并追加固定的省略说明。

## 公共类型

`RuleField`：`turn`、`step`、`toolCalls`。

`RuleCondition`

- `field`：上面三个字段之一。
- `op`：`eq`、`neq`、`gt`、`gte`、`lt`、`lte`、`every`。
- `value`：比较条件的目标值，必须是安全整数。
- `divisor`：周期条件的除数，必须是正整数。
- `remainder`：周期条件的余数，缺省为 0。

`RuleConfig`：`id`（非空、表内唯一）、`enabled`（可省略，缺省为真）、`when`（非空条件表）、`text`（非空片段）。

`ConfigInput`：按 profile 行书写的配置，`rules` 与 `maxInjectionChars` 均可省略。

`Config`：运行期配置，`rules` 是可改快照持有者（由 schema 的 volatile 字段产生）。

`RulesInput`：校验入口接收的普通配置，`rules` 为只读数组。

`RuleValues`：`turn`、`step`、`toolCalls`，均为非负整数；`toolCalls` 为当前轮内已记录的工具调用数。

`ResolvedConfig`：`rules` 与 `maxInjectionChars`。

## 稳定错误

- `loop-rules: rule "<id>" ...`：规则级配置错误，具体后缀说明是哪一项不合法（`TypeError`）。
- `loop-rules: maxInjectionChars ...`：注入上限非法（`TypeError`）。

## 整体保证

- 纯函数：不读取时间、环境或全局状态，不抛运行期错误（校验错误只在 `resolveConfig` 抛出）。
- 确定性：同一组输入得到同一结果；规则顺序即输出顺序。
- 与"与"语义：一条规则的所有条件都成立才算命中。
- 无状态：求值不记忆任何历史，"是否重复"完全由条件表达；`field == n` 只在计数恰为 n 时命中，`field >= n` 一旦满足会持续命中。
- 长度有界：`renderInjection` 的结果长度不超过 `maxChars`，且截断时必然包含省略说明。
