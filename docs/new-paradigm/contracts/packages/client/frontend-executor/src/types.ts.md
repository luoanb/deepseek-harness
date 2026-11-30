# 前端执行器请求词汇（`types.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/types.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：Host 与页面之间 mermaid 渲染请求、应答与错误码的唯一词汇
>
> 下位产物：对应源文件及其类型检查结果
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：类型与事件声明文件，只声明代码形状和固定常量，不含投递或渲染逻辑。
- 所属组件：前端执行器。
- 核心对象：渲染程序、请求、应答与稳定错误码。
- 协作对象：Host 入口与页面应答两个插件文件。

## 作用

给 Host 与页面两侧提供同一套请求、应答和错误词汇，使两侧的类型无法各自漂移。

## 职责边界

负责：

- 声明渲染程序、请求、应答与错误码的类型。
- 声明 `frontend-executor/request` 事件签名，供 Host 侧 waterfall 与页面侧 `ctx.remote.$on` 共用。
- 声明缩放、主题、边长与字节上限等固定常量。

不负责：

- 参数校验、投递、限时、mermaid 渲染、栅格化与持久化（分别在另外四个文件）。

## 外部操作

无运行逻辑，只声明一个 Host 事件：

`'frontend-executor/request'(this: Scoped<Agent>, request: RenderRequest, next: () => Promise<RenderOutcome>) -> Promise<RenderOutcome>`

- 输入条件：`request.agent` 必须与事件载体是同一 Agent。
- 输出语义：返回 `rendered` 或 `failed` 结果；调用 `next()` 表示本页面不处理。
- 操作级错误：无；失败以结果里的错误码表达，不由本声明抛出。

## 公共类型

`RenderProgram`

- `kind`：固定 `mermaid`；新增程序类型只追加成员，不改既有成员。
- `source`：mermaid 图表源码文本，不含外围代码围栏。
- `theme`：可选 `default`、`dark`、`forest`、`neutral`；缺省 `default`。

`RenderRequest`

- `agent`：请求所属的 Agent。
- `requestId`：单次请求的身份，由 Host 生成。
- `program`：`RenderProgram`。
- `scale`：1–4 的整数。
- `background`：可选 `#RRGGBB`。

`RenderOutcome`

- `rendered`：`png`（base64）、`width`、`height`。
- `failed`：`code`、`message`。

## 稳定错误

- `frontend-unavailable`、`frontend-timeout`、`frontend-cancelled`、`program-invalid`、`mermaid-invalid`、`raster-failed`、`artifact-too-large`：含义由 Host 入口契约定义，本文件只声明其类型与常量。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/index.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/index.ts.md
  type: data-reference
  required: true
  interaction: 工具输入输出与请求投递使用本文件声明的类型
- target_source: packages/client/frontend-executor/src/client/index.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/index.ts.md
  type: data-reference
  required: true
  interaction: 页面应答读取请求并使用应答类型
```

## 整体保证

- 请求与应答字段一一对应，全部可无损 JSON 往返。
- 错误码集合闭合：新增失败必须以新码增补，不复用旧码表达不同原因。
- 本文件不含可执行渲染逻辑，因此单独变更不会改变输出图片。
