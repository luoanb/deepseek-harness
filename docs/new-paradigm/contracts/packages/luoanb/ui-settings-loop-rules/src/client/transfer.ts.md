# 规则导入导出（`transfer.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/transfer.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-003
>
> 适用范围：版本化交换信封的导出、解析校验、覆盖/追加合并与冲突 id 改名
>
> 下位产物：实现代码与 `tests/transfer.client.spec.ts`
>
> 变更依据：[`ITR-20261212-003`](../../../../../../iterations/ITR-20261212-003-规则导入导出.md)

## 文件定位

- 文件角色：纯数据模块，无 React、无 Context、无剪贴板与文件 I/O。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：`TransactionDocument` 对应的导出函数、`TransferIssue`、`ImportMode`、`MergeResult`。
- 协作对象：`drafts.ts` 提供草稿类型、字段/运算符枚举与 `serializeRules`；控制器调用本模块完成暂存。

## 作用

把选中的规则草稿序列化为带 `kind` 与 `version` 的 JSON 信封，并在导入时严格校验信封与每条规则；通过后按覆盖或追加合并成新的草稿表，冲突 id 获得数字后缀而不丢失数据。

## 职责边界

负责：

- `exportDocument(rules)`：输出 `{ kind: 'dsh-loop-rules', version: 1, rules: [...] }` 的稳定 JSON 文本，规则使用宿主接受的数值操作数。
- `parseDocument(text)`：解析并校验 `kind`、`version`、`rules` 与每条规则（id、text、when、操作数）；收集全部错误，任一条非法则整体拒绝。
- `mergeRules(current, incoming, mode)`：`overwrite` 替换整表；`append` 保留现有规则并追加，冲突 id 加 `-2`、`-3` 后缀，返回改名数量。

不负责：

- 校验通过后的脏标记、选中项与错误文案；由控制器与页面负责。
- 读写设置命名空间；由控制器负责。
- 剪贴板写入；由页面调用共享原语。

## 外部操作

- `exportDocument(rules: readonly RuleDraft[]): string` — 调用方须先保证规则可保存；输出以换行结尾。
- `parseDocument(text: string): ParsedDocument` — 失败时返回 `{ ok: false, issues }`，`issues` 至少包含首个可定位原因。
- `mergeRules(current, incoming, mode): MergeResult` — 不修改入参；入参规则视为已通过 `parseDocument` 校验。

## 公共类型

- `ImportMode = 'overwrite' | 'append'`。
- `TransferErrorCode = 'json' | 'kind' | 'version' | 'newer' | 'rules' | 'empty' | 'rule' | 'field' | DraftErrorCode`。
- `TransferIssue = { code, index?, ruleId?, version? }`，`index` 为 0 基规则下标。
- `ParsedDocument = { ok: true; rules } | { ok: false; issues }`。
- `MergeResult = { rules: RuleDraft[]; renamed: number }`。

## 稳定错误

- 非 JSON、非对象、`kind` 不符、`version` 缺失/非整数/高于当前版本、`rules` 非数组、空数组、规则字段非法各自给出独立错误码；导入端不得静默忽略未知版本或字段。
- 同一文档内的重复 id 按先出现者记录为 `duplicate`。

## 整体保证

- 导出再导入同一张表，在 `overwrite` 下得到与导出时等价的草稿表（数值操作数转为编辑文本）。
- 追加合并不修改现有规则，且不产生与现有表或本批次重复的 id。
- 解析与合并不产生任何副作用。

## 依赖

- `./drafts.ts` 的 `RULES_FIELDS`、`RULE_OPS`、`DraftErrorCode`、`RuleDraft`、`ConditionDraft`、`serializeRules`。
- `@deepseek-ai/dsh-util-values` 的 `JsonValue` 类型。

## 变更影响

- 提高 `TRANSFER_VERSION` 必须同时提供旧版本迁移，否则导入端只能拒绝旧文档；页面文案与 README 的格式说明需同步。
- 改名规则变化会改变追加结果的 id，需要同步 `transfer` 与控制器测试。
