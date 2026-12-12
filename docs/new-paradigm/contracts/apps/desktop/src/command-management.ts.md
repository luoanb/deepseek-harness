# Desktop 命令管理对话框（`command-management.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/command-management.ts`
>
> 所属产品能力：桌面客户端命令安装
>
> 上位依据：《代码契约规则》、ITR-20261212-003
>
> 适用范围：命令管理对话框的状态呈现、确认流程、工作进程调用与结果文案
>
> 下位产物：实现代码、桌面端测试与文案快照
>
> 变更依据：[`ITR-20261212-003-Linux桌面命令行入口修复`](../../../../iterations/ITR-20261212-003-Linux桌面命令行入口修复.md) · [`BIN-20261212-003-Linux桌面命令行入口修复`](../../../../inputs/BIN-20261212-003-Linux桌面命令行入口修复.md) 输入 001–003

## 文件定位

- 文件角色：Desktop 主进程里的命令管理对话框编排器。
- 所属组件：Desktop 主进程命令管理。
- 核心对象：一次命令管理操作的状态、原生对话框按钮与文案、工作进程响应、用户登录 shell 中的 `dsh` 解析结果。
- 协作对象：`main.ts`（菜单入口与应用信息）、`locale.ts`（文案）、`command-manager-entry.ts`（工作进程）。

## 作用

把「管理 dsh 命令」变成一个可判断的对话：先展示当前是已安装、需要修复还是未安装，再据用户选择调用工作进程完成安装或移除，最后说明结果以及终端里是否真的解析到该命令。

## 职责边界

负责：
- 合并重复的菜单点击，并提供给更新流程等待的 `idle()`。
- 以固定位置启动工作进程、解析其 JSON 响应，并在 macOS 权限不足时改用管理员授权重试。
- 在非 Windows 平台上用用户登录 shell 的 `command -v dsh` 判断命令在终端里解析到哪一条。
- 呈现安装、修复、移除与结果对话框，包括命令被其它安装覆盖、shell 无法确认、安装目录不在 `PATH` 等状态。

不负责：
- 链接、记录与备份的文件操作；由 `command-installation.ts` 负责。
- 菜单项是否出现；由 `main.ts` 负责。
- 文案的具体字面；由 `locale.ts` 提供。

## 外部操作

`presentCommandManagement(state: CommandPresentation, messages: DesktopMessages, platform: NodeJS.Platform) -> MessageBoxOptions`

- 输入条件：`state` 为一次检查结果；`platform` 决定路径比较语义。
- 输出语义：返回带稳定按钮索引的对话框；已安装时按钮为关闭、修复、移除，未安装时为安装、取消；命令被其它安装覆盖时以警告呈现。

`new DesktopCommandManager(options).show() -> Promise<void>`

- 输出语义：打开或加入当前操作；未打包、未安装在受支持位置、正在安装更新时只给出说明并返回。
- 操作级错误：工作进程失败转为错误对话框；用户取消授权时不弹错误。

`DesktopCommandManager.idle() -> Promise<void>`

- 输出语义：等待已经开始的用户操作结束，供更新流程在改动文件前调用。

## 公共类型

`CommandPresentation`
- `managed`、`available`：是否由本应用管理、目标是否可执行。
- `destination`：固定命令位置。
- `activeCommand`、`target`：终端当前解析到的命令与链接目标。
- `selectionUnknown`：shell 探测不可用。

`CommandManagerOptions`
- `resources`：安装资源根目录。
- `isPackaged`、`isInstalledLocation`、`isInstalling`、`isQuitting`：宿主状态。
- `messages`、`show`：当前文案与原生对话框。

## 稳定错误

- `ECANCELED`：macOS 管理员授权被取消；不呈现错误。
- `ESTALE`、`EOWNERSHIP`、`EUNSUPPORTED`、`EIO`：工作进程失败码，分别映射到「状态已变化」「归属异常」「失败」文案。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/command-manager-entry.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-manager-entry.ts.md
  type: lifecycle
  required: true
  interaction: 用安装资源里的 Node 运行时启动工作进程并读取 JSON 响应
  failure: 响应不可解析或进程失败时呈现命令管理失败
- target_source: apps/desktop/src/locale.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/locale.ts.md
  type: data-reference
  required: true
  interaction: 读取 `cliCommand*` 文案并替换 `{path}` 占位符
- target_source: apps/desktop/src/main.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/main.ts.md
  type: synchronous-call
  required: true
  interaction: 菜单项调用 `show()`；退出前等待 `idle()`
```

## 整体保证

- 一次只跑一个操作：并发 `show()` 复用同一个 Promise。
- 安装与移除都以对话框中展示的指纹提交；指纹变化呈现「状态已变化」而不是覆盖。
- 仅在 macOS 上因权限不足重试为管理员授权；Linux 不请求提权。
- 非 Windows 平台都据登录 shell 判断命令是否可解析；无法探测时使用「无法确认」文案，而不是声称已生效。
- 安装后若登录 shell 仍解析不到该命令，则以安装目录说明原因，而不是提示「打开新终端运行 dsh」。
- 任何用户取消都不被报告为错误。

## 按需扩展

场景：
- 未安装：展示位置与安装按钮；继续时若已有其它 `dsh`，先确认保留。
- 已安装且被覆盖：以警告展示两条路径与覆盖说明。
- 安装完成：提示新终端验证；目录不在 `PATH` 时改提示该目录。
