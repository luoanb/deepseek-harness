# 桌面安装包构建流水线（`build-desktop-master.yml`）代码契约

> 文档状态：生效
>
> 目标代码文件：`.github/workflows/build-desktop-master.yml`
>
> 所属产品能力：桌面安装包构建与分发
>
> 上位依据：《代码契约规则》、[`ITR-20261210-001`](../../../iterations/ITR-20261210-001-远程构建桌面安装包.md)
>
> 适用范围：master 推送或手动触发时，在 GitHub 托管 runner 上构建三平台未签名安装包并发布到滚动预发布
>
> 下位产物：该 workflow 文件本身、Actions 运行记录、`master-build` 预发布附件
>
> 变更依据：[`ITR-20261210-001-远程构建桌面安装包`](../../../iterations/ITR-20261210-001-远程构建桌面安装包.md) · [`BIN-20261210-001-远程构建桌面安装包`](../../../inputs/BIN-20261210-001-远程构建桌面安装包.md) 输入 001–002

## 文件定位

- 文件角色：GitHub Actions 工作流定义，fork 专用的桌面安装包构建入口。
- 所属组件：仓库持续集成与发布配置（`.github/workflows/`）。
- 核心对象：一次 master 推送或手动 dispatch 对应的三平台构建运行及其滚动预发布。
- 协作对象：`apps/desktop` 打包脚本、pnpm/Node 工具链、GitHub Releases、上游手动签名打包工作流。

## 作用

每次推送到 master（或手动触发）时，在 GitHub 托管 runner 上分别构建 Linux x64、macOS arm64、Windows x64 的未签名桌面安装包，并把成功的产物发布到固定的 `master-build` 预发布，使维护者无需在本地逐平台打包即可下载安装包。

## 职责边界

负责：
- 声明 master 推送、文档路径过滤与手动触发开关。
- 在 `ubuntu-24.04`、`macos-15`、`windows-2025` 上准备 Node 24、pnpm 与依赖。
- 在长时间打包前用 `package-target.ts --check` 校验该平台的配置与工具链，失败时点名缺失项。
- 调用 `apps/desktop` 的未签名打包命令，产出 AppImage、deb、DMG、EXE。
- 每次运行重建 `master-build` 预发布并把安装包作为附件上传。

不负责：
- 代码签名、公证、自动更新配置与发布渠道。
- COS、官网、自动更新源的发布。
- 上游自托管 runner 上的手动打包流程。
- 修改上游 `windows-package.yml`、`macos-package.yml` 等既有工作流。

## 外部操作

`push(master, changed paths) -> run`

- 输入条件：推送目标为 `master`，且改动文件不全部匹配 `paths-ignore` 中的文档路径。
- 输出语义：`prepare` 成功后并行执行被启用的平台 job；每个成功 job 把该平台安装包上传到 `master-build`。
- 操作级错误：任一平台打包或上传失败时该 job 失败，工作流运行标记为失败。

`workflow_dispatch(linux?: boolean, macos?: boolean, windows?: boolean, reuse_release?: boolean) -> run`

- 输入条件：`linux`、`windows` 默认 `true`，`macos` 默认 `false`（托管 macOS runner 容量受限）；关闭的开关跳过对应平台 job；`reuse_release` 默认 `false`，为 `true` 时跳过 `prepare` 并直接上传到现有预发布，用于单平台重试。
- 输出语义：与 push 相同的构建与发布语义。
- 操作级错误：三个开关全部关闭时只重建空预发布，不产生安装包。

## 公共类型

`WorkflowInputs`
- `linux`、`windows`：布尔，默认 `true`；`macos`：布尔，默认 `false`。
- `reuseRelease`：布尔，默认 `false`；`true` 时保留现有预发布。

`PublishTarget`
- 固定 tag：`master-build`；
- 附件：`*.AppImage`、`*.deb`、`*.dmg`、`*.exe`。

## 稳定错误

- 打包命令非零退出：对应平台 job 失败，其它平台不受影响。
- 上传命令非零退出：对应平台 job 失败，已上传附件保留到下一次运行。
- 通配未匹配产物：`gh release upload` 以非零退出，暴露产物路径或命名变化。

## 跨文件依赖

```yaml contract-dependencies
- target_source: apps/desktop/scripts/package-target.ts  # 字段名为历史保留
  target_contract: docs/new-paradigm/contracts/apps/desktop/scripts/package-target.ts.md
  type: synchronous-call
  required: true
  interaction: pnpm run package:desktop:<target> 生成对应目标产物
  failure: 打包命令失败时该平台 job 失败，不发布该平台附件
```

## 整体保证

- `prepare` 成功后才开始平台构建；`prepare` 失败时整次运行不发布任何附件。
- 每个平台 job 在打包前先通过 `--check` 校验；校验失败时该平台不进入打包，且不发布该平台附件。
- `reuse_release` 为 `true` 时不重建预发布；平台 job 在 `prepare` 成功后或按输入跳过 `prepare` 时继续，不因 `prepare` 跳过而连带跳过。
- 同一时间只有一个 `build-desktop-master` 运行生效，新的 master 推送取消在途运行。
- 每次运行的 `master-build` 附件只来自该次运行重建的预发布；旧版本附件不会残留。
- 文档路径改动不触发构建；workflow 文件自身或 `apps/`、`packages/`、`scripts/` 等改动触发构建。
- master 推送只构建 Linux 与 Windows；macOS 只在手动 dispatch 且 `macos=true` 时构建。
- 本工作流不写其它 workflow 定义，也不改变上游手动打包与发布行为。
