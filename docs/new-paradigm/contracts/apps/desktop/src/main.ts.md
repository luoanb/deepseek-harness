# Desktop 应用主进程（`main.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/main.ts`
>
> 所属产品能力：桌面客户端窗口与生命周期
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：Electron 桌面实例的启动、主窗口创建、原生菜单、窗口外观 IPC、窗口生命周期、命令管理入口与更新入口
>
> 下位产物：实现代码、主窗口 preload、桌面端测试
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 003–004；[`ITR-20261212-003-Linux桌面命令行入口修复`](../../../../iterations/ITR-20261212-003-Linux桌面命令行入口修复.md) · [`BIN-20261212-003-Linux桌面命令行入口修复`](../../../../inputs/BIN-20261212-003-Linux桌面命令行入口修复.md) 输入 001–003

## 文件定位

- 文件角色：Electron 桌面实例的主进程入口与窗口编排器。
- 所属组件：Desktop 主进程。
- 核心对象：主窗口、欢迎窗口、原生应用菜单、窗口外观 IPC、Host/CLI 子进程与退出状态。
- 协作对象：主窗口 preload、Host 启动器、更新器、策略环境、原生对话框与 `windows-layout.ts`。

## 作用

启动并托管 DeepSeek Harness Desktop：创建主窗口与欢迎窗口，把 Client 页面接入 Host，提供与平台一致的原生窗口外观、菜单、快捷键、更新和退出行为。

## 职责边界

负责：
- 应用启动、单实例、协议注册与窗口创建。
- 平台窗口外观：macOS 透明侧栏、Windows 与 Linux 的隐藏原生标题栏及窗口按钮覆盖层。
- 原生应用菜单与页内顶栏菜单命令的构建和目标窗口校验，含三种平台都提供的「管理 dsh 命令」入口。
- 窗口外观、全屏状态、语言与主题 IPC 的接收和应用。
- Host 与 CLI 子进程、恢复流程、更新提示和退出确认。

不负责：
- Client 页面渲染与菜单按钮布局；由 preload 与 Web Client 负责。
- 窗口内菜单文案的字典；由 `locale.ts` 提供。
- 顶栏几何数值；由 `windows-layout.ts` 提供。

## 外部操作

`createWindow(preload, show?, primary?) -> BrowserWindow`

- 输入条件：`primary` 为真表示主窗口。
- 输出语义：主窗口在 Windows 与 Linux 使用 `titleBarStyle: hidden` 与 `titleBarOverlay`；Linux 主窗口标题固定为本地化产品名并阻止页面标题覆盖。
- 操作级错误：窗口创建失败由 Electron 抛出。

`refreshApplicationMenu() -> void`

- 输出语义：macOS 构建包含产品、编辑和窗口菜单的原生应用菜单；Windows 构建仅注册隐藏的 DevTools 快捷键；Linux 传 `null` 移除原生菜单栏，改由页内顶栏菜单提供同一命令集。

`applicationItems() -> MenuItemConstructorOptions[]`

- 输出语义：返回原生菜单与页内顶栏菜单共用的应用菜单项，其中「管理 dsh 命令」在 macOS、Windows 与 Linux 上都出现。

`DESKTOP_IPC.windowsMenu` 处理器 `(name, x, y) -> void`

- 输入条件：仅接受主窗口主 frame 的 `application` 或 `edit` 请求，坐标须为非负有限数。
- 输出语义：在请求坐标弹出本地化原生菜单。
- 操作级错误：`desktop menu: rejected sender`、`desktop menu: invalid popup request`。

`DESKTOP_IPC.windowsAppearance` 处理器 `(lang, color, symbolColor) -> void`

- 输入条件：仅接受主窗口主 frame 且颜色为十六进制或 rgb(a) 字符串。
- 输出语义：切换桌面 shell 语言并更新 Windows/Linux 窗口按钮颜色。

`DESKTOP_IPC.windowFullscreen` 发送

- 输出语义：macOS、Windows 与 Linux 在进入/退出全屏及每次页面加载后向渲染器发送当前全屏状态。

## 公共类型

`MenuItemConstructorOptions`
- Electron 原生菜单项；本文件为其补充本地化标签、角色和可见性。

## 稳定错误

- `desktop menu: rejected sender`：菜单请求不是来自主窗口主 frame。
- `desktop menu: invalid popup request`：菜单名或弹出坐标无效。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/windows-layout.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/windows-layout.ts.md
  type: data-reference
  required: true
  interaction: 读取顶栏高度设置窗口按钮覆盖层高度
- target_source: apps/desktop/src/preload-windows.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/preload-windows.ts.md
  type: asynchronous-event
  required: true
  interaction: 接收页内顶栏语言与颜色，调用 `setTitleBarOverlay`
  failure: 未收到外观事件时保留启动时的回退颜色
- target_source: apps/desktop/src/preload-platform.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/preload-platform.ts.md
  type: asynchronous-event
  required: true
  interaction: 发送全屏状态供页面调整顶栏避让
```

## 整体保证

- macOS、Windows 与 Linux 的主窗口分别获得与平台一致的标题栏形态；其他平台不应用桌面顶栏选项。
- Windows 与 Linux 的主窗口都把真实窗口标题留给产品名，而不是 Client 的构建标题。
- Linux 不保留原生应用菜单栏；Windows 与 Linux 的页内菜单文案随桌面语言变化。
- 窗口外观 IPC 只接受主窗口主 frame，拒绝其他 sender 或无效颜色。
- 平台窗口选项只影响主窗口；欢迎窗口、更新文档与内嵌浏览器的既有行为不变。
- 「管理 dsh 命令」入口不按平台过滤；其是否可用由命令管理自身的状态与文案决定。
