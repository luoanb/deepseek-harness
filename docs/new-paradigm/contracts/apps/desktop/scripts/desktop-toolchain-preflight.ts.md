# Desktop 打包工具链预检（`desktop-toolchain-preflight.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/desktop-toolchain-preflight.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：打包开始前的宿主工具探测
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：打包宿主工具链的前置探测器。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标平台、宿主外部工具、探测失败。
- 协作对象：打包入口与宿主可执行文件。

## 作用

在耗时的下载和归档步骤之前确认宿主具备本次打包所需的全部外部工具，让缺失或行为不一致的工具立刻以完整问题清单报告，而不是在运行数分钟后失败。

## 职责边界

负责：
- 探测 `tar` 是否能创建并读取含绝对路径的归档。
- 在 Windows 目标上探测 PowerShell 7 与 Visual Studio C++ 工具链。
- 返回全部探测失败，而不是遇到第一项就停止。

不负责：
- Node、pnpm 或 Electron 的版本检查。
- 安装缺失工具。
- 签名、公证或打包步骤本身。

## 外部操作

`probeDesktopToolchain(platform: 'darwin' | 'win32' | 'linux', environment?: NodeJS.ProcessEnv) -> Promise<readonly DesktopToolchainProbeFailure[]>`

- 输入条件：平台为目标载荷平台。
- 输出语义：返回全部失败项；宿主具备所需工具时返回空数组。
- 操作级错误：探测本身抛出的异常被转换为对应工具的失败项。

`requireDesktopToolchain(platform: 'darwin' | 'win32' | 'linux', environment?: NodeJS.ProcessEnv) -> Promise<void>`

- 输出语义：全部探测通过时返回。
- 操作级错误：任一探测失败时抛出汇总错误，包含每个工具与原因。

## 公共类型

`DesktopToolchainProbeFailure`
- `tool`：失败工具名。
- `detail`：可操作的原因。

## 稳定错误

- `desktop package: the build host cannot run this packaging sequence:`：任一工具探测失败。

## 整体保证

- 探测只读取并临时创建隔离目录，不修改项目文件。
- Linux 目标只要求 `tar` 探测，不要求 Windows 或 macOS 专属工具。
- 同一平台的所有失败项一次性返回，顺序稳定。
- 探测失败发生在 runtime 准备和 electron-builder 执行之前。
