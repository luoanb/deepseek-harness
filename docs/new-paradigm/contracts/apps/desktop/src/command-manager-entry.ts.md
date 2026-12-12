# Desktop 命令管理工作进程（`command-manager-entry.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/command-manager-entry.ts`
>
> 所属产品能力：桌面客户端命令安装
>
> 上位依据：《代码契约规则》、ITR-20261212-003
>
> 适用范围：一次命令管理操作的位置选择、权限形态与 JSON 响应
>
> 下位产物：实现代码、打包脚本产物 `runtime/cli/command-manager.js`、桌面端测试
>
> 变更依据：[`ITR-20261212-003-Linux桌面命令行入口修复`](../../../../iterations/ITR-20261212-003-Linux桌面命令行入口修复.md) · [`BIN-20261212-003-Linux桌面命令行入口修复`](../../../../inputs/BIN-20261212-003-Linux桌面命令行入口修复.md) 输入 001–003

## 文件定位

- 文件角色：Desktop 主进程之外的单次命令管理工作进程入口，由打包脚本复制为 `resources/runtime/cli/command-manager.js`。
- 所属组件：Desktop 命令管理。
- 核心对象：操作名（`inspect`、`install`、`remove`）、确认指纹、固定命令位置、启动器路径与 JSON 响应。
- 协作对象：`command-installation.ts`（实际的文件操作）、`command-management.ts`（启动本进程并解析响应）、Windows 的 `command-path.ps1`。

## 作用

在不把主进程牵进文件权限与用户目录细节的前提下，执行一次已获用户确认的命令管理操作，并以 JSON 返回结果状态，供对话框渲染下一步。

## 职责边界

负责：
- 校验操作名与确认指纹，非法输入返回失败响应而不是抛出到标准输出之外。
- 在 macOS 与 Linux 上选择固定命令位置，调用 `inspectFileCommand`、`installFileCommand` 或 `removeFileCommand`。
- 在 Windows 上把同一组操作交给 `command-path.ps1` 维护用户 `PATH`。
- 输出 `{ ok: true, state }` 或 `{ ok: false, code, message }`。

不负责：
- 何时询问用户、按钮与文案；由 `command-management.ts` 负责。
- 提权授权本身；macOS 由调用方用 AppleScript 授权，Windows 由 PowerShell 负责，Linux 不需要提权。
- 链接、记录与备份的语义；由 `command-installation.ts` 负责。

## 外部操作

`command-manager <operation> [expected] -> JSON`

- 输入条件：`operation` 属于 `inspect`、`install`、`remove`；非 `inspect` 操作必须带 64 位小写十六进制指纹。
- 输出语义：成功时 `ok` 为真并带状态；失败时 `ok` 为假并带 `code` 与可读 `message`；进程退出码保持 0，让调用方按响应判断。
- 操作级错误：`EINVAL`（操作或指纹非法）、`EUNSUPPORTED`（平台不受支持）、以及 `command-installation.ts` 的稳定错误码。

## 公共类型

`CommandWorkerResponse`
- `ok`：布尔。
- `state`：成功时的 `CommandInspection`。
- `code`、`message`：失败时的稳定错误码与可读说明。

## 稳定错误

- `EINVAL`：操作名或确认指纹非法。
- `EUNSUPPORTED`：运行平台不受支持。
- `EIO`：`command-installation.ts` 抛出非 `CommandInstallationError` 的异常。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/command-installation.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-installation.ts.md
  type: synchronous-call
  required: true
  interaction: 选择固定位置并执行检查、安装或移除
  failure: 抛出的稳定错误码原样进入失败响应
- target_source: apps/desktop/src/command-management.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-management.ts.md
  type: lifecycle
  required: true
  interaction: 由主进程以固定位置和参数启动一次，读取其标准输出后退出
  failure: 响应不可解析时调用方报告命令管理失败
```

## 整体保证

- 只认第一个位置参数为操作名、第二个为确认指纹；其余参数不参与决策。
- 固定命令位置由本进程决定，调用方无法指定任意路径。
- 任何失败路径都输出一份 JSON 响应，不向标准输出写非 JSON 内容。
- Linux 上不请求提权，位置与记录都落在用户主目录。

## 按需扩展

状态：
- macOS 与 Linux：`inspect` → `install` → `install`（修复）→ `remove`，每次操作读取当时的链接与记录。
- Windows：同一组操作映射为用户 `PATH` 目录的检查、加入与移除。
