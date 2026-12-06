# Desktop 运行时准备（`prepare-runtime.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/prepare-runtime.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：目标 Electron 分发、主运行时、CLI 与版本清单的准备结果
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 一次打包所需的本地运行时准备脚本。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标平台与架构、Electron 分发、主运行时、CLI、版本清单。
- 协作对象：`@electron/get`、`prepare-primary-runtime.ts`、`prepare-cli.ts`、`prepare-command-link.ts`、`desktop-build-paths.mjs`。

## 作用

为一个已选目标准备好打包所需的 Electron 可执行环境、主运行时、CLI 入口与版本清单，使 electron-builder 可以只消费已准备的本地资源。

## 职责边界

负责：
- 按目标平台与架构下载并解压 Electron。
- 读取 Electron 内嵌 Node 版本。
- 准备主运行时并读取 pnpm 版本。
- 准备 CLI 与平台命令链接。
- 写入 `runtime/versions.json`。

不负责：
- 选择打包目标或产物格式。
- 签名、公证或上传。
- 启动打包后的应用。

## 外部操作

`pnpm run prepare:runtime [-- --defer-primary-runtime-smoke] -> runtime/versions.json`

- 输入条件：当前环境已解析出受支持目标，且打包运行目录可写。
- 输出语义：目标 `runtime` 目录包含 Electron、`primary-runtime`、`bin`、`cli` 与 `versions.json`。
- 操作级错误：Electron 下载或解压失败；主运行时准备或冒烟失败；主运行时清单缺少 pnpm 版本。

## 稳定错误

- `desktop runtime: primary-runtime manifest has no pnpm version`：主运行时清单缺少 pnpm 版本。
- 底层下载、解压或子步骤失败：以非零状态结束并保留打包运行事件。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 解析目标运行时、Electron 与下载缓存目录
  failure: 目标无效时无法准备运行时
- target_source: apps/desktop/scripts/prepare-primary-runtime.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/prepare-primary-runtime.ts.md
  type: synchronous-call
  required: true
  interaction: 准备目标主运行时
  failure: 主运行时准备失败时终止
```

## 整体保证

- 运行时目录在每次执行开始时被清空，避免混入上一目标的残留文件。
- 下载的 Electron 平台与架构来自同一已解析目标。
- 在 Linux 目标上从解压目录运行 `electron` 可执行文件读取 Node 版本。
- macOS 目标额外生成平台命令链接；Linux 与 Windows 不做该链接。
- `versions.json` 只在全部准备步骤成功后写入。
