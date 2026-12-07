# Desktop 运行时 Host 冒烟（`smoke-runtime.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/smoke-runtime.ts`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：已物化桌面运行时的 Host 启动与关键能力冒烟
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002；同步上游 [`ITR-20261208-001-同步上游alpha.4`](../../../../iterations/ITR-20261208-001-同步上游alpha.4.md) 改以选项对象构造 Host，冒烟保证不变

## 文件定位

- 文件角色：Desktop 运行时的 Host 级冒烟器。
- 所属组件：Desktop 打包冒烟。
- 核心对象：运行时根目录、目标 Electron 可执行文件、隔离的 Harness 主目录、插件 profile。
- 协作对象：`createPluginProfile`、`DesktopHostProcess`、`runtime-tree.ts`、`tool-workspace-dependencies`。

## 作用

在隔离主目录中启动真实 Host，验证 CLI 离线插件安装与移除、前端页面、外部插件、远程插件安装、打包 Office 技能加载，以及 Office 渲染、转换与重算，为打包交付提供端到端证据。

## 职责边界

负责：
- 创建隔离主目录与插件 profile，避免读取用户 Harness 数据。
- 用目标 Electron 的 Node 模式执行 CLI 插件操作。
- 通过 HTTP 安装本地插件并验证其路由生效。
- 在无 HMR 而需要重启时重启 Host 后继续验证。
- 执行 Office 技能与文档往返检查。

不负责：
- 生成运行时或安装包。
- 判断签名与公证状态。
- 修改产品插件管理语义。

## 外部操作

`smokeDesktopRuntime(root, node, runtime, environment, resourcesRuntime) -> Promise<void>`

- 输入条件：运行时已按目标平台物化，且描述符已验证。
- 输出语义：全部检查通过并完成清理后返回。
- 操作级错误：CLI 操作失败、Host 启动超时、前端或插件路由不可用、Office 技能或转换失败。

## 稳定错误

- CLI 未安装或未移除本地插件：明确错误。
- Host 就绪超过 120 秒：超时错误。
- 插件安装未生效且安装结果不是 `restart-required`：附带安装结果失败。
- 重启后插件路由仍不可用：附带安装结果失败。
- Office 技能或转换输出无效：附带具体结果失败。

## 整体保证

- 冒烟主目录、缓存与 profile 与用户环境隔离。
- 插件安装结果表示需要重启时，重启 Host 再检查安装后的路由；这覆盖 inotify 实例受限等无法启动 HMR 的环境。
- 无论成功或失败，Host 停止且隔离主目录被删除。
