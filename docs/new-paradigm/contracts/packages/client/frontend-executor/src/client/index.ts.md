# 前端执行器页面应答（`index.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/client/index.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：页面内对一条 mermaid 渲染请求的处理、应答与取消
>
> 下位产物：对应源文件、页面侧单元测试与真实浏览器 e2e
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：浏览器端插件，订阅 Host 转发的渲染请求并给出应答。
- 所属组件：前端执行器。
- 核心对象：一次被页面接受的 mermaid 渲染请求。
- 协作对象：转发事件通道、mermaid 渲染器、PNG 栅格化器、共享类型。

## 作用

在本页把 Host 提交的 mermaid 源码变成 PNG 字节并交回，让用户眼前的这一页成为 agent 的渲染器。

## 职责边界

负责：

- 订阅与退订 `frontend-executor/request`；订阅随插件生命周期清理。
- 接受可处理请求、拒绝不可处理请求（不认识的程序类型、非法主题或超出本页能力的尺寸）。
- 在请求存活期内编排"mermaid 渲染 → SVG 栅格化"，并把结果编码为应答。
- 把 mermaid 语法错误与栅格化失败分别映射为稳定错误码，而不是抛给通道。
- 请求被取消时停止后续工作，不再应答；渲染产生的临时节点与句柄随之释放。

不负责：

- 请求投递、限时与无页面判定（Host 侧）。
- mermaid 的加载、配置与 SVG 生成（由 mermaid 渲染器负责）。
- 持久化、展示与历史回放。

## 外部操作

`handleRequest(request: PageRenderRequest) -> RenderOutcome`

- 输入条件：`program.kind` 为 `mermaid`，`theme` 在允许集合内，`scale` 在允许范围内；否则直接返回 `program-invalid`。
- 输出语义：`rendered` 携带 base64 PNG 与像素尺寸；`failed` 携带错误码与可读原因。
- 操作级错误：本操作不抛错，全部失败以结果表达。

订阅语义：页面在插件存活期间应答转发请求；插件卸载后不再应答任何请求。

## 公共类型

`PageRenderRequest`、`RenderOutcome`：请求字段为 `signal`、`requestId`、`program`、`scale` 与可选 `background`；Host 侧的 `agent` 在传输时被投影为页面 Context，本文件不读取它。

## 稳定错误

- `program-invalid`：程序类型不受支持、主题非法、缩放越界，或栅格化输入不合法。
- `mermaid-invalid`：mermaid 渲染器无法解析或渲染该源码。
- `raster-failed`：栅格化器无法产出结果。
- `artifact-too-large`：本页产出的字节或像素超出上限。
- 其余错误码由 Host 侧产生，本文件不产生也不改写。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/client/mermaid.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/mermaid.ts.md
  type: synchronous-call
  required: true
  interaction: renderMermaid(program) 返回自包含 SVG 与视口尺寸，或以 mermaid-invalid 失败
  failure: 失败映射为 mermaid-invalid 并作为 failed 应答
- target_source: packages/client/frontend-executor/src/client/raster.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/raster.ts.md
  type: synchronous-call
  required: true
  interaction: rasterize(input) 返回字节与尺寸，或抛出带稳定码的失败
  failure: 失败映射为 program-invalid、raster-failed 或 artifact-too-large 并作为 failed 应答
- target_source: packages/client/frontend-executor/src/types.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/types.ts.md
  type: data-reference
  required: true
  interaction: 请求与应答类型、错误码常量
- target_source: packages/client/frontend-executor/src/constants.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/constants.ts.md
  type: data-reference
  required: true
  interaction: 缩放上限、主题集合与失败码
- target_source: packages/api/gateway/src/client/index.ts
  target_contract: 无（基础设施包，不纳入本机制契约树）
  type: asynchronous-event
  required: true
  interaction: ctx.remote.$on 提供转发请求与取消信号
  failure: 通道结束或取消时本次请求不再应答
```

## 整体保证

- 每个请求最多应答一次；取消后不再应答。
- 处理请求不修改页面可见结构，不发起网络请求，不执行源码之外的任何脚本。
- 应答里的 base64 只来自本页渲染的字节，不读取其他会话或用户的图片。
- 插件卸载后，未完成的请求不再产生任何应答；已创建的临时 DOM 节点全部移除。
