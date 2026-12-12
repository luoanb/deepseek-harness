# 页面字典（`locales.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/locales.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：页面全部用户可见文案
>
> 下位产物：实现代码与页面渲染测试
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md)

## 文件定位

- 文件角色：区域设置字典，`zh` 为键的单一来源，`en` 提供完整英文，其余语言继承英文并覆盖主要文案。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`LoopRulesLocaleKey` 与八套 `Record<LoopRulesLocaleKey, string>`。
- 协作对象：页面组件通过 `t()` 读取；`drafts.ts` 的错误码在本文件映射成文案。

## 作用

集中页面全部文案，使页面组件不含硬编码自然语言，并让新增语言只需补一份字典。

## 职责边界

负责：

- 声明并在每套字典中提供全部键；带参数的键使用 `{name}` 占位。
- 让错误码键（`err*`）与 `DraftErrorCode` 一一对应。
- 运算符触发语义用文字表达（一次／成立期间每次／每 N 次），不依赖颜色。

不负责：

- 逻辑与状态；由控制器与页面负责。
- 插件页标题与描述；那由宿主插件页与包元数据提供。

## 外部操作

`LoopRulesLocaleKey` — 页面 `PropsLocale<'settings.loopRules'>` 的键集合。

## 依赖

- 无运行时依赖。

## 变更影响

- 新增键必须同时补齐 `zh`、`en`，否则类型检查失败。
- 删除或重命名键会使页面渲染出未翻译文本或类型错误。
