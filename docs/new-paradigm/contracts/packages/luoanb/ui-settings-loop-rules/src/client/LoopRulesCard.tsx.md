# 页面组件（`LoopRulesCard.tsx`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/LoopRulesCard.tsx`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：规则表、编辑器、试算预览、状态渲染与无障碍
>
> 下位产物：实现代码、样式模块与 `tests/card.client.spec.tsx`
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md) · [`ITR-20261212-003`](../../../../../../iterations/ITR-20261212-003-规则导入导出.md) · [设计说明](../../../../../../designs/规则配置页-设计简报.md)

## 文件定位

- 文件角色：React 视图组件，只读快照、只调用注入面。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`LoopRulesCard` 及内部的 `RuleRow`、`RuleEditor`、`ConditionRow`、`PreviewPanel`、`EmptyState`。
- 协作对象：`LoopRulesCardFace` 提供全部操作；`SettingsForm` 提供保存框架与只读/不可用提示。

## 作用

让使用者在一个页面里看清规则表、编辑选中规则，并在同一屏看到试算结果与最终注入文本；保存沿用共享设置表单的底部操作区。

## 职责边界

负责：

- 空表显示三条模板与新增空白规则。
- 列表行显示开关、id、条件摘要与判定文字；选中行进入编辑态。
- 编辑器显示 id、条件行与运算符提示、操作数右侧的计数取值范围（轮/步 ≥1，工具计数 ≥0）、注入提示词与字符数、删除规则（二次确认）。
- 预览标题与试算计数各带 ? 悬停说明（标题说明这是试算，计数说明起算值与含义）；正文显示命中条数、字符占用、注入文本与截断提示。
- 窄容器（≤679px）单栏切换，编辑态提供返回列表。
- 校验错误、保存中、已保存、加载与不可用状态的呈现；已保存结果用 `aria-live` 播报。
- 页面上方的工具条提供导出与导入入口，列表头只保留新增规则；空表同样可导入。导出弹窗逐条勾选规则、默认全选、提供全选开关与只读 JSON 文本区，通过共享剪贴板原语复制；导入弹窗提供粘贴文本区、覆盖/追加单选与逐条错误列表，成功后关闭并播报导入条数与改名数量。

不负责：

- 状态与校验计算；由控制器与 `preview.ts` 负责。
- 交换格式的序列化、解析与合并；由 `transfer.ts` 负责。
- 文案；由 `locales.ts` 负责。
- 设置读写；由控制器负责。

## 外部操作

`LoopRulesCard(props)` — `view: 'summary'` 返回一句描述；`view: 'page'` 返回完整页面。

## 依赖

- `@deepseek-ai/dsh-client-ui-primitives/client`：`Button`、`Switch`、`Tag`、`Modal`、`SettingsForm` 与图标。
- `@deepseek-ai/dsh-client-ui-slots/client` 的运行时与区域设置类型。
- `./controller.ts`、`./drafts.ts`、`./preview.ts`、`./locales.ts`、`./LoopRulesCard.module.css`。

## 变更影响

- 页面结构变化需要同步样式模块的容器查询断点与渲染测试。
- 使用 `SettingsForm` 意味着离开页面即丢弃未保存改动；若要改回确认式放弃，需同时改共享表单约定而不是在页面内私加。
