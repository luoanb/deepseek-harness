# SVG 栅格化器（`client/raster.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/client/raster.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：把 mermaid 渲染出的自包含 SVG 按缩放与背景栅格化为 PNG 字节
>
> 下位产物：对应源文件、单测与真实浏览器 e2e
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：浏览器端的纯栅格化模块，输入 SVG 文本，输出图片字节。
- 所属组件：前端执行器。
- 核心对象：一次栅格化任务的输入 SVG 与输出 PNG。
- 协作对象：页面应答插件、mermaid 渲染器；不与其他包协作。

## 作用

把 mermaid 渲染出的自包含 SVG 按给定缩放和背景画成 PNG，并保证文档里没有任何东西被执行。

## 职责边界

负责：

- 文档安全校验：拒绝 `<script>`、事件属性、外部 URL 引用与非法根元素，拒绝空文档与非法尺寸。
- 从 SVG 声明解析文档尺寸（`viewBox` 或 `width`/`height` 属性），缺正尺寸时拒绝。
- 计算输出像素尺寸（文档尺寸乘以缩放），并执行边长与面积上限。
- 用浏览器原生能力完成栅格化并按给定背景合成。
- 把 PNG 字节编码为应答使用的 base64 文本。
- 释放本次申请的所有临时资源（图像句柄、临时 URL、画布）。

不负责：

- mermaid 的加载与渲染：输入 SVG 已由 mermaid 渲染器产出。
- 请求传输、重试、持久化与展示。
- 文本排版决策：换行、字重与字号来自 SVG 本身，本模块不做布局。
- 对不合法文档的修补或降级渲染。

## 外部操作

`rasterize(input: RasterInput) -> RasterOutput`

- 输入条件：`svg` 为自包含 SVG；`scale` 为 1–4 的整数；`background` 缺省透明。
- 输出语义：PNG 字节、输出宽高；宽高等于文档声明尺寸乘以缩放后四舍五入。
- 操作级错误：以带稳定码的失败返回，不产出半成品字节。

## 公共类型

`RasterInput`

- `svg`：自包含 SVG 文本。
- `scale`：1–4 的整数。
- `background`：可选 `#RRGGBB`。

`RasterOutput`

- `bytes`：PNG 字节。
- `width`、`height`：输出像素尺寸。

## 稳定错误

- `program-invalid`：SVG 为空、缺尺寸、含脚本或事件属性、引用外部资源，或超出边长上限。
- `raster-failed`：浏览器无法解码或绘制该文档。
- `artifact-too-large`：输出字节超出上限。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/types.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/types.ts.md
  type: data-reference
  required: true
  interaction: 缩放与尺寸上限常量、错误码
```

## 整体保证

- 文档内的脚本、事件处理器与外部资源在任何路径上都不会被执行或请求。
- 成功返回的宽高与文档声明尺寸乘以缩放一致，且不超过边长上限。
- 失败时不留下未释放的图像句柄或临时 URL；同一页面可连续栅格化多次。
- 相同输入在同一页面上产生相同尺寸的图片；像素内容允许因字体与抗锯齿而不同。
