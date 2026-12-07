# Desktop 窗口顶栏外观同步（`preload-windows.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/preload-windows.ts`
>
> 所属产品能力：桌面客户端窗口外观
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：Windows 与 Linux 主窗口的顶栏标记、页内菜单挂载与原生窗口按钮颜色同步
>
> 下位产物：实现代码、preload 装配、桌面端测试
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 003–004

## 文件定位

- 文件角色：主窗口 preload 的顶栏外观装配模块。
- 所属组件：Desktop 主窗口外壳。
- 核心对象：`<html data-windows-titlebar>`、`--dsh-windows-titlebar-height`、页内“应用/编辑”菜单、窗口按钮颜色。
- 协作对象：`preload-menu.ts` 安装菜单；`windows-layout.ts` 提供高度；`main.ts` 接收外观 IPC 并调用 `setTitleBarOverlay`。

## 作用

在 Windows 与 Linux 上把页面的侧栏与菜单放进隐藏原生标题栏后的 40 DIP 顶栏区域，并让系统窗口按钮颜色跟随应用明暗主题。

## 职责边界

负责：
- 在文档根节点写入顶栏标记与高度 CSS 变量。
- 文档就绪后挂载本地化页内菜单，并监听语言和主题变化。
- 从页面计算侧栏填充色和主文本色，经 `DESKTOP_IPC.windowsAppearance` 发送给主进程。

不负责：
- 创建窗口或选择 `titleBarStyle`。
- 菜单命令的实际执行。
- 页面卸载后的窗口生命周期。

## 外部操作

`syncWindowsAppearance() -> void`

- 输入条件：仅在 Windows 与 Linux 上执行；其他平台直接返回。
- 输出语义：标记文档根，挂载页内菜单，并在语言或主题变化时向主进程发送 `{ lang, color, symbolColor }`。
- 操作级错误：2D canvas 上下文不可用时抛出错误，停止顶栏装配。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/windows-layout.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/windows-layout.ts.md
  type: data-reference
  required: true
  interaction: 读取顶栏高度写入 CSS 变量
- target_source: apps/desktop/src/preload-menu.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/preload-menu.ts.md
  type: lifecycle
  required: true
  interaction: 安装页内菜单并订阅语言刷新；页面卸载时释放
  failure: 菜单未挂载时顶栏仍可拖拽，但不提供应用菜单
- target_source: apps/desktop/src/main.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/main.ts.md
  type: asynchronous-event
  required: true
  interaction: 通过 `DESKTOP_IPC.windowsAppearance` 发送语言与颜色
  failure: 主进程未更新窗口按钮颜色时保留创建时的回退色
```

## 整体保证

- 顶栏标记与高度变量在文档根可用时写入，且在 `DOMContentLoaded` 前也能延迟完成。
- 语言或计算色未变化时不重复发送外观 IPC。
- `pagehide` 时断开观察器、释放菜单并移除探针元素。
- Linux 与 Windows 使用同一套标记和菜单行为。
