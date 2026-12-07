# Desktop 顶栏页内菜单（`preload-menu.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/preload-menu.ts`
>
> 所属产品能力：桌面客户端窗口外观
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：Windows 与 Linux 顶栏中的“应用”和“编辑”菜单挂载、语言刷新与释放
>
> 下位产物：实现代码、preload 装配、桌面端测试
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 003–004

## 文件定位

- 文件角色：主窗口 preload 的顶栏菜单组件。
- 所属组件：Desktop 主窗口外壳。
- 核心对象：顶栏内的“应用/编辑”按钮及其锚点矩形。
- 协作对象：`preload-windows.ts` 调用安装与刷新；主进程通过 `DESKTOP_IPC.windowsMenu` 弹出原生菜单。

## 作用

在隐藏原生标题栏后，仍然让用户在顶栏里看到并使用本地化的应用菜单和编辑菜单。

## 职责边界

负责：
- 把菜单宿主挂到 shell overlay 席位，并在席位变化时重新选择挂载点。
- 按文档语言更新按钮文案与无障碍标签。
- 计算按钮相对视口的锚点，经 `DESKTOP_IPC.windowsMenu` 请求原生弹出菜单。

不负责：
- 菜单项内容与命令执行；由主进程构建。
- 窗口按钮或顶栏拖拽区域。

## 外部操作

`installWindowsMenu() -> { update(): void; dispose(): void }`

- 输出语义：挂载菜单宿主并返回语言刷新与释放操作。
- 操作级错误：无；找不到席位时等待席位出现。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/main.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/main.ts.md
  type: synchronous-call
  required: true
  interaction: 通过 `ipcRenderer.invoke(DESKTOP_IPC.windowsMenu, name, x, y)` 获取并弹出原生菜单
  failure: 主进程拒绝请求时不弹出菜单，页面其余部分不受影响
```

## 整体保证

- 菜单按钮的文案与当前文档语言一致。
- 只有当 shell overlay 席位存在时才挂载菜单。
- `dispose()` 后不再保留宿主、监听器或待处理请求。
- Windows 与 Linux 使用同一套菜单行为。
