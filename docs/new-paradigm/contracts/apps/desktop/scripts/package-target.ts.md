# Desktop 打包目标入口（`package-target.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/package-target.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：固定打包目标的参数解析、构建环境选择、准备与 electron-builder 调用的外部可观察行为
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 固定目标打包命令的入口与编排器。
- 所属组件：Desktop 打包脚本（`apps/desktop/scripts`）。
- 核心对象：打包目标（`mac-arm64`、`mac-x64`、`win-x64`、`linux-x64`）、打包调用参数、目标构建环境。
- 协作对象：`desktop-build-paths.mjs`、`desktop-package-environment.mjs`、`prepare-runtime.ts`、`smoke-packaged-runtime.ts`、electron-builder 与 pnpm。

## 作用

让开发者用一条 pnpm 命令把一个固定发布目标准备并打包成可安装产物，并在交付前运行打包后运行时冒烟检查。Linux x64 使用同一条命令产出 AppImage 与 deb。

## 职责边界

负责：
- 解析目标名与 `--dir`、`--prepare-only`、`--unsigned`、`--skip-notarization`、`--check`、`--build-version`。
- 在开始构建前拒绝不受支持的终端与构建机组合。
- 选择目标构建环境，编排 runtime 准备、依赖打包、dsh 准备、electron-builder 调用与打包后冒烟检查。
- 把产物写入目标专属的 artifacts 目录，并保留 macOS、Windows 的既有签名与公证流程。

不负责：
- 上传、下载站发布与自动更新源的发布。
- Linux 签名、公证或发布签名身份管理。
- electron-builder 配置内容的定义。

## 外部操作

`resolveDesktopPackageTarget(name: string, hostPlatform?: NodeJS.Platform, hostArch?: string) -> DesktopPackageTarget`

- 输入条件：`name` 为固定目标名之一。
- 输出语义：返回所选目标的平台、架构与 electron-builder 选择器。
- 操作级错误：目标未知；构建机平台或架构不满足目标要求。

`parseDesktopPackageInvocation(argv: readonly string[], hostPlatform?: NodeJS.Platform, hostArch?: string) -> DesktopPackageInvocation`

- 输入条件：参数来自打包脚本。
- 输出语义：返回已验证目标、目录模式、无签名模式、跳过公证模式、检查模式与请求版本。
- 操作级错误：位置参数超过一个；`--unsigned` 与 `--prepare-only` 同时出现；`--skip-notarization` 用于 Windows、无签名或仅准备模式；`--build-version` 为空。

`desktopElectronBuilderArguments(target: DesktopPackageTarget, directory: boolean, artifact?: DesktopPrepackagedArtifact) -> readonly string[]`

- 输出语义：包含目标平台、架构与 `--publish never` 的 electron-builder 参数。
- 操作级错误：无。

`desktopElectronBuilderEnvironment(environment: NodeJS.ProcessEnv, unsigned: boolean) -> NodeJS.ProcessEnv`

- 输出语义：写入 `DSH_DESKTOP_UNSIGNED`，并在无签名模式下移除签名凭据、禁用签名身份自动发现。

`withoutWindowsSigningEnvironment(environment: NodeJS.ProcessEnv) -> NodeJS.ProcessEnv`

`withoutDesktopUploadCredentials(environment: NodeJS.ProcessEnv) -> NodeJS.ProcessEnv`

- 输出语义：分别移除 Windows 签名字段与上传凭据字段。

## 公共类型

`DesktopPackageTargetName`
- `'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'`

`DesktopPackageTarget`
- `name`：目标名。
- `platform`：`'darwin' | 'win32' | 'linux'`。
- `arch`：`'arm64' | 'x64'`。
- `builderPlatform`：`'--mac' | '--win' | '--linux'`。
- `builderArch`：`'--arm64' | '--x64'`。

`DesktopPackageInvocation`
- `target`、`directory`、`prepareOnly`、`unsigned`、`skipNotarization`、`check`、`requestedBuildVersion`：已解析的打包调用。

## 稳定错误

- 未知目标或构建机不支持：目标名不在固定集合内，或构建机平台/架构与目标不匹配。
- 参数冲突：同一调用中出现互斥的打包模式。
- 版本缺失或无效：桌面包或 dsh 清单没有版本，或请求版本无效。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 解析目标构建路径、产物目录与目标平台
  failure: 目标路径无法解析时终止打包
- target_source: apps/desktop/scripts/desktop-package-environment.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-package-environment.mjs.md
  type: synchronous-call
  required: true
  interaction: 选择并校验目标构建环境
  failure: 配置无效或缺少必要凭据时终止打包
- target_source: apps/desktop/scripts/prepare-runtime.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/prepare-runtime.ts.md
  type: synchronous-call
  required: true
  interaction: 通过 pnpm 运行 `prepare:runtime`
  failure: 运行时准备失败时终止打包
- target_source: apps/desktop/scripts/smoke-packaged-runtime.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/smoke-packaged-runtime.ts.md
  type: synchronous-call
  required: true
  interaction: 产物生成后运行打包后冒烟检查
  failure: 冒烟失败时打包命令以非零状态结束
```

## 整体保证

- 任何目标都通过 `--publish never` 调用 electron-builder，打包命令自身不上传或发布。
- electron-builder 的平台与架构选择器始终来自同一已解析目标，不混用构建机默认值。
- `linux-x64` 只接受 Linux x64 构建机，并以无签名本地打包模式运行。
- 产物目录按目标隔离，并遵循无签名模式的目录与文件名后缀。
- macOS 与 Windows 目标的既有签名、公证、安装器与冒烟流程不变。
