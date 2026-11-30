# mermaid 渲染器（`client/mermaid.ts`）代码契约

> 文档状态：草案
>
> 源文件：`packages/client/frontend-executor/src/client/mermaid.ts`
>
> 所属产品能力：前端执行器
>
> 上位依据：《代码契约规则》；产品设计当前态尚未建立，见 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 待决策 D1
>
> 适用范围：把一段 mermaid 源码渲染为自包含 SVG 与视口尺寸
>
> 下位产物：对应源文件、页面侧单元测试与真实浏览器 e2e
>
> 变更依据：[`GIN-20261127-002-前端执行器`](../../../../../../inputs/GIN-20261127-002-前端执行器.md) · 输入 001–013，经 [`ITR-20261127-002`](../../../../../../iterations/ITR-20261127-002-前端执行器.md) 定位（迭代待确认）

## 文件定位

- 文件角色：浏览器端的 mermaid 渲染模块，输入源码，输出 SVG 文本与视口尺寸。
- 所属组件：前端执行器。
- 核心对象：一次 mermaid 渲染的源码、主题与输出 SVG。
- 协作对象：页面应答插件、PNG 栅格化器。

## 作用

用锁定版本的 mermaid 把源码渲染为 SVG，并保证源码里的语法错误以可读原因回传，而不是让页面崩溃。

## 职责边界

负责：

- 以动态 `import()` 加载锁定版本的 mermaid，首次使用时初始化配置并复用同一实例。
- 配置 `startOnLoad: false`、`securityLevel: 'strict'`、与请求一致的主题；字体继承页面既有字体。
- 保留 mermaid 默认的标签渲染：图表要求内联 HTML 时允许产出 `<foreignObject>`，是否退回纯文本标签由真实浏览器验收决定（见迭代未知项）。
- 串行化渲染调用：每次渲染使用唯一且带命名空间的临时元素标识，完成后移除临时节点。
- 解析输出的 `viewBox` 得到文档尺寸，供栅格化计算像素尺寸。
- 把解析或渲染失败映射为 `mermaid-invalid`，消息只带 mermaid 返回的首行错误摘要。

不负责：

- 栅格化为 PNG、缩放与背景合成（栅格化器）。
- 请求传输、取消、持久化与展示。
- 对不合法源码的修补；语法错误原样报出。

## 外部操作

`renderMermaid(program: RenderProgram) -> MermaidOutput`

- 输入条件：`program.kind` 为 `mermaid`；`source` 非空且不含外围代码围栏。
- 输出语义：自包含 SVG 文本、文档宽高；同一源码与主题在同一版本下得到相同尺寸。
- 操作级错误：以 `mermaid-invalid` 失败返回，消息含 mermaid 错误摘要；不产出半成品 SVG。

## 公共类型

`MermaidOutput`

- `svg`：自包含 SVG 文本。
- `width`、`height`：`viewBox` 声明的文档尺寸，单位为像素。

## 稳定错误

- `mermaid-invalid`：源码语法错误、图表类型不支持、渲染抛错或输出缺 `viewBox`。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/client/frontend-executor/src/types.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/types.ts.md
  type: data-reference
  required: true
  interaction: 渲染程序类型、主题取值与错误码
- target_source: packages/client/frontend-executor/src/client/raster.ts
  target_contract: docs/new-paradigm/contracts/packages/client/frontend-executor/src/client/raster.ts.md
  type: synchronous-call
  required: true
  interaction: parseSvgSize 解析渲染出的 SVG 视口
  failure: 无正尺寸视口时本模块以 mermaid-invalid 失败
```

## 整体保证

- 源码内的脚本与事件处理器在 strict 模式下不执行；生成结果不引用任何外部资源。
- 同一页面可连续渲染多份源码：每次渲染结束都移除临时节点，不残留样式或元素标识冲突。
- mermaid 只在首次渲染时加载；未调用渲染的页面不加载该 chunk。
- 版本随包锁定；升级版本会改变外观，必须随验收一起更新。
