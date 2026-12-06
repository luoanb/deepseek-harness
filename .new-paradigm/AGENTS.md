# Agent 项目工作指引

本文件承载机制根路由。它只选择一个顶层 Skill 节点；具体约束以 `governance/` 中状态为“生效”的规则为准。

## 根路由

先读取用户意图和现有过程状态，按下表选择并载入一个顶层 Skill 节点：

| 任务性质 | 顶层 Skill 节点 |
|---|---|
| 头脑风暴、产品设计、实现、修复、验证、交付产品变化 | [Product Development](governance/skills/product-development/SKILL.md) |
| 原理、术语、规则、Skill、模板、指标、治理工具或机制源码调整 | [Governance Maintenance](governance/skills/governance-maintenance/SKILL.md) |
| 竞品研究、对比和候选问题分析 | [Competitive Analysis](governance/skills/competitive-analysis/SKILL.md) |
| 独立创建或修改规范图 | [Diagram](governance/skills/diagram/SKILL.md) |

无法唯一分类且不同选择会改变工作语义时，先请求人工决定。禁止同时载入多个顶层 Skill 试探。

## 共用入口约束

- 根路由遵循[决策流规则](governance/rules/决策流规则.md)，所有新建或实质触及的节点遵循[Skill 节点组织规则](governance/rules/Skill节点组织规则.md)。
- 本文件是常驻载入的最小入口；链接的完整内核规则、领域规则、Skill 节点和过程材料只有被当前路由选中时才读取，禁止启动时预读。
- 持久化调整在首个目标资产变更前，按 DOC-011～DOC-013 定位或建立唯一 GIN/BIN。
- 只依据状态为“生效”的规则工作；草案、待确认和废弃文档不参与裁决。
- 被选顶层节点完成后，根据其过程状态继续工作；不得回到根路由并并行开启无关任务。
- 存量 Skill 在实质触及时迁移，不为统一格式批量改写。

## 篇幅约束

- 对话回复控制在 1000 字以内、章节不超过 5 个。
- 交由人审阅的文档控制在 5000 字以内、章节不超过 7 个；超出时压缩或拆分。

面向人的使用教程见 [README.md](README.md)。
