# Agent 项目工作指引

本文件说明 Agent 如何进入产品开发、治理维护和竞品分析。具体约束以 `governance/` 中状态为“生效”的规则为准。

## 开始工作

1. 判断任务属于产品开发、治理维护还是竞品分析。
2. 阅读 [目录结构规范](governance/rules/目录结构规范.md) 与 [文档治理规则](governance/rules/文档治理规则.md)。
3. 持久化调整获批后，在首个目标资产变更前按 DOC-011～DOC-013 定位或建立唯一 GIN/BIN。
4. 只依据状态为“生效”的规则工作；草案、待确认和废弃文档不参与裁决。

## 产品开发唯一入口

凡是头脑风暴、产品设计、代码契约、实现、修复、验证或交付产品变化，都使用 [Product Development Skill](governance/skills/product-development/SKILL.md)。

- 一次产品变化只维护一份 `docs/new-paradigm/iterations/ITR-YYYYMMDD-NNN-<名称>.md` 直接文件，以状态推进阶段，不创建同名目录或独立探索、需求、质量运行文档。
- `docs/new-paradigm/product/` 保存跨迭代持续生效的产品设计当前态；迭代只记录本次增量。
- 每个受治理源文件对应一份 `docs/new-paradigm/contracts/<源文件相对路径>.md` 文件级代码契约；代码只实现已确认契约。
- 项目原生检查、指标、逐文件契约一致性等质量证据写入迭代交付记录或由其链接；只有人工依据验收条件明确验收后，迭代才能完成。
- 新工作立即采用该入口；存量探索、需求、产品文件或契约仅在实质触及时迁移，不为统一格式批量改写。

## 独立任务入口

### 治理维护

- 阅读 [治理规则编写规则](governance/rules/治理规则编写规则.md)。
- 使用 `.new-paradigm/governance/inputs/` 下的 GIN 记录规范级原始输入。
- 治理规则、模板、Skill、指标和治理工具不并入产品迭代。

### 竞品分析

- 使用 [Competitive Analysis Skill](governance/skills/competitive-analysis/SKILL.md)；竞品分析保持自身文档体系，不并入产品迭代。
- 竞品格式、方法和 Skill 调整使用 GIN；具体竞品内容创建或更新使用 BIN。
- 被选中的候选问题转入一个新的产品迭代，并从 `头脑风暴` 状态开始；竞品分析只保留链接和状态。

## 支撑能力

- 流程图、门禁图、分层图使用 [Diagram Skill](governance/skills/diagram/SKILL.md)：符号遵循 ISO 5807，配色取自 Okabe–Ito；改图时改规格并重渲染，不手改 PNG。

## 篇幅约束

- 对话回复控制在 1000 字以内、章节不超过 5 个。
- 交由人审阅的文档控制在 5000 字以内、章节不超过 7 个；超出时压缩或拆分。

面向人的使用教程见 [README.md](README.md)。
