# Desktop 运行时载荷冒烟夹具（`runtime-payload-smoke.mjs`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/tests/fixtures/runtime-payload-smoke.mjs`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001、ITR-20261207-002
>
> 适用范围：目标 Electron Node 运行时下的运行时载荷冒烟
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-002-Linux图片解码支持`](../../../../../iterations/ITR-20261207-002-Linux图片解码支持.md) · [`BIN-20261207-002-Linux图片解码支持`](../../../../../inputs/BIN-20261207-002-Linux图片解码支持.md) 输入 001–002

## 文件定位

- 文件角色：在目标 Electron Node 运行时中执行的载荷冒烟夹具。
- 所属组件：Desktop 打包冒烟。
- 核心对象：已物化的 dsh 运行时目录、资源运行时目录、运行时描述符。
- 协作对象：`smoke-prepared-runtime.ts`、`pnpm-smoke.mjs`。

## 作用

以目标 Electron 的 Node 模式加载运行时依赖，校验 pnpm、原生模块、HTML 转换、PTY、文本搜索等关键载荷，并用退出码向打包流程提供证据。

## 职责边界

负责：
- 校验运行时描述符与当前进程的 Node 版本、平台、架构一致。
- 逐项验证关键载荷并输出阶段标记。
- 在所有目标平台验证 sharp 的图片解码与编码。

不负责：
- 生成运行时或安装依赖。
- 启动 Host 或执行 Office 转换。
- 修改打包模式或签名状态。

## 外部操作

`electron --expose-internals runtime-payload-smoke.mjs <runtime> [resourcesRuntime] -> void`

- 输入条件：运行时目录已按目标平台物化。
- 输出语义：全部检查通过时以 0 结束，并输出包含各项能力的 JSON。
- 操作级错误：断言失败、载荷缺失或子进程异常时以非零状态结束。

## 稳定错误

- 版本、平台或架构不匹配：断言失败。
- 原生模块缺失或行为不符：断言失败。
- sharp 解码或编码失败：断言失败，包括 Linux 上的符号冲突。

## 整体保证

- macOS、Windows 与 Linux 都验证 sharp 编解码。
- Linux 依赖附件图片处理声明的补丁版 sharp，不再加载与系统 GLib 冲突的原生 libvips。
- 临时目录在退出前删除。
