# 循环粒度计数插件入口与服务（`index.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/loop-counts/src/index.ts`
>
> 所属产品能力：循环粒度计数
>
> 上位依据：《代码契约规则》、ITR-20261211-001
>
> 适用范围：`dsh-loop-counts` 插件入口、`ctx.loopCounts` 服务、投影注册与两个只读方法
>
> 下位产物：实现代码、`tests/projection.spec.ts` 与 `tests/loader-composition.spec.ts`
>
> 变更依据：[`ITR-20261211-001-循环粒度计数`](../../../../../iterations/ITR-20261211-001-循环粒度计数.md) · [`BIN-20261211-001-循环粒度计数`](../../../../../inputs/BIN-20261211-001-循环粒度计数.md) 输入 001–015

## 文件定位

- 文件角色：插件入口与服务定义，同时声明 `Context` 上的服务键。
- 所属组件：循环粒度计数（`@deepseek-ai/dsh-loop-counts`）。
- 核心对象：`loopCounts` 投影注册句柄、服务实例、会话到计数的同步读取。
- 协作对象：`ctx.sessionProjections`（注册与折叠）、`Session`（读取键）、消费插件（通过 `ctx.loopCounts` 取数）。

## 作用

让同进程内的任意插件按会话同步取得循环粒度阶梯的六项计数（五项累计 + 一项按轮），而不必自己扫日志、自己维护计数器或自己处理恢复。插件加载即注册折叠单元；卸载时服务与投影键一起消失。

## 职责边界

负责：

- 以 `loopCounts` 名称提供 `ctx.loopCounts` 服务。
- 在 `[Service.init]` 中向 `ctx.sessionProjections` 注册折叠单元，并私有持有注册句柄。
- 提供 `stateOf(session)` 与 `readerFor(session)` 两个同步只读方法。
- 在 `Context` 上声明 `loopCounts` 服务键的类型。

不负责：

- 折叠规则与 schema 校验；由 `projection.ts` 负责。
- 日志持久化、检查点写入与冷读恢复；由会话存储与投影缓存负责。
- 任何策略、预算、取消或提醒。
- 跨进程或客户端暴露；本服务没有远程面。

## 外部操作

`ctx.loopCounts`：服务名 `loopCounts`，注入 `sessionProjections`。

`stateOf(session: Session) -> LoopCounts`

- 输入条件：服务所在插件已加载，`sessionProjections` 已注册本单元；`session` 来自同一宿主进程。
- 输出语义：返回该会话当前折叠状态对应的六项计数视图，包含读取时刻已提交的全部事件。
- 操作级错误：注册未完成时抛出，消息指出服务尚未就绪。

`readerFor(session: Session) -> () => LoopCounts`

- 输入条件：同上。
- 输出语义：返回一个绑定该会话的同步读取函数；每次调用反映调用时刻已提交的事件，可长期持有。
- 操作级错误：注册未完成时抛出，消息指出服务尚未就绪。

## 公共类型

`LoopCounts`：由 `projection.ts` 定义，五个非负整数字段。

`LoopCountsService`：导出给类型使用者；运行时实例由插件加载创建，调用方通过 `ctx.loopCounts` 获取。

## 稳定错误

无。本文件不产生稳定错误；服务与折叠单元都随插件初始化建立，初始化完成即代表注册已兑现。

## 跨文件依赖

```yaml contract-dependencies
- target_source: packages/luoanb/loop-counts/src/projection.ts
  target_contract: docs/new-paradigm/contracts/packages/luoanb/loop-counts/src/projection.ts.md
  type: data-reference
  required: true
  interaction: 注册该文件导出的定义，并通过句柄读取状态与返回视图
  failure: 注册失败使插件初始化失败，服务不提供读数
```

## 整体保证

- 单键单版本：任一进程内本插件只注册一个 `loopCounts` 单元；重复注册的版本冲突由注册表按自身契约拒绝。
- 初始化即就绪：插件初始化完成时注册已经兑现；服务方法不另行检查就绪，也不返回空计数。
- 同步读：两个方法都不发起 I/O、不返回 Promise，读数不等待日志或存储。
- 生命周期一致：服务与投影键都随插件卸载移除；卸载后对同一会话的读取不再可用。
- 不改变循环：本文件不监听任何 `agent/*` 或 `tools/*` 事件，不写入会话日志，不影响轮次、步骤或工具执行。
- 无客户端面：本文件不声明 `wire` 视图，不参与客户端快照与列表摘要。
