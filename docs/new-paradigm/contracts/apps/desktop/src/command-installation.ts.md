# Desktop 命令入口安装与归属（`command-installation.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/command-installation.ts`
>
> 所属产品能力：桌面客户端命令安装
>
> 上位依据：《代码契约规则》、ITR-20261212-003
>
> 适用范围：固定命令位置的选择、命令链接的检查—安装—移除、归属记录与备份恢复
>
> 下位产物：实现代码、`command-manager-entry.ts`、桌面端测试
>
> 变更依据：[`ITR-20261212-003-Linux桌面命令行入口修复`](../../../../iterations/ITR-20261212-003-Linux桌面命令行入口修复.md) · [`BIN-20261212-003-Linux桌面命令行入口修复`](../../../../inputs/BIN-20261212-003-Linux桌面命令行入口修复.md) 输入 001–003

## 文件定位

- 文件角色：Desktop 命令入口的可逆安装与归属记录模块。
- 所属组件：Desktop 主进程命令管理。
- 核心对象：固定命令位置上的链接、归属记录文件 `.dsh-desktop-command.json`、冲突时的备份条目与目录锁。
- 协作对象：`command-manager-entry.ts`（选择位置并调用本文件）、`@deepseek-ai/dsh-atomic-write`（记录写入与目录锁）、用户 shell 中既有的 `dsh`。

## 作用

让桌面应用只在得到用户确认后安装、修复或移除自己那一条 `dsh` 入口：它记住自己装了什么，替换前保留用户原有命令，能识别外部改动并拒绝覆盖，从而让「管理 dsh 命令」既可用又可撤销。

## 职责边界

负责：
- 按平台给出桌面应用管理的固定命令位置：macOS 的 `/usr/local/bin/dsh`、Linux 的 `<home>/.local/bin/dsh`。
- 读取链接、归属记录与备份，产出一个绑定当次确认的状态指纹。
- 安装或修复链接、写归属记录、保留原有命令备份，并在失败时回滚。
- 只移除自己记录且未被外部改动的链接，并恢复原备份。

不负责：
- 决定何时询问用户、选择文案或弹出对话框；由 `command-management.ts` 负责。
- 评估命令在用户 `PATH` 中的优先级；由 `command-management.ts` 的登录 shell 探测负责。
- macOS 链接辅助程序的实现；由打包产物 `link-entry` 提供。

## 外部操作

`commandDestination(platform: NodeJS.Platform, home: string) -> string`

- 输入条件：`platform` 为 `darwin` 或 `linux`；`home` 为该用户的绝对主目录。
- 输出语义：返回该平台桌面应用管理的固定命令位置。
- 操作级错误：`EUNSUPPORTED`：平台不受支持。

`inspectFileCommand(options: FileCommandInstallation) -> CommandInspection`

- 输出语义：返回当前链接种类、是否由本应用管理、启动器是否可用、备份位置与供确认使用的 `fingerprint`；不改变文件系统。

`installFileCommand(options: FileCommandInstallation, expected: string) -> CommandInspection`

- 输入条件：`expected` 为对话框展示的指纹。
- 输出语义：建立指向 `launcher` 的链接并写入归属记录；被替换的既有条目保留为备份；返回安装后的状态与可能保留的旧备份。
- 操作级错误：`ESTALE`（指纹不符）、`ENOENT`（启动器不可执行）、`EOWNERSHIP`（记录无效或备份变化）。

`removeFileCommand(options: FileCommandInstallation, expected: string) -> CommandInspection`

- 输入条件：`expected` 为对话框展示的指纹。
- 输出语义：只删除自己记录且未被改动的链接，并按记录恢复原备份；返回移除后的状态。
- 操作级错误：`ESTALE`、`EOWNERSHIP`、`EUNSUPPORTED`（目标不是文件或符号链接）。

## 公共类型

`FileCommandInstallation`
- `destination`：固定命令位置。
- `launcher`：本次安装的启动器绝对路径。
- `linkHelper`：macOS 专用的链接辅助程序路径；其他平台不使用。

`CommandInspection`
- `fingerprint`：链接与记录共同决定的确认指纹。
- `destination`、`launcher`：固定位置与本次启动器路径。
- `kind`：`symlink`、`missing`、`file` 或 `unsupported`。
- `managed`：记录存在且链接仍是本应用安装的那一条。
- `available`：该路径当前是可执行文件。
- `target`、`backup`、`preservedBackup`：链接目标、待恢复备份、替换后保留的旧备份。

`CommandInstallationError`
- `code`：上述稳定错误码之一。

## 稳定错误

- `ESTALE`：确认后链接或记录已变化。
- `EOWNERSHIP`：归属记录、备份或目标不属于本应用或已损坏。
- `EUNSUPPORTED`：平台不受支持，或目标不是文件与符号链接。
- `ENOENT`：本次启动器不可执行。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/command-manager-entry.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-manager-entry.ts.md
  type: synchronous-call
  required: true
  interaction: 由工作进程调用 `commandDestination` 与三个操作的其中一个，并把结果作为 JSON 状态输出
  failure: 抛出 `CommandInstallationError` 时工作进程输出失败响应，调用方保留原命令
- target_source: apps/desktop/src/command-management.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-management.ts.md
  type: synchronous-call
  required: false
  interaction: 对话框只用返回的 `fingerprint` 与状态渲染按钮和文案
```

## 整体保证

- 只操作 `options.destination` 与同目录的 `.dsh-desktop-command.json`、`.dsh-command-*` 临时条目。
- 安装与移除以 `expected` 指纹为前提；指纹不符时两个操作都不改动文件系统。
- 替换他人命令前把它重命名为同目录备份；未成功建立新链接时由回滚把原条目放回。
- 归属记录以原子的方式写入，内容只含启动器路径、安装指纹与可选备份。
- 失败只留下可解释的结果：要么原样恢复，要么保留明确命名的备份并在结果中指出。

## 按需扩展

文件内关系：
- 一个 `FileCommandInstallation` 1 -> 0..1 归属记录，1 -> 0..1 备份：同一目录、同一所有者，随安装与移除建立和释放。

兼容性：
- 归属记录 `schemaVersion: 1`；字段变化需要新的 schema 版本。
