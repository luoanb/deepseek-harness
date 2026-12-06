# Desktop 打包后运行时冒烟（`smoke-packaged-runtime.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/smoke-packaged-runtime.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：打包产物中的应用布局、运行时校验与冒烟结果
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：打包产物完整性与启动能力的冒烟检查脚本。
- 所属组件：Desktop 打包脚本。
- 核心对象：目标产物目录、应用可执行文件、打包后的 dsh 运行时。
- 协作对象：`desktop-build-paths.mjs`、`runtime-tree.ts`、`smoke-prepared-runtime.ts`、Windows 签名校验。

## 作用

在 electron-builder 产出应用后，按目标平台定位已打包应用，校验其运行时清单并实际执行冒烟检查，防止不可启动或运行时不完整的产物通过打包。

## 职责边界

负责：
- 按目标选择已打包应用的目录、资源目录与可执行文件。
- 校验打包后的 dsh 运行时声明与版本。
- 对签名 Windows 产物校验代码签名。
- 运行打包后运行时冒烟检查。

不负责：
- 生成产物或修改应用文件。
- 上传、安装或更新。
- 判断签名凭据来源。

## 外部操作

`pnpm exec tsx scripts/smoke-packaged-runtime.ts [--unsigned] [--skip-notarization] -> void`

- 输入条件：当前环境已解析受支持目标，且目标产物已生成。
- 输出语义：冒烟通过时以 0 结束。
- 操作级错误：产物布局缺失、运行时清单无效、签名校验失败或冒烟失败。

## 稳定错误

- 运行时清单缺失或版本不匹配：校验错误来自 `runtime-tree`。
- Windows 签名校验失败：签名为必需但无效。
- 打包后运行时冒烟失败：以非零状态结束。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/desktop-build-paths.mjs
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/desktop-build-paths.mjs.md
  type: synchronous-call
  required: true
  interaction: 解析目标产物目录与目标平台
  failure: 无法定位产物时冒烟失败
- target_source: apps/desktop/src/runtime-tree.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/src/runtime-tree.ts.md
  type: synchronous-call
  required: true
  interaction: 读取并校验打包后的运行时
  failure: 运行时无效时冒烟失败
- target_source: apps/desktop/scripts/smoke-prepared-runtime.ts
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/smoke-prepared-runtime.ts.md
  type: synchronous-call
  required: true
  interaction: 执行应用冒烟
  failure: 冒烟失败时以非零状态结束
```

## 整体保证

- macOS 从 `.app/Contents` 定位资源与可执行文件，Windows 从 `win-unpacked` 定位，Linux 从 `linux-unpacked` 定位。
- Linux 使用 electron-builder 约定的固定可执行文件名定位应用。
- 无签名模式读取无签名产物目录，正式模式读取正式产物目录。
- Windows 仅在签名模式下执行签名校验。
- 任意校验失败都会使打包命令失败，不会静默通过。
