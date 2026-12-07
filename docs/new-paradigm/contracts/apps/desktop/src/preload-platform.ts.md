# Desktop 平台与全屏状态标记（`preload-platform.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/preload-platform.ts`
>
> 所属产品能力：桌面客户端窗口外观
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：向应用文档标记宿主平台，并同步原生全屏状态
>
> 下位产物：实现代码、preload 装配、测试
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 003–004

## 文件定位

- 文件角色：主窗口 preload 的平台与窗口状态标记模块。
- 所属组件：Desktop 主窗口外壳。
- 核心对象：`<html data-platform>`、`<html data-fullscreen>`。
- 协作对象：`main.ts` 发送全屏 IPC；共享 Web UI 依据这两个属性选择桌面样式。

## 作用

让 Client 页面知道当前宿主平台，并在原生窗口进入或退出全屏时调整标题栏避让距离。

## 职责边界

负责：
- 在文档根节点写入 `data-platform`，支持 preload 早于文档根创建时延迟写入。
- 在 macOS、Windows 与 Linux 上订阅全屏状态，并写入或删除 `data-fullscreen`。

不负责：
- 发起全屏切换。
- 决定具体避让尺寸；由 Client CSS 消费属性。

## 外部操作

`markDocumentPlatform() -> void`

- 输出语义：文档根存在时立即写入 `data-platform`，否则在 `DOMContentLoaded` 写入。

`syncWindowFullscreen() -> void`

- 输出语义：在 macOS、Windows 与 Linux 订阅全屏 IPC，收到 `true` 时写入 `data-fullscreen`，收到 `false` 时删除。
- 输入条件：其他平台不注册监听。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/main.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/main.ts.md
  type: asynchronous-event
  required: true
  interaction: 主进程通过 `DESKTOP_IPC.windowFullscreen` 发送布尔全屏状态
  failure: 收不到事件时页面保留窗口态避让，不阻塞窗口使用
```

## 整体保证

- `data-platform` 的值等于 `process.platform`。
- 全屏监听只注册一次；收到 `false` 后不残留 `data-fullscreen`。
- 未受支持的平台不会注册全屏监听，也不会写入 `data-fullscreen`。
