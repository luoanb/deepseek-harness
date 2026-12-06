# Desktop 强制更新策略环境（`desktop-policy-environment.mjs`）代码契约

> 文档状态：生效
>
> 目标代码文件：`apps/desktop/scripts/desktop-policy-environment.mjs`
>
> 所属产品能力：桌面客户端打包与发布
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：打包前强制更新策略的来源、页面白名单与认证方式解析
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：强制更新策略元数据的解析器。
- 所属组件：Desktop 打包脚本。
- 核心对象：部署环境、策略 origin、下载页白名单、认证方式。
- 协作对象：`desktop-auto-update-environment.mjs`、electron-builder 配置工厂。

## 作用

把打包环境中的部署选择解析成可嵌入应用的强制更新策略，使签名发布构建在访问签名硬件前就能确认策略来源与登录页面白名单有效。

## 职责边界

负责：
- 按测试或生产部署选择对应 origin 变量。
- 校验 origin 为不含凭据、路径、查询和片段的 HTTPS origin。
- 合并并校验允许页面与认证来源。
- 按部署选择 `feishu-test` 或 `anonymous` 认证。

不负责：
- 发起策略请求。
- 读取运行时可覆盖配置。
- 决定是否需要强制更新。

## 外部操作

`resolveDesktopPolicyEnvironment(environment: NodeJS.ProcessEnv) -> { origin: string, allowedPageOrigins: string[], authentication: 'anonymous' | 'feishu-test' }`

- 输入条件：环境已选择测试或生产部署。
- 输出语义：返回可嵌入应用的策略对象。
- 操作级错误：origin 无效或缺失；配置 JSON 无效；禁止字段出现；白名单为空；测试部署缺少认证来源；生产部署配置认证来源。

## 稳定错误

- `desktop package: <NAME> requires an HTTPS origin`
- `desktop package: DSH_DESKTOP_MANDATORY_UPDATE_CONFIG must be valid JSON`
- `desktop package: policy options must be an object without origin or authentication; use the deployment origin settings`
- `desktop package: test policy requires nonempty allowedAuthOrigins`
- `desktop package: production policy must not configure allowedAuthOrigins`

## 整体保证

- 未选中的部署 origin 不参与解析。
- 返回的所有 origin 均为规范化 HTTPS origin。
- 测试部署必须提供认证来源，生产部署必须不提供。
- 策略中的 origin 与认证方式不能被本地配置覆盖。
- Linux 本地无签名打包不调用本模块。
