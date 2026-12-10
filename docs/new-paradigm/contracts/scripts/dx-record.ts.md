# 回路运行记录器（`scripts/dx-record.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`scripts/dx-record.ts`
>
> 所属产品能力：仓库工程效率
>
> 上位依据：《代码契约规则》、ITR-20261210-001
>
> 适用范围：一次反馈回路运行记录的构造、脱敏与追加写入
>
> 下位产物：实现、`scripts/dx-record.spec.ts`、`verify:changed`、`build:artifacts` 与 `dev:web` 的调用
>
> 变更依据：[`ITR-20261210-001-内环开发者体验`](../../iterations/ITR-20261210-001-内环开发者体验.md) · [`BIN-20261210-001-内环开发者体验`](../../inputs/BIN-20261210-001-内环开发者体验.md) 输入 001～006

## 文件定位

- 文件角色：把一次回路测量写成一条可复盘的历史记录。
- 所属组件：仓库脚本（开发循环工具）。
- 核心对象：运行记录、比较条件、改动标识。
- 协作对象：各命令在结束时传入本次结果；`scripts/dx-report.ts` 读取历史。

## 作用

命令在自己的运行结束时留下一条记录，事后可以按时间、回路、改动取回并比较多次结果。记录字段沿用 OpenTelemetry 的属性名，写入前脱敏，追加到本地历史文件，不覆盖既有记录。

## 职责边界

负责：
- 构造记录：运行标识、时间、回路、总时长、分段、结果、退出码、比较条件、改动、备注。
- 读取 `DSH_DX_RECORD` 开关；`0` 时不写入。
- 探测比较条件：产物缓存状态、版本库版本与工作区改动数、主机、平台、运行时。
- 写入前脱敏查询串里的凭据。
- 按本机时区的月份分片追加 JSONL。

不负责：
- 测量回路本身。
- 聚合统计、查询与展示。
- 判断数值是否合格，或决定是否阻断。
- 服务端上报。

## 外部操作

`recordRun(root, input) -> { record, path }`

- 输入条件：`root` 为仓库根目录；`input` 含回路、总时长、结果、退出码、分段、备注与转发参数。
- 输出语义：返回写入的记录与历史文件路径；同一次调用只追加一行。
- 操作级错误：历史目录不可写、版本库信息读取失败。

`recordSideEffect(root, input) -> void`

- 输入条件：命令已产生自己的结果。
- 输出语义：开启时构造并追加一条记录；记录失败时向标准错误输出一行告警，不改变命令结果。
- 操作级错误：无；错误只体现为告警。

`dxRecordingEnabled(env) -> boolean`

- 输出语义：只有 `DSH_DX_RECORD=0` 返回 `false`。

`collectContext(root) -> DxContext`

- 输出语义：本次运行的比较条件，供记录与报告共同使用。
- 操作级错误：版本库信息读取失败。

## 公共类型

- `LoopId`：`dev`、`verify`、`build`、`product`。`LOOP_IDS`：全部回路。`DX_RECORD_ENV`：开关变量名。`DxPhase`：分段名与毫秒数。
- `DxChange`：工作区内容标识、版本库版本、工作区是否有改动、改动文件数。
- `DxContext`：改动、缓存状态、主机、平台、运行时。
- `DxRecordInput`：一次运行的结果输入。
- `DxRecord`：一条历史记录，含 `schemaVersion`、`runId`、`recordedAt`、`loop`、`durationMs`、`result`、`exitCode`、`phases`、`attributes`、`change`、`notes`。

## 稳定错误

- 历史目录不可写：`recordRun` 抛出携带目标路径的错误；`recordSideEffect` 把它降为一行告警。
- 版本库信息读取失败：错误携带失败的 git 参数与标准错误。

## 整体保证

- 追加写：既有记录字节不被覆盖、截断或重排。
- 脱敏先于写入：备注中的查询串凭据不进入历史文件。
- 记录含 `schemaVersion`，读取方可以判断格式版本。
- `recordSideEffect` 只在 `DSH_DX_RECORD` 不为 `0` 时写入，且失败从不改变调用方的退出码。
- `runId` 在同一次运行内唯一；`recordedAt` 为 ISO 8601 时间。
- 分段顺序与测量结果一致，不重排、不补零。
- 同一工作区状态得到同一 `change.id`；跟踪内容或未跟踪文件内容变化后得到不同标识。

## 文件内关系

`recordRun` 先调用 `collectContext` 与 `buildRecord`，再追加写入；`buildRecord` 不读写文件，只组合输入与上下文。

## 跨文件依赖

- `scripts/verify-changed.ts`、`scripts/build.ts`、`scripts/dev-web.ts`：同步调用 `recordSideEffect`，传入本次运行结果。
