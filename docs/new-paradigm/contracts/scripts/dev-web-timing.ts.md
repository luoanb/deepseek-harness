# Web 开发循环耗时测量命令（`scripts/dev-web-timing.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`scripts/dev-web-timing.ts`
>
> 所属产品能力：仓库工程效率
>
> 上位依据：《代码契约规则》、ITR-20261208-005
>
> 适用范围：本地 Web 开发循环的启动耗时与热更新耗时测量
>
> 下位产物：实现、`scripts/dev-web-timing.spec.ts`、`package.json` 的 `dev:web:timing` 入口、`docs/development.md` 与 `docs/development.zh.md` 的使用说明
>
> 变更依据：[`ITR-20261208-005-Web开发启动与热更新时间测量`](../../iterations/ITR-20261208-005-Web开发启动与热更新时间测量.md) · [`BIN-20261208-007-Web开发启动与热更新时间测量`](../../inputs/BIN-20261208-007-Web开发启动与热更新时间测量.md) 输入 001～002

## 文件定位

- 文件角色：测量 `dev:web` 启动与热更新耗时的命令行入口。
- 所属组件：仓库脚本（开发循环工具）。
- 核心对象：启动就绪时刻、单次源码编辑到产物生效的耗时、被测探针（源文件、字面量、产物）。
- 协作对象：`scripts/dev-web.ts`、`dsh web` 的就绪行、被测包 `lib/client.js`。

## 作用

开发者或 Agent 需要知道 Web 开发循环当前快慢时，用一条命令得到一个启动耗时和若干次热更新耗时，而不是凭体感判断。测量走的路径与人工编辑一致：改源码、等类型产物、等 tsdown bundle、等 Host 广播重载。

## 职责边界

负责：
- 启动 `dev:web` 并解析 `dsh web: <url>` 就绪行，给出启动耗时。
- 按 `--rounds` 次改写探针字面量，测到标记出现在指定产物为止。
- 无论正常结束、异常还是 SIGINT/SIGTERM，都还原被测源文件。
- 输出人读报告，并按 `--json` 写出机器可读结果。

不负责：
- 判断产物是否被浏览器真正应用；它只确认标记进入 bundle。
- 修改 `dev:web` 的构建与重建阶段，或替代 `dev:web` 的日常使用。
- 在产物树上与其他构建并行；探测不隔离写盘范围。

## 外部操作

`pnpm run dev:web:timing [--rounds <n>] [--skip-build] [--json <path>] [--home <path>] [--timeout <ms>] [--probe-source <file> --probe-needle <字面量> --probe-artifact <file>] [dev-web 参数]`

- 输入条件：仓库根目录运行；产物树可由 `dev:web` 自行构建或被 `--skip-build` 复用；探针字面量在被测源文件中恰好出现一次；不传 `--home` 时使用临时 Harness home 并在结束后删除。
- 输出语义：先打印就绪 URL 与启动耗时，再逐次打印热更新耗时，最后给中位数、最小值和最大值。
- 操作级错误：`--rounds`、`--timeout` 非正整数；探针字面量缺失或重复；等待就绪或等待标记超时；`dev:web` 在就绪前退出。

## 公共类型

`TimingProbe`：被测源文件、必须唯一出现的字面量、必须收到标记的产物。`TimingArguments`：解析后的命令行。`TimingReport`：启动耗时、每次热更新耗时、探针路径、就绪 URL 与所用 Harness home。测试依赖这些类型对纯函数做断言。

## 稳定错误

- 字面量出现次数不是 1：明确错误，不猜测替换位置。
- 就绪或标记超时：错误携带被测产物路径与超时毫秒数。
- `dev:web` 提前退出：错误携带其退出码与已捕获输出。

## 整体保证

- 启动耗时与热更新耗时都取自同一进程内的单调时钟，单位毫秒。
- 每轮标记带轮次与本次运行唯一后缀，上一轮残留不会命中下一轮。
- 每轮的标记带轮次与本次运行唯一后缀，因此不等待上一轮标记消失：还原源码后立即进入下一轮，重建合并不会把上一轮的标记算进本轮。
- 任一环节失败时，最终退出码非零，且仍执行源码还原。

## 跨文件依赖

- `scripts/dev-web.ts`：被测的开发循环本体，参数解析与阶段顺序以它为准。
- `apps/cli/src/bin.ts`：`dsh web` 就绪行的来源，正则与 `apps/web/tests/hmr-live.e2e.ts` 一致。
- `packages/client/ui-conversation/src/client/locales.ts`：默认探针源文件；默认字面量变化时同步更新 `DEFAULT_PROBE`。
