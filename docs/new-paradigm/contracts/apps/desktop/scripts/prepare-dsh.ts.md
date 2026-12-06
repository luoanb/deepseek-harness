# Desktop 生产运行时物化（`prepare-dsh.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/prepare-dsh.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：为目标安装包生成 dsh 生产运行时目录
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 生产运行时的物化脚本。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标 Electron 可执行文件、目标运行时目录、pnpm 构建状态目录、核心包集合。
- 协作对象：`desktop-build-paths.mjs`、`runtime-tree.ts`、`prepare-primary-runtime.ts`、`smoke-prepared-runtime.ts`、`desktop-release-environment.mjs`。

## 作用

按目标平台物化 dsh 生产运行时：安装生产依赖、过滤目标平台文件、写入运行时描述符，并用目标 Electron 的 Node 模式完成载荷冒烟，使打包产物的运行时基于可运行证据。

## 职责边界

负责：
- 以目标 Electron 可执行文件运行 pnpm 安装与载荷冒烟。
- 按目标平台与架构过滤运行时文件。
- 仅对签名 macOS 构建执行原生签名。
- 清理构建临时目录与 pnpm 构建状态。

不负责：
- 生成 Electron 二进制或主运行时。
- 产出安装包或上传产物。
- 决定签名凭据来源。

## 外部操作

`pnpm exec tsx scripts/prepare-dsh.ts [--defer-runtime-smoke] -> void`

- 输入条件：目标主运行时与包集合已准备完成。
- 输出语义：运行时目录写入并校验完成后以 0 结束。
- 操作级错误：依赖安装失败、文件校验失败、冒烟失败。
- 目标选择：Electron 可执行文件路径按目标平台解析，不使用构建机平台。

## 稳定错误

- 版本不一致：桌面包与 dsh 根包版本必须相同。
- 缺失依赖文件：核心包、Host 私有文件或所需 Office 引擎缺失时失败。
- 载荷冒烟失败：以子进程原始错误失败，并删除未完成的运行时目录。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 解析目标平台、架构、构建目录与 Electron 目录
  failure: 目标不受支持时终止打包
- target_source: apps/desktop/src/runtime-tree.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/runtime-tree.ts.md
  type: synchronous-call
  required: true
  interaction: 写入并校验运行时描述符
  failure: 描述符无效时终止打包
- target_source: apps/desktop/scripts/smoke-prepared-runtime.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/smoke-prepared-runtime.ts.md
  type: synchronous-call
  required: true
  interaction: 执行运行时载荷与 Host 冒烟
  failure: 冒烟失败时终止打包
```

## 整体保证

- Linux x64 使用解压目录中的 `electron` 可执行文件，macOS 使用 `.app` 内可执行文件，Windows 使用 `electron.exe`。
- Linux 与 Windows 的载荷冒烟与打包共用同一运行时目录，不读取 macOS 签名设置。
- 失败时删除未完成的运行时目录，避免后续打包使用半成品。
