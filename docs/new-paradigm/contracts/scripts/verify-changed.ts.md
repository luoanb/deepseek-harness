# 局部改动验证命令（`scripts/verify-changed.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`scripts/verify-changed.ts`
>
> 所属产品能力：仓库工程效率
>
> 上位依据：《代码契约规则》、ITR-20261208-002
>
> 适用范围：本地迭代中按工作区 diff 选择验证范围
>
> 下位产物：实现、`scripts/verify-changed.spec.ts`、`package.json` 的 `verify:changed` 入口
>
> 变更依据：[`ITR-20261208-002-局部改动验证入口`](../../iterations/ITR-20261208-002-局部改动验证入口.md) · [`BIN-20261208-002-局部改动验证入口`](../../inputs/BIN-20261208-002-局部改动验证入口.md) 输入 001～004

## 文件定位

- 文件角色：按改动范围选择验证步骤的命令行入口。
- 所属组件：仓库脚本（构建与门禁工具）。
- 核心对象：变更文件、workspace 包归属、验证计划。
- 协作对象：`git` 工作区状态、`pnpm ls` 工作区清单、`typescript-compiler.ts`、vitest、`run-oxlint.ts`、`verify-translation-pairing.ts`。

## 作用

开发者和 Agent 在局部改动后，只对改动所属的 workspace 包执行类型检查、测试与 lint；仓库级文件仍回退到两个聚合程序，成对文档继续检查双语一致性。

## 职责边界

负责：
- 把工作区 diff 映射到所属 workspace 包。
- 生成并执行类型检查、测试、lint、配对检查的受影响范围。
- 报告每个步骤的耗时与结果，并以子步骤失败决定退出码。

不负责：
- 打包、构建产物与桌面应用。
- 修改 CI 门禁范围或替代全量聚合。
- 判断改动语义是否正确。

## 外部操作

`pnpm run verify:changed [-- --base <git-ref>] [--plan]`

- 输入条件：在仓库根目录运行，工作区存在未提交改动。
- 输出语义：`--plan` 只打印计划；否则依次执行类型检查、测试、lint、配对检查。
- 操作级错误：git 命令失败、`pnpm ls` 失败或返回空清单、未知命令行参数。

## 公共类型

`VerificationPlan`：受影响包、编译项目、测试目标、lint 文件、成对 Markdown、未归属文件。测试依赖该结果做纯函数断言。

## 稳定错误

- git 失败：携带 git 的标准错误输出并以非零退出。
- 工作区清单缺失或为空：明确错误，不静默跳过。
- 未知参数：参数解析错误，非零退出。

## 整体保证

- 无改动时不执行任何步骤并以 0 退出。
- 只执行计划列出的步骤；步骤按类型检查、测试、lint、配对的顺序执行。
- 仓库根清单不参与包归属，仓库级文件不作为任何包的文件处理。
- 任一步骤失败时，最终退出码非零。

## 跨文件依赖

- `scripts/typescript-compiler.ts`：解析并启动所选编译器，避免与仓库编译器选择规则分叉。
- `scripts/run-oxlint.ts`：以仓库脚本配置执行 lint，保持与门禁一致的规则来源。
- `scripts/verify-translation-pairing.ts`：成对文档的一致性检查。
