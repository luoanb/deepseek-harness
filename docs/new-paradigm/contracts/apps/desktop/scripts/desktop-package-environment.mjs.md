# Desktop 打包环境选择与校验（`desktop-package-environment.mjs`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/desktop-package-environment.mjs`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：本地无签名环境、目标 dotenv 与预设环境、打包前配置校验
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 打包环境的隔离加载与前置校验器。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标平台、打包模式、发布设置与签名凭据。
- 协作对象：`desktop-build-paths.mjs`、`desktop-file-settings.mjs`、发布环境解析器、平台签名设置。

## 作用

为一次打包选择完整、隔离且可校验的构建环境：本地无签名构建使用固定默认值，正式构建从目标平台配置读取发布设置，并在构建开始前报告缺失或冲突的配置。

## 职责边界

负责：
- 为 macOS 与 Linux 的本地无签名构建提供不继承发布凭据的环境。
- 读取 Windows 与 macOS 的目标 dotenv 或预设配置，并校验平台专属覆盖项。
- 在准备或打包前校验应用 ID、npm registry、目标路径、更新策略、自动更新配置与签名凭据。
- 对 Linux 本地打包跳过签名、公证、更新策略与自动更新校验。

不负责：
- 实际读取证书内容、执行签名或发起公证。
- 决定产物格式或 electron-builder 配置。
- 上传或更新源发布。

## 外部操作

`localMacOSPackageEnvironment(environment?: NodeJS.ProcessEnv) -> NodeJS.ProcessEnv`

- 输出语义：返回移除发布凭据后的本地无签名环境，并写入标准应用 ID 与 `DSH_DESKTOP_UNSIGNED=1`。
- 复用说明：Linux 本地无签名打包使用同一环境选择结果。

`loadDesktopPackageEnvironment(platform: 'win32' | 'darwin', environment?: NodeJS.ProcessEnv, appRoot?: string, options?: { unsigned?: boolean, prepareOnly?: boolean }) -> NodeJS.ProcessEnv`

- 输入条件：平台为 Windows 或 macOS。
- 输出语义：返回仅包含目标平台允许字段的隔离环境。
- 操作级错误：平台专属压缩覆盖项用于错误平台或取值无效；预设名或配置目录无效；预设部署名不匹配。

`validateDesktopPackageEnvironment(environment: NodeJS.ProcessEnv, target: { platform: 'win32' | 'darwin' | 'linux', arch: string }, options?: { unsigned?: boolean, prepareOnly?: boolean, skipNotarization?: boolean }) -> void`

- 输入条件：Linux 目标必须为无签名模式。
- 输出语义：配置有效时返回，不产生副作用。
- 操作级错误：应用 ID、registry、目标路径、更新策略、自动更新配置或签名凭据无效；Linux 目标不是无签名模式。

## 稳定错误

- `desktop package: PACKAGE_WINDOWS_COMPRESSION_LEVEL requires Windows and a choice of 3 or 7`
- `desktop package: PACKAGE_MACOS_ZIP_COMPRESSION_LEVEL requires macOS`
- `desktop package: preset must be test or production`
- `desktop package: DSH_PACKAGING_CONFIG_DIR must be an absolute directory`
- `desktop package: linux-x64 requires an unsigned local package`
- 发布设置、签名凭据或更新配置的既有校验错误保持不变。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 校验目标构建路径与环境中的缓存目录
  failure: 路径无效时终止打包
- target_source: apps/desktop/scripts/desktop-policy-environment.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-policy-environment.mjs.md
  type: synchronous-call
  required: false
  interaction: 非本地无签名的 macOS 与 Windows 构建解析强制更新策略
  failure: 策略无效时终止打包
```

## 整体保证

- 本地无签名环境不会继承进程中的发布凭据或平台签名设置。
- 正式环境只暴露目标平台允许的字段，未选中部署的字段不参与。
- Linux 本地打包不读取 Windows/macOS dotenv，不要求签名、公证或自动更新配置。
- 校验失败发生在 runtime 准备与 electron-builder 执行之前。
- Windows 与 macOS 的既有配置校验结果与错误保持不变。
