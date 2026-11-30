# 前端执行器边界常量（`constants.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/constants.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：两个面共用的缩放、边长、限时、主题集合与失败词汇
>
> 下位产物：对应源文件及其类型检查结果
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：常量与失败词汇声明文件，不含投递、渲染或校验逻辑。
- 所属组件：前端执行器。
- 核心对象：默认缩放、缩放上限、边长上限、请求限时、主题集合与失败码。
- 协作对象：Host 入口、页面应答、mermaid 渲染器、栅格化器。

## 作用

把两侧共同遵守的数值边界与失败词汇集中在一处，使 Host 与页面的判断不可能各自漂移。

## 职责边界

负责：

- 声明默认缩放、缩放上限、边长上限、请求限时。
- 声明可请求的主题集合。
- 声明闭合的失败码集合与判定函数。

不负责：

- 参数校验、投递、限时执行、渲染与持久化（分别在其余文件）。
- 部署可配置项：这些数值是验收条件的一部分，不来自插件配置。

## 外部操作

`isRenderErrorCode(value: string) -> boolean`

- 输入条件：任意字符串。
- 输出语义：是否为已声明的失败码。
- 操作级错误：无。

## 公共类型

`RenderErrorCode`

- 取值：`frontend-unavailable`、`frontend-timeout`、`frontend-cancelled`、`program-invalid`、`mermaid-invalid`、`raster-failed`、`artifact-too-large`。

## 稳定错误

- 本文件不产生失败；它声明其他文件可以使用的失败码。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/types.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/types.ts.md
  type: data-reference
  required: true
  interaction: 应答的失败码类型取自本文件
- target_source: packages/client/frontend-executor/src/index.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/index.ts.md
  type: data-reference
  required: true
  interaction: Host 参数校验、限时与提示文本使用本文件的数值与失败码
- target_source: packages/client/frontend-executor/src/client/index.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/index.ts.md
  type: data-reference
  required: true
  interaction: 页面校验使用缩放上限与主题集合，失败应答使用失败码
```

## 整体保证

- 失败码集合闭合：新增失败必须追加新码，不复用旧码表达不同原因。
- 同一套数值同时约束 Host 参数校验与页面栅格化，两侧不会给出不同上限。
