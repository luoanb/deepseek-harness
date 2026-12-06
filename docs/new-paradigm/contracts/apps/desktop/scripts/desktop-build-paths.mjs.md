# Desktop 构建路径与目标映射（`desktop-build-paths.mjs`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/desktop-build-paths.mjs`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：打包目标解析、目标构建目录、共享缓存与产物输出目录
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 打包目录与目标映射的唯一解析器。
- 所属组件：Desktop 打包脚本。
- 核心对象：固定目标名、目标构建路径、产物模式。
- 协作对象：打包入口、runtime 准备、electron-builder 配置、开发启动脚本。

## 作用

为每个发布目标提供相互隔离的 mutable 构建目录、共享的下载与包缓存，以及按签名模式选择的产物目录，使多个目标可在同一工作区构建而不互相覆盖。

## 职责边界

负责：
- 从环境变量或构建机解析固定目标名，并拒绝不受支持的目标。
- 提供目标专属的 root、artifacts、runtime、package-set、dsh、electron 与 packed 目录。
- 提供跨目标共享的 downloads 与 pnpm-store 缓存目录。
- 把目标映射到其载荷平台与架构。
- 按 unsigned、skip-notarization 或正式模式选择产物目录与文件名后缀。

不负责：
- 创建或清理这些目录。
- 决定目标是否可在当前构建机运行。
- 生成或修改产物。

## 外部操作

`resolveDesktopBuildTarget(env?: NodeJS.ProcessEnv, hostPlatform?: NodeJS.Platform, hostArch?: string) -> DesktopPackageTargetName`

- 输出语义：返回 `mac-arm64`、`mac-x64`、`win-x64` 或 `linux-x64`。
- 操作级错误：解析结果不在固定目标集合内。

`desktopTargetBuildPaths(target: DesktopPackageTargetName, environment?: NodeJS.ProcessEnv) -> TargetPaths`

- 输出语义：返回目标专属目录与共享缓存目录。
- 操作级错误：目标不受支持；`DSH_DESKTOP_PACKAGE_CACHE_DIR` 不是非空绝对路径或包含 NUL。

`desktopTargetPlatform(target: DesktopPackageTargetName) -> { platform: 'darwin' | 'win32' | 'linux', arch: 'arm64' | 'x64' }`

- 输出语义：返回该目标准备的载荷平台与架构。
- 操作级错误：目标不受支持。

`resolveDesktopTargetBuildPaths(env?, hostPlatform?, hostArch?) -> TargetPaths`

`developmentRuntimeDirectory(env?, hostPlatform?, hostArch?) -> string`

`desktopArtifactOutput(paths, mode: { unsigned: boolean, skipNotarization: boolean }) -> { directory: string, suffix: string }`

- 输出语义：分别解析当前目标路径、开发主运行时目录，以及产物目录与后缀。

## 公共类型

`DesktopPackageTargetName`
- `'mac-arm64' | 'mac-x64' | 'win-x64' | 'linux-x64'`

`TargetPaths`
- `root`、`artifacts`、`unsignedArtifacts`、`unnotarizedArtifacts`、`runtime`、`packageSet`、`dsh`、`dshPnpm`、`electron`、`packedDsh`、`packedVendor`、`packedLandlock`：目标专属目录。
- `downloads`、`pnpmStore`：跨目标共享缓存目录。

## 稳定错误

- `desktop build paths: unsupported target <name>`：目标不在固定集合内。
- `DSH_DESKTOP_PACKAGE_CACHE_DIR` 校验错误：缓存目录不是非空绝对路径或含 NUL。

## 整体保证

- 每个目标的全部 mutable 目录互不重叠；目标名完整出现在目标专属路径中。
- 共享缓存目录不位于任何目标专属目录下。
- `linux-x64` 映射为平台 `linux`、架构 `x64`，并与其它目标一样获得独立目录。
- 无签名与跳过公证模式分别使用独立产物目录和可识别后缀。
- 未识别的目标不会被静默映射到其它目标。
