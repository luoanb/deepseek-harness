# Desktop 运行时树清单与完整性（`runtime-tree.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/src/runtime-tree.ts`
>
> 所属产品能力：桌面客户端运行时交付
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：运行时描述符的写入、读取、共享包记录与构建期完整性校验
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 运行时目录的描述符与完整性记录模块。
- 所属组件：Desktop 主进程运行时。
- 核心对象：`desktop-runtime.json`、运行时文件清单、共享包记录、发布版本。
- 协作对象：运行时准备、electron-builder 钩子、打包后冒烟。

## 作用

把一个已物化的运行时目录封存为可校验的描述符，使打包过程和已安装应用能够确认运行时文件、版本、平台与共享包没有被替换或遗漏。

## 职责边界

负责：
- 为运行时目录生成文件路径、字节数、SHA-256 与可执行权限清单。
- 写入和读取 `desktop-runtime.json`。
- 校验共享包清单、版本、平台与架构、文件完整性。
- 拒绝路径穿越、重复共享包和不支持的目录项。

不负责：
- 下载或生成运行时文件。
- 执行签名。
- 判断产品版本策略。

## 外部操作

`runtimePath(root: string, path: string) -> string`

`inventoryDesktopRuntime(root: string) -> DesktopRuntimeFile[]`

`writeDesktopRuntime(root, release, sharedNames, target?) -> DesktopRuntimeDescriptor`

`writeDesktopRuntimeAsync(root, release, sharedNames, target?) -> Promise<DesktopRuntimeDescriptor>`

`readDesktopRuntime(root: string) -> DesktopRuntimeDescriptor`

`verifyDesktopRuntime(root, expectedVersion, target?) -> Promise<DesktopRuntimeDescriptor>`

- 输出语义：描述符包含 schema、release、平台与架构、共享包与排序后的文件清单；校验通过时返回描述符。
- 操作级错误：无效相对路径、无效共享包、描述符无效、版本不匹配、平台或架构不兼容、完整性不一致。

## 公共类型

`DesktopRuntimeDescriptor`
- `schemaVersion`：当前为 `1`。
- `release`：shell、dsh、Host 与可执行文件版本。
- `platform`、`arch`：目标执行环境。
- `sharedPackages`：名称、版本与相对路径。
- `files`：路径、字节数、SHA-256 与可执行标志。

## 稳定错误

- `desktop runtime: invalid relative path ...`
- `desktop runtime: invalid descriptor`
- `desktop runtime: missing or mismatched <package>`
- `desktop runtime: invalid descriptor or incompatible platform/architecture`
- `desktop runtime: integrity verification failed`

## 整体保证

- 文件清单按路径排序，且不包含描述符自身。
- 共享包路径固定为 `node_modules/<name>`，名称唯一且版本为有效 semver。
- Windows 上不比较 Unix 可执行权限。
- 校验目标必须显式匹配描述符的平台与架构。
- 读取只验证结构与记录一致性，构建期完整性由 `verifyDesktopRuntime` 完成。
