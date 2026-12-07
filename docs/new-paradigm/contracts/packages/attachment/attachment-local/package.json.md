# 附件图片处理依赖（`attachment-local/package.json`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/attachment/attachment-local/package.json`
>
> 所属产品能力：图片附件与图片读取
>
> 上位依据：《代码契约规则》、ITR-20261207-002
>
> 适用范围：附件图片处理使用的 sharp 运行时依赖
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-002-Linux图片解码支持`](../../../../iterations/ITR-20261207-002-Linux图片解码支持.md) · [`BIN-20261207-002-Linux图片解码支持`](../../../../inputs/BIN-20261207-002-Linux图片解码支持.md) 输入 001–002

## 文件定位

- 文件角色：附件图片处理包的运行时依赖清单。
- 所属组件：`@deepseek-ai/dsh-attachment-local`。
- 核心对象：`sharp` 依赖规格。
- 协作对象：`src/sharp.ts`、桌面运行时物化流程。

## 作用

声明附件图片解码、缩放与编码所需的 sharp 实现，使 Linux Electron 进程不再加载与系统 GLib 冲突的原生 libvips。

## 职责边界

负责：
- 以 npm 别名把 `sharp` 解析到 `@janhapke/sharp-electron`。
- 固定补丁版本，保证构建可复现。

不负责：
- 图片处理调用逻辑。
- 桌面运行时的安装与打包。
- macOS/Windows 的官方 sharp 版本选择（由补丁包内部转发）。

## 外部操作

`"sharp": "npm:@janhapke/sharp-electron@0.35.4-electron.1"`

- 输入条件：包管理器支持 npm 别名。
- 输出语义：`require('sharp')` 在 Linux 得到修复符号冲突的构建，在 macOS/Windows 得到官方 sharp。
- 操作级错误：安装失败、版本不可用或清单缺少类型声明。

## 稳定错误

- 别名版本不存在：安装阶段失败。
- 补丁包缺少 Linux 预编译产物：运行阶段加载失败，不再静默回退到冲突的官方构建。

## 整体保证

- 运行时只解析到一个 sharp 实现，避免 SONAME 与 GLib 符号冲突。
- 版本固定为 `0.35.4-electron.1`；升级需重新验证解码、缩放、编码与打包冒烟。
- 补丁包许可证为 Apache-2.0，且不包含安装脚本。
