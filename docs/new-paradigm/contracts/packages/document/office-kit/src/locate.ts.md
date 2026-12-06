# Office Kit 引擎定位（`locate.ts`）代码契约

> 文档状态：生效
>
> 目标代码文件：`packages/document/office-kit/src/locate.ts`
>
> 所属产品能力：Office 文档转换与桌面打包
>
> 上位依据：《代码契约规则》、ITR-20261207-001
>
> 适用范围：从消费者安装位置解析 LibreOffice Kit 与引擎包
>
> 下位产物：对应实现代码、测试及契约一致性检查结果
>
> 变更依据：[`ITR-20261207-001-Linux桌面客户端`](../../../../../iterations/ITR-20261207-001-Linux桌面客户端.md) · [`BIN-20261207-001-Linux桌面客户端`](../../../../../inputs/BIN-20261207-001-Linux桌面客户端.md) 输入 001–002

## 文件定位

- 文件角色：Office Kit 模块与引擎包的定位器。
- 所属组件：`@deepseek-ai/dsh-office-kit`。
- 核心对象：消费者 Kit 入口、引擎包名、引擎清单路径、ASAR 解包映射。
- 协作对象：`@deepseek-ai/libreoffice-kit` 的引擎解析回调。

## 作用

以消费者实际使用的 Kit 安装为锚点解析引擎包；原生引擎存在时返回其解包后的清单路径，缺失时保留 Node 的 `MODULE_NOT_FOUND` 以让 Kit 回退到 WASM。

## 职责边界

负责：
- 锚定消费者的 Kit 入口并建立独立解析器。
- 把 ASAR 内路径映射到 `.asar.unpacked` 物理路径。
- 区分“未安装”和“已安装但清单不可解析”。

不负责：
- 下载或安装引擎包。
- 校验引擎清单内容与资源完整性。
- 选择原生或 WASM 后端。

## 外部操作

`createEnginePackageResolver(kitEntry) -> (name) => string`

- 输入条件：`kitEntry` 可被 `createRequire` 接受。
- 输出语义：返回引擎 `package.json` 的绝对路径。
- 操作级错误：包缺失时抛出 Node 的 `MODULE_NOT_FOUND`；已安装但清单不可解析时抛出安装不完整错误。

## 稳定错误

- 包缺失：原样抛出 Node 的 `MODULE_NOT_FOUND`，调用方据此回退 WASM。
- 已安装但清单不可解析：抛出 `Installed LibreOfficeKit package is incomplete: <name>`，阻止回退。
- 文件系统检查失败：原样传播。

## 整体保证

- 包存在性判断同时把 `undefined` 与 `null` 视为缺失：Electron 的 ASAR 文件系统对缺失条目返回 `null`，而 Node 返回 `undefined`。
- 只有真实存在但清单无法解析的安装才阻止 WASM 回退。
- 非 WASM 引擎路径映射到 ASAR 解包副本；WASM 与普通路径保持不变。
