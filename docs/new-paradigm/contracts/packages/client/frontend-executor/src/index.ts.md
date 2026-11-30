# 前端执行器 Host 入口（`index.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/index.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：模型工具 `app_render` 的一次 mermaid 渲染执行及其与已连接页面之间的一次请求
>
> 下位产物：对应源文件、单元测试、真实浏览器 e2e 与契约一致性检查结果
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：Host 入口插件，注册模型可见工具，并完成一次"Host 请求 → 页面应答"的往返。
- 所属组件：前端执行器。
- 核心对象：一次 `app_render` 执行及其图片产物。
- 协作对象：转发事件装配、该 Agent 的 Owner 页面、附件服务。

## 作用

让模型把一段 mermaid 源码交给用户当前打开的 DSH 页面渲染，并把渲染出的 PNG 作为会话里的图片交回。

## 职责边界

负责：

- 注册与注销 `app_render`（经 `ctx.effect`），并按部署条件决定是否注册。
- 校验工具参数：源码非空、主题在允许集合内、缩放为 1–4 的整数、背景为 `#RRGGBB`。
- 向该 Agent 的 Owner 页面投递一次请求，按限时等待，并把调用方取消传播下去。
- 校验应答：结构合法、PNG 签名正确、字节与像素不超限。
- 把字节持久化为图片附件，并返回附件引用与真实尺寸。
- 把缺页面、超时、取消、非法程序、mermaid 语法错误、栅格化失败与超限映射为稳定错误码。

不负责：

- mermaid 渲染与 SVG 栅格化本身（页面侧文件）。
- 图规格或任何具体图示规格的编译（属于消费者，不在产品代码内）。
- 图片存储格式、界面展示与历史回放（附件与 UI 包）。
- 事件转发装配本身（转发清单与 gateway）。

## 外部操作

`app_render(input: RenderToolInput) -> RenderToolResult`

- 输入条件：`mermaid` 必须是非空图表源码；`theme` 缺省 `default`；`scale` 缺省 2；`background` 缺省透明。
- 输出语义：一张已持久化图片的引用及其像素尺寸、字节数与缩放；界面展示为一张图片加一行尺寸说明。
- 操作级错误：以本契约"稳定错误"的编码作为工具失败返回，且不产生图片。

`frontend-executor/request`（Host → 页面，waterfall）

- 每次执行发出一条；应答者是该 Agent 的 Owner 页面；无页面时以 `frontend-unavailable` 立即结束。
- 请求字段：`agent`、`requestId`、`program`、`scale`、可选 `background`，全部可无损 JSON 往返。
- 应答字段：`{ kind: 'rendered', png, width, height }` 或 `{ kind: 'failed', code, message }`。
- 页面拒绝、应答非法或限时内无应答时，本次执行必须以稳定错误码结束，不得挂起。
- 限时 20 秒；调用方取消与限时共用同一个生命周期，任一先到即以对应错误码结束。

## 公共类型

`RenderToolInput`

- `mermaid`：mermaid 图表源码文本，不含外围代码围栏。
- `theme`：可选的 `default`、`dark`、`forest`、`neutral`。
- `scale`：可选的 1–4 整数。
- `background`：可选的 `#RRGGBB`。

`RenderToolResult`

- `image.attachmentId`：已持久化的图片附件标识。
- `image.mediaType`：固定 `image/png`。
- `image.bytes`、`image.width`、`image.height`：持久化后的真实值。
- `scale`：本次实际使用的缩放。

## 稳定错误

- `frontend-unavailable`：没有可应答的 Owner 页面。
- `frontend-timeout`：限时内未收到应答。
- `frontend-cancelled`：本次执行被调用方取消。
- `program-invalid`：源码为空、程序类型不受支持、主题不在允许集合内、或缩放越界。
- `mermaid-invalid`：mermaid 无法解析或渲染该源码；消息带回 mermaid 给出的错误摘要。
- `raster-failed`：页面无法把渲染出的 SVG 栅格化。
- `artifact-too-large`：PNG 字节或像素超出部署上限。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/types.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/types.ts.md
  type: data-reference
  required: true
  interaction: 程序、请求、应答与错误码词汇
- target_source: packages/client/frontend-executor/src/constants.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/constants.ts.md
  type: data-reference
  required: true
  interaction: 参数边界、限时与错误码集合
- target_source: packages/api/remotes/src/remote-events.ts
  target_contract: 无（装配清单，不承担外部行为）
  type: asynchronous-event
  required: true
  interaction: frontend-executor/request 必须以 waterfall 模式加入转发清单
  failure: 未登记时请求无人应答，本次执行以 frontend-unavailable 结束
- target_source: packages/client/frontend-executor/src/client/index.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/index.ts.md
  type: asynchronous-event
  required: true
  interaction: 请求的应答方
  failure: 应答缺失、非法或超限时按 frontend-timeout、mermaid-invalid、raster-failed 或 artifact-too-large 结束
```

## 整体保证

- 一次执行最多产生一张图片，且图片在返回前已持久化；原始字节不进入会话日志。
- 应答先按 PNG 签名与 IHDR 声明的宽高复核；不是 PNG、声明尺寸超限或字节超限时拒绝，且不落盘。
- 执行身份不跨执行复用；晚到的应答属于已结束的执行，不得影响之后的执行。
- 取消传播到页面；取消后不再产生图片。
- 无页面时立即失败，不等待限时。
- 只有装配了 Client 传输的部署才注册本工具；headless 部署中该工具不出现。
