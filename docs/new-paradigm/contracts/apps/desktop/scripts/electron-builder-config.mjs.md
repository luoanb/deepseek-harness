# Desktop electron-builder 配置工厂（`electron-builder-config.mjs`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/electron-builder-config.mjs`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：由打包环境生成 electron-builder 配置的外部可观察行为
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-004-桌面图标与窗口关联`](../../../../iterations/ITR-20261207-004-桌面图标与窗口关联.md) · [`BIN-20261207-004-桌面图标与窗口关联`](../../../../inputs/BIN-20261207-004-桌面图标与窗口关联.md) 输入 001；[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：electron-builder 配置的生成工厂。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标平台与架构、产物目录与命名、平台打包目标、签名与更新设置。
- 协作对象：electron-builder、`desktop-build-paths.mjs`、平台签名与更新配置模块。

## 作用

把一个已解析的打包环境转换成 electron-builder 可执行的配置，使 macOS、Windows 与 Linux 各自产出正确格式、命名和资源布局的安装包。

## 职责边界

负责：
- 生成应用标识、产品名、产物命名、输出目录与应用文件清单。
- 为 macOS 配置 DMG/ZIP、签名、公证与更新信息。
- 为 Windows 配置 NSIS、签名、安装器界面与 asar 解包。
- 为 Linux 配置 AppImage 与 deb、scalable SVG 图标、分类、可执行文件名与桌面名称同步。
- 在无签名本地构建中省略更新策略与更新源。

不负责：
- 下载或准备 Electron、dsh 与 runtime。
- 执行 electron-builder 命令。
- 上传产物或生成发布记录。

## 外部操作

`createElectronBuilderConfig(env?: NodeJS.ProcessEnv, hostPlatform?: NodeJS.Platform, hostArch?: string, preparedRuntime?: string, preparedRuntimeVersion?: string) -> object`

- 输入条件：`DSH_DESKTOP_TARGET_PLATFORM`、`DSH_DESKTOP_TARGET_ARCH` 与 `DSH_DESKTOP_UNSIGNED` 合法。
- 输出语义：返回包含平台配置、产物命名、输出目录、文件清单和钩子的 electron-builder 配置对象。
- 操作级错误：无签名标志或跳过公证标志无效；跳过公证用于无签名或非 macOS 构建。

## 稳定错误

- `desktop package: DSH_DESKTOP_UNSIGNED must be 0 or 1`
- `desktop package: DSH_DESKTOP_MACOS_SKIP_NOTARIZATION must be 0 or 1`
- `Skipping notarization requires a signed macOS build`

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 解析目标构建路径与产物输出目录
  failure: 目标或缓存目录无效时配置生成失败
- target_source: apps/desktop/scripts/desktop-package-environment.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-package-environment.mjs.md
  type: data-reference
  required: true
  interaction: 读取已选择的目标构建环境
  failure: 环境缺失时无法生成平台配置
```

## 整体保证

- 同一目标在正式与无签名模式下使用不同的产物目录，并以文件名后缀区分本地产物。
- Linux 目标生成 AppImage 与 deb，使用 `resources/icon.svg` 安装到 `hicolor/scalable/apps`，固定可执行文件名，并让桌面条目名称来自 `package.json` 的 `desktopName`，不要求签名、公证或更新源。
- Linux 本地无签名构建不解析强制更新策略，也不写入更新源。
- macOS 与 Windows 的产物格式、签名、公证、安装器与更新配置保持不变。
- 所有平台使用同一产物命名模板 `deepseek-harness-${version}-${os}-${arch}${suffix}.${ext}`。
