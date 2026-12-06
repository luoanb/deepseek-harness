# Desktop 已准备运行时冒烟（`smoke-prepared-runtime.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/smoke-prepared-runtime.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：已准备或已归档运行时的真实启动与转换冒烟
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Desktop 运行时载荷的实际启动冒烟器。
- 所属组件：Desktop 打包脚本。
- 核心对象：运行时根目录、目标 Electron 可执行文件、资源运行时目录、运行时描述符。
- 协作对象：`runtime-tree.ts`、`smoke-runtime.ts`、`verify-runtime-archive.ts`、`node-environment.ts`。

## 作用

用目标 Electron 可执行文件启动真实运行时，校验归档完整性与 Host 组合，并完成 Office 转换等关键路径后清理临时环境，让打包交付基于可运行证据。

## 职责边界

负责：
- 在隔离临时缓存中启动冒烟载荷。
- 对归档运行时校验完整性。
- 启动 Host、验证关键能力并等待退出。
- 失败时转发子进程 stdout 与 stderr。

不负责：
- 生成运行时或产物。
- 签名校验。
- 替换目标平台或架构。

## 外部操作

`smokePreparedRuntime(root: string, node: string, resourcesRuntime: string, descriptor: DesktopRuntimeDescriptor) -> Promise<void>`

- 输入条件：`descriptor` 已按所选目标校验。
- 输出语义：归档、载荷、Host 启动、Office 转换与清理全部完成后返回。
- 操作级错误：归档无效、子进程超时或非零退出、Host 冒烟失败。

## 稳定错误

- 子进程失败：转发原始输出并原样抛出。
- 归档或运行时描述符校验错误：来自对应校验模块。

## 整体保证

- 冒烟使用私有的原生缓存与 Harness 目录，不污染用户环境。
- Windows 签名环境变量在冒烟前被移除。
- 无论成功或失败，临时缓存都会被删除。
- 目标平台或架构由调用方传入的描述符约束，不从构建机推断。
