# 交付构建命令（`scripts/build.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`scripts/build.ts`
>
> 所属产品能力：仓库工程效率
>
> 上位依据：《代码契约规则》、ITR-20261210-001
>
> 适用范围：交付产物构建、聚合检查与类型检查，以及构建回路记录
>
> 下位产物：实现、`scripts/build.spec.ts`、`package.json` 的 `build` 与 `build:*` 入口
>
> 变更依据：[`ITR-20261210-001-内环开发者体验`](../../iterations/ITR-20261210-001-内环开发者体验.md) · [`BIN-20261210-001-内环开发者体验`](../../inputs/BIN-20261210-001-内环开发者体验.md) 输入 001～008

## 文件定位

- 文件角色：构建与检查命令的命令行入口。
- 所属组件：仓库脚本（构建与门禁工具）。
- 核心对象：构建范围、门禁图、构建记录。
- 协作对象：`scripts/run-gates.ts` 的门禁调度、`scripts/typescript-compiler.ts`、`scripts/dx-record.ts`。

## 作用

开发者和 Agent 用一条命令产出可分发的产物树（`build:artifacts`）、执行聚合检查（`build:check`）或类型检查（`typecheck`）。产物与完整构建结束后，另外留下一条交付回路记录，事后可比较各门禁耗时。

## 职责边界

负责：
- 解析构建范围与选项，组装门禁图并交给 `run-gates` 调度。
- 在产物范围写入客户端构建记录并暂存发布文档。
- 在 `complete` 与 `artifacts` 范围结束时写一条交付回路记录（`DSH_DX_RECORD=0` 关闭）；记录失败只告警，不改变构建退出码。

不负责：
- 单元测试与文档门禁（由 `run-gates` 的其它模式负责）。
- 判断门禁耗时是否可接受。
- 保存产物以外的历史统计；查询由 `dx-report.ts` 负责。

## 外部操作

`pnpm run build [--stage-dsh-docs]`、`pnpm run build:artifacts [--profile <profile>] [--serial]`、`pnpm run build:check`、`pnpm run typecheck [--cross-check]`

- 输入条件：在仓库根目录运行；产物构建需要可解析的编译器与客户端构建环境。
- 输出语义：逐个门禁报告通过或失败与耗时，最后给出汇总；记录返回门禁顺序的耗时。
- 操作级错误：未知参数、编译器选择非法、门禁失败、客户端构建环境缺失。

## 公共类型

`BuildScope`：`complete`、`artifacts`、`check`、`typecheck`。`BuildArguments`：解析后的范围、profile、串行开关、文档暂存与交叉检查。测试依赖这两个类型对参数解析与门禁图做断言。

## 稳定错误

- 未知参数或非法范围：参数解析错误，非零退出。
- 编译器选择非法：在任何步骤开始前失败并说明原因。
- 门禁失败：退出码非零，记录标记为 `failure`。

## 整体保证

- 门禁按依赖图并行执行；`--serial` 时按顺序执行。
- 只有 `complete` 与 `artifacts` 范围写入交付回路记录；`check` 与 `typecheck` 不写。
- 记录中的分段顺序与门禁结果顺序一致，不补零、不重排。
- 记录写入失败只打印告警，构建退出码不变。

## 跨文件依赖

- `scripts/run-gates.ts`：门禁调度与结果来源；本文件向它传入结果观察者。
- `scripts/dx-record.ts`：同步调用 `recordSideEffect` 写入运行记录。
