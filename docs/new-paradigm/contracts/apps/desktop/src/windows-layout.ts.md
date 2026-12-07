# Desktop 窗口顶栏几何（`windows-layout.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/windows-layout.ts`
>
> 所属产品能力：桌面客户端窗口外观
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：Windows 与 Linux 主窗口顶栏的高度常量
>
> 下位产物：实现代码、引用该常量的主进程与 preload、测试
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 003–004

## 文件定位

- 文件角色：主进程与 preload 共享的窗口顶栏几何常量模块。
- 所属组件：Desktop 主窗口外壳。
- 核心对象：`WINDOWS_TITLEBAR_HEIGHT`。
- 协作对象：`main.ts` 用它设置 `titleBarOverlay` 高度；`preload-windows.ts` 用它写入 CSS 变量。

## 作用

让主进程创建的原生窗口控件覆盖层与页面内顶栏使用同一高度，避免两处各自定义数值而错位。

## 职责边界

负责：
- 提供 Windows 与 Linux 共用的顶栏高度（DIP）。

不负责：
- 顶栏内容、菜单或窗口按钮行为。
- macOS 的标题栏几何。

## 外部操作

`WINDOWS_TITLEBAR_HEIGHT: 40`

- 输出语义：顶栏高度为 40 DIP，供窗口覆盖层与页面 CSS 共同使用。

## 跨文件依赖

无。本模块只导出常量，不依赖其他受治理文件。

## 整体保证

- Windows 与 Linux 的顶栏高度始终一致，且为固定的 40 DIP。
- 修改该常量会同时改变窗口控件覆盖层高度和页面顶栏避让高度。
