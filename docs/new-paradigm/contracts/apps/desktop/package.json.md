# 桌面应用身份（`apps/desktop/package.json`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/package.json`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-004
>
> 适用范围：Electron 运行期与桌面环境的身份关联
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-004-桌面图标与窗口关联`](../../../iterations/ITR-20261207-004-桌面图标与窗口关联.md) · [`BIN-20261207-004-桌面图标与窗口关联`](../../../inputs/BIN-20261207-004-桌面图标与窗口关联.md) 输入 001；同步上游 [`ITR-20261208-001-同步上游alpha.4`](../../../iterations/ITR-20261208-001-同步上游alpha.4.md) 仅更新版本号，`desktopName` 保证不变

## 文件定位

- 文件角色：Desktop 应用的包清单与 Electron 运行期身份来源。
- 所属组件：`@deepseek-ai/dsh-desktop`。
- 核心对象：`desktopName` 字段。
- 协作对象：`scripts/electron-builder-config.mjs` 的 `linux.syncDesktopName`、安装的 `deepseek-harness.desktop`。

## 作用

声明安装后桌面条目的文件名，使 Electron 在 Linux 上以它作为窗口 app id，并让 electron-builder 写入匹配的 `StartupWMClass`。

## 职责边界

负责：
- 用 `desktopName` 指定已安装的桌面条目文件名。
- 保持该值与 Linux 可执行文件名一致。

不负责：
- 生成或安装图标资源。
- 生成 `.desktop` 文件。
- 决定用户数据目录；`name` 保持稳定。

## 外部操作

`"desktopName": "deepseek-harness.desktop"`

- 输入条件：该名称与 Linux 打包的 `executableName` 对应。
- 输出语义：Electron 的窗口 app id 与安装的桌面条目匹配；electron-builder 写出的 `StartupWMClass` 去掉 `.desktop` 后缀后为该值。
- 操作级错误：无；字段缺失时 Electron 回退到应用名生成的下划线形式 app id。

## 稳定错误

- 无。

## 整体保证

- `desktopName` 等于 `linux.executableName` 加 `.desktop` 后缀。
- `name` 保持 `@deepseek-ai/dsh-desktop`，用户数据目录不随身份修复变化。
