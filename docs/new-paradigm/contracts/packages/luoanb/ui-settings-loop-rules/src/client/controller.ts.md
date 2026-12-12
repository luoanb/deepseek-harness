# 页面状态控制器（`controller.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/controller.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：页面快照、编辑操作、校验时机、保存与放弃
>
> 下位产物：实现代码与 `tests/controller.spec.ts`
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md) · [`ITR-20261212-003`](../../../../../../iterations/ITR-20261212-003-规则导入导出.md) · [设计说明](../../../../../../designs/规则配置页-设计简报.md)

## 文件定位

- 文件角色：纯客户端状态机，持有页面快照与注入面。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`LoopRulesState`、`LoopRulesCardFace`、`LoopRulesCardController`。
- 协作对象：`drafts.ts` 负责解析与校验，`preview.ts` 负责试算，设置远端负责读写。

## 作用

把设置里的规则表变成可编辑草稿，记录每条规则的校验结果与试算计数，并在保存时整表写回宿主；任何时刻页面看到的状态都由这一个快照派生。

## 职责边界

负责：

- 读取 `ctx.remote.settings.describe()` 中的 `loop-rules` 命名空间与 `maxInjectionChars`。
- 维护草稿、选中项、脏标记、试算计数、校验码、保存中与已保存状态。
- 新增规则时生成表内唯一 id；模板种子由页面传入。
- 保存前用 `ruleIssues` 校验并在失败时选中首条错误、递增 `focus`；成功时携带读取 revision 调用 `mutate` 并接受返回视图。
- `discard` 回到最后一次接受的表。

不负责：

- 渲染、焦点与确认对话框；由页面组件负责。
- 求值与文本拼接；由 `preview.ts` 负责。
- 命名空间是否存在；由 `index.ts` 的 `whileServed` 负责。

## 外部操作

`load(): Promise<void>` — 失败时保留错误文本；命名空间缺失且无草稿时进入 `unavailable`。

`save(): Promise<void>` — 校验失败不写；写入失败保留草稿并暴露错误；成功则清脏、标记 `saved`。

`discard(): void` — 无改动时不动，避免无谓重渲染。

`inject(): LoopRulesCardFace` — 返回页面使用的全部操作；每次编辑重新计算 `issues` 与 `dirty`。

`exportText(indexes: readonly number[]): string` — 按升序去重取选中下标，序列化为版本化交换文档；越界下标忽略。

`importRules(text: string, mode: ImportMode): ImportOutcome` — 先经 `transfer.parseDocument` 整体校验；失败返回错误列表且不改草稿；成功按 `mergeRules` 暂存新表、重算 `issues`、更新 `dirty`、选中首条导入规则并清除 `saved`/`error`。成功结果含导入条数与冲突改名数。导入不写设置，保存仍走既有 `save`。

## 依赖

- `@deepseek-ai/dsh-api-remotes/client` 的 `SettingsNamespaceView` 类型。
- `@deepseek-ai/dsh-client-store`（快照存储）。
- `./drafts.ts`、`./preview.ts`、`./store.ts`、`./transfer.ts`。

## 变更影响

- `LoopRulesState` 变化需要同步页面与测试；`dirty` 决定保存按钮可用性。
- 保存语义是整表覆盖并带 revision；改成局部写入会改变并发冲突行为。
- 导入只暂存，不改变 `revision`；未保存导入与手工编辑一样在离开页面时丢弃。
