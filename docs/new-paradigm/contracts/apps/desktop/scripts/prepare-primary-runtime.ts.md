# Desktop 主运行时准备与校验（`prepare-primary-runtime.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/prepare-primary-runtime.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：Desktop 目标主运行时的准备与载荷校验
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：共享主运行时构建器在 Desktop 组件中的包装器。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标名、主运行时目录、下载缓存、运行时清单。
- 协作对象：仓库级 `primary-runtime/prepare.ts`、`tool-workspace-dependencies`、`desktop-build-paths.mjs`。

## 作用

按 Desktop 当前打包目标准备主运行时，并在目标与构建机一致时执行原生载荷冒烟，确保 Desktop 携带的主运行时符合目标平台与架构。

## 职责边界

负责：
- 从目标构建环境读取目标准备路径、下载缓存与软件版本。
- 调用共享构建器准备主运行时。
- 在未推迟冒烟时校验主运行时清单并执行冒烟。

不负责：
- Electron 分发准备。
- 产物打包或签名。
- 跨平台模拟执行另一架构的载荷。

## 外部操作

`preparePrimaryRuntime(options?: { deferSmoke?: boolean }) -> Promise<void>`

- 输入条件：当前环境已解析受支持目标。
- 输出语义：目标 `runtime/primary-runtime` 已准备；未推迟时冒烟通过。
- 操作级错误：主运行时清单缺少 Python 包、node 或 pnpm；共享构建或冒烟失败。

## 稳定错误

- `primary runtime: missing Python distribution versions; prepare the payload before running its smoke checks.`
- `primary runtime: the Desktop payload must declare node and pnpm components.`

## 整体保证

- 准备路径与目标名来自同一已解析目标。
- 目标平台或架构与构建机不一致时跳过原生冒烟，而不是假装通过。
- 推迟冒烟只由调用方显式请求，默认执行校验。
