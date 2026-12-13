---
description: "模型可见的 app_render 工具，以及把 mermaid 图表交给用户已连接的 DSH 页面渲染的浏览器执行通道。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-frontend-executor

[English](README.md) | 中文

## 概述

`app_render` 把一份 mermaid 图表变成对话里的图片。Host 校验源码，把一条 Agent 作用域内的渲染请求转给用户打开的页面，再把返回的 PNG 作为附件持久化，并复制到 Session 工作区的 `.dsh/figures/`，在结果里给出该相对路径，回复因此可以用普通 Markdown 图片引用它。页面用随包锁定的 mermaid 在 `securityLevel: 'strict'` 下渲染，再用浏览器自身的图像与 canvas 管线栅格化，因此字体与排版来自用户本机。没有已连接的页面时工具立即失败，不挂起，也不在别处悄悄渲染。

## 目录

- [使用本包](#use-this-package)
- [实现说明](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

只要装配了 Client 传输，Host 半就注册 `app_render`：Web 与 desktop 暴露它，headless profile 不出现。一次调用接受 mermaid 源码、可选 `theme`（`default`、`dark`、`forest`、`neutral`）、可选 `scale`（1 到 4，默认 2）与可选 `#RRGGBB` 背景。结果是一张已持久化的 PNG 附件，在对话里渲染为图片块，并附一行尺寸与缩放说明。

失败始终可读，且不会留下半张图：

- 没有连接页面：`frontend-unavailable`，提示在 Web 或 desktop 应用中打开会话。
- 页面 20 秒内未应答：`frontend-timeout`。
- 当前回合被中断：`frontend-cancelled`，不落盘。
- 源码无法解析或渲染：`mermaid-invalid`，带回 mermaid 自己的首行错误。
- 产物超过 8192px 边长或部署图片上限：`artifact-too-large`。
- 页面返回的字节不是合法 PNG：`raster-failed`。

<a id="understand-the-implementation"></a>
## 实现说明

通道是一条转发的 Cordis waterfall `frontend-executor/request`，与 `approval/request`、`user-questions/request` 并列加入转发清单。Host 经调用 Agent 的作用域派发，Gateway 只把它送到该 Agent 的 Owner 页面。请求在 Host 侧携带 Agent 与取消生命周期；转发层在传输前去掉二者并注入页面侧的对应值，因此载荷不需要自定义序列化。

页面半以动态 import 加载 mermaid，从未渲染的会话不会下载它。渲染串行执行，因为 mermaid 用调用方提供的 id 标识临时 DOM 节点；每次渲染结束都移除该节点。栅格化器在解码前拒绝包含 `<script>`、事件属性、外部 `href`/`src`、`@import` 或外部 `url()` 资源的文档，然后按请求的缩放绘制 SVG 并把 canvas 编码为 PNG。

持久状态只留在 Session 日志：进入历史的只有已提交的附件引用与渲染尺寸，图片字节从不入日志。

<a id="model-experience"></a>
## 模型体验

### `app_render`

#### 模型看到什么

`app_render` 对模型可见，参数为 `mermaid`（必填源码）、`theme`、`scale`、`background`。结果携带一个图片块与一段含尺寸、缩放的简短文本信封。

#### Token 影响

每次调用一个工具定义与一条简短结果信封。图本身是附件而非 token；模型写下的源码已在它自己的消息里。

#### KV Cache 影响

新增工具会在 profile 组成变化时改变一次缓存前缀；之后的调用原样复用缓存前缀。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **没有页面就没有渲染** —— headless 部署无法应答请求；工具缺席时调用方需要页面侧的替代方案。
- **一次调用一张图** —— 批量、多图、动画与 PDF 输出不在范围内。
- **mermaid 版本随包锁定** —— 升级版本可能改变图表外观，需要重新做目视验收。
- **只保证同版本渲染** —— 页面只保证同一源码在同一版本下输出一致，不承诺跨版本逐像素相同。

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

`tests/` 下的包级测试直接驱动 Host 工具与页面渲染器。`apps/web/tests/frontend-executor.e2e.ts` 只覆盖装配后的完整路径：它启动 Web 脚手架、需要模型密钥，没有 `DEEPSEEK_API_KEY` 时跳过，因为答案来自实时页面而不是回放夹具。

</details>
