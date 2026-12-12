# Desktop 终端启动器（`dsh`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/cli/dsh`
>
> 所属产品能力：桌面客户端命令安装
>
> 上位依据：《代码契约规则》、ITR-20261212-003
>
> 适用范围：已安装应用内的 POSIX 启动器如何定位本次安装的可执行文件并转发 CLI 参数
>
> 下位产物：实现代码 `apps/desktop/cli/dsh`、启动器测试
>
> 变更依据：[`ITR-20261212-003-Linux桌面命令行入口修复`](../../../../iterations/ITR-20261212-003-Linux桌面命令行入口修复.md) · [`BIN-20261212-003-Linux桌面命令行入口修复`](../../../../inputs/BIN-20261212-003-Linux桌面命令行入口修复.md) 输入 001–003

## 文件定位

- 文件角色：随应用发布的 POSIX shell 启动器，作为安装目录与用户 `PATH` 之间的固定入口。
- 所属组件：Desktop 打包运行时（`resources/runtime/cli/bin`）。
- 核心对象：启动器自身的真实路径、应用根目录、Electron 可执行文件、CLI 分发器路径与用户参数。
- 协作对象：命令管理对话框（把它链接到用户目录）、`command-manager.js`（同一目录的兄弟文件）、`@deepseek-ai/dsh-desktop-host` 的 CLI 分发器。

## 作用

用户或 `PATH` 中的 `dsh` 链接调用它时，它以当前安装的 Electron 可执行文件在 Node 模式下运行该安装的 CLI 分发器，把参数原样交给 CLI，从而让已安装的桌面应用从终端可用。

## 职责边界

负责：
- 沿符号链接解析出启动器自身的真实路径，并据此推出资源的运行时目录与应用根目录。
- 在两种打包布局中选出应用的可执行文件：macOS 的 `Contents/MacOS/<产品名>` 与 Linux 应用根目录下的 `deepseek-harness`。
- 以 `ELECTRON_RUN_AS_NODE=1` 启动该可执行文件，传入 `--expose-internals`、本次安装的 CLI 分发器路径与全部用户参数。

不负责：
- CLI 参数的含义、profile 解析与插件管理；由 CLI 分发器负责。
- 把启动器链接到用户目录、记录归属或提示 `PATH`；由命令管理与对话框负责。
- Windows 入口；由同目录的 `dsh.cmd` 负责。

## 外部操作

`dsh [args...] -> int`

- 输入条件：无；参数按原样转发，不做解释或重排。
- 输出语义：应用可执行文件在 Node 模式下运行 CLI 分发器；标准输入、输出、错误与退出码都属于该进程。
- 操作级错误：找不到应用可执行文件时由 shell 报 `not found` 并以 127 退出；可执行文件存在但 CLI 启动失败时退出码来自该进程。

## 公共类型

无：本文件只处理字符串路径与进程参数。

## 稳定错误

- `127`（shell 报告 `exec: ...: not found`）：应用根目录下既没有 macOS 布局的 `MacOS/DeepSeek Harness`，也没有 Linux 布局的 `deepseek-harness`。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/src/command-manager-entry.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/command-manager-entry.ts.md
  type: data-reference
  required: true
  interaction: 命令安装把本启动器作为链接目标，并在可用性检查中要求它可执行
  failure: 启动器不可执行时安装被拒绝，既有命令保持原状
```

## 整体保证

- 通过符号链接调用时，解析结果指向启动器真实文件所在的应用，而不是链接所在目录。
- 工作目录与环境不被修改：启动器不 `cd`，也不清除或重写环境变量。
- 选中的可执行文件始终来自同一次安装：应用根目录与 `app.asar` 路径都由同一真实路径推出。
- 用户参数按位置原样转发，含空参数与含空格参数。

## 按需扩展

场景：
- macOS 布局：应用根目录下存在 `MacOS/DeepSeek Harness`，即使同时存在其他可执行文件也优先选它。
- Linux 布局：只有应用根目录下的 `deepseek-harness`，该分支被选中。
