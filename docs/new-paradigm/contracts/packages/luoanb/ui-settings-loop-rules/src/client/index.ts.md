# 步进提示注入页面插件入口（`index.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/luoanb/ui-settings-loop-rules/src/client/index.ts`
>
> 所属产品能力：步进提示注入配置页
>
> 上位依据：《代码契约规则》、ITR-20261212-002
>
> 适用范围：客户端插件的依赖声明、命名空间注册与页面挂载
>
> 下位产物：实现代码与 `tests/card.client.spec.tsx`
>
> 变更依据：[`ITR-20261212-002`](../../../../../../iterations/ITR-20261212-002-规则配置页.md) · [设计说明](../../../../../../designs/规则配置页-设计简报.md)

## 文件定位

- 文件角色：客户端 Cordis 插件入口。
- 所属组件：`@deepseek-ai/dsh-client-ui-settings-loop-rules`。
- 核心对象：插件导出 `apply`、`inject`、`NS`。
- 协作对象：插件页插槽、设置镜像、区域设置服务。

## 作用

把页面挂到插件页的 `plugins.item` 条目上；宿主提供 `loop-rules` 设置命名空间时才出现，命名空间消失时整张页面随之撤下。

## 职责边界

负责：

- 声明所需服务：`slots`、`locale`、`configForms`、`remote`、`remote.settings`。缺少 `remote` 时 `ctx.remote` 属性代理会拒绝访问，这正是本页早期故障的根因。
- 注册 `settings.loopRules` 字典与控制器生命周期。
- 用 `configForms.whileServed(['loop-rules'])` 跟随命名空间出现与消失。

不负责：

- 读写设置文档；由控制器负责。
- 页面渲染与交互；由 `LoopRulesCard.tsx` 负责。
- 规则求值；由 `preview.ts` 与宿主插件负责。

## 外部操作

`apply(ctx: ClientContext): void`

- 输入条件：`ctx` 已提供上述注入服务。
- 输出语义：注册字典、创建控制器、在命名空间被提供期间注册 `plugins.item` 条目（`id: loop-rules`，`order: 40`），并把页面的注入面交给插槽。
- 生命周期：每个 `ctx.effect` 在插件卸载时释放字典、控制器与条目注册。

## 依赖

- `@deepseek-ai/cordis`（类型与 Context 扩展）。
- `@deepseek-ai/dsh-client-locale/client`、`@deepseek-ai/dsh-client-ui-settings/client`、`@deepseek-ai/dsh-client-ui-slots/client`、`@deepseek-ai/dsh-client-ui-plugin-manager/client`（均为类型依赖）。
- `./controller.ts`、`./LoopRulesCard.tsx`、`./locales.ts`。

## 变更影响

- 注入服务变化会改变插件激活时机；页面依赖 `remote` 与 `remote.settings` 同时存在。
- 条目 id 与顺序决定它在插件页的位置；改名会丢失用户已保存的页内选择。
