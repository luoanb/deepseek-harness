---
name: diagram
description: 把流程、门禁、分层与对比画成符合 ISO 5807 符号与 Okabe–Ito 配色的图，并由 JSON 规格渲染为 PNG。Use when a reply or document needs a flowchart, swimlane, layering or any diagram that must be reviewable and regenerable from source.
---

# Diagram

## 何时使用

- 回复里要用一张图说明流程、阶段、门禁或分层。
- 产品迭代、治理计划、契约总览需要插图。
- 图需要可复现：同一份规格必须渲染出同一张图。

不适用：纯装饰、自由绘画、像素级视觉稿。

## 规范依据

符号、配色、字号和布局见 [图形规范](references/图形规范.md)：

- 形状遵循 **ISO 5807 / GB/T 1526**；
- 分层图按 **C4**（Context / Container / Component）；
- 配色取自 **Okabe–Ito**，正文对比度满足 **WCAG 2.1 AA**。

## 步骤

1. **选图种**：流程与门禁用 ISO 5807 流程图；系统分层用 C4；时序用 UML 顺序图（首版工具未内置，先化简成流程图并注明）。
2. **写规格**：按 [图规格](references/图规格.md) 写 JSON；节点类型只使用 `start_end`、`process`、`decision`、`predefined`、`data`、`note`。
3. **渲染**：

   ```bash
   python .new-paradigm/governance/tools/diagram-render/src/render.py <spec.json> <out.png>
   ```

4. **自检**：
   - 每种形状符合 ISO 5807，判定只两条出边并标注“是 / 否”；
   - 箭头单向、不交叉、不穿框；
   - 有图例；颜色只表达角色；
   - 术语与产品/治理术语表一致，无未定义缩写；
   - 图下有依据（如“依据 ITR-20261123-001”）和“图不参与裁决”的说明。
5. **交付**：`<名称>.json` 与 `<名称>.png` 成对保存；文档嵌 PNG，正文仍为权威。

## 硬约束

- 图不得承载正文未确认的语义；图与正文冲突时以正文为准。
- 一张图只讲一件事；节点超过 15 个必须拆图。
- 颜色只表达角色，不表达优先级。
- 禁止手工修改 PNG；改规格后重新渲染。

## 输出

- `<名称>.json`：图规格，随文档入库、可评审、可 diff。
- `<名称>.png`：渲染产物，供文档与回复引用。
