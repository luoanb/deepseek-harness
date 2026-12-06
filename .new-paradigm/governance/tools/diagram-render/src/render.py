#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把图规格 JSON 渲染为 PNG。

用法：
    python render.py <spec.json> <out.png> [--scale 2]

规格见 .new-paradigm/governance/skills/diagram/references/图规格.md。
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any, Mapping, Sequence

from PIL import Image, ImageDraw, ImageFont

SCALE = 2

TITLE_SIZE = 30
SUBTITLE_SIZE = 13
FOOTER_SIZE = 12
NODE_TITLE_SIZE = 17
NODE_SUB_SIZE = 13
LEGEND_SIZE = 12

MARGIN_X = 56
MARGIN_Y = 40
COL_GAP = 40
ROW_GAP = 32
NODE_INSET = 8
TEXT_PAD_Y = 14
NODE_MIN_W = 300
NODE_MAX_W = 520
NODE_MIN_H = 66
MIN_CANVAS_W = 560

FONT_BOLD = (
    "C:/Windows/Fonts/msyhbd.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
)
FONT_REG = (
    "C:/Windows/Fonts/msyh.ttc",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
)

ROLES = {
    "primary": ("#0072B2", "#E9F2F9", "阶段 / 产物"),
    "gate": ("#E69F00", "#FDF3E2", "人工门禁"),
    "governance": ("#CC79A7", "#F9EDF4", "治理支线"),
    "risk": ("#D55E00", "#FBEDE6", "风险 / 异常"),
    "external": ("#56B4E9", "#EAF6FC", "外部 / 竞品"),
    "terminal": ("#009E73", "#E6F4EF", "终态"),
    "neutral": ("#4D4D4D", "#F2F2F2", "中性"),
}
NODE_TYPES = ("start_end", "process", "decision", "predefined", "data", "note")
TEXT_INK = "#1F2933"
MUTED = "#5B6775"
EDGE_INK = "#4D4D4D"

_font_cache: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


class DiagramSpecError(Exception):
    """规格不合法；`code` 是稳定错误标识。"""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


def _font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    key = (size, bold)
    if key not in _font_cache:
        font = None
        for path in (FONT_BOLD if bold else FONT_REG):
            try:
                font = ImageFont.truetype(path, size * SCALE)
                break
            except OSError:
                continue
        if font is None:
            font = ImageFont.load_default(size=size * SCALE)
        _font_cache[key] = font
    return _font_cache[key]


def _px(value: float) -> int:
    return int(round(value * SCALE))


def _measure(font: ImageFont.FreeTypeFont, text: str) -> int:
    return int(font.getlength(text))


def _wrap(text: str, font: ImageFont.FreeTypeFont, max_width: float) -> list[str]:
    limit = max_width * SCALE
    lines: list[str] = []
    current = ""
    for char in text:
        if char == "\n":
            lines.append(current)
            current = ""
            continue
        if _measure(font, current + char) <= limit:
            current += char
        else:
            lines.append(current)
            current = char
    if current:
        lines.append(current)
    return lines


def _validate(spec: Any) -> tuple[list[dict], list[dict], list[float]]:
    if not isinstance(spec, Mapping):
        raise DiagramSpecError("invalid_spec", "规格必须是 JSON 对象")

    raw_nodes = spec.get("nodes")
    if not isinstance(raw_nodes, list) or not raw_nodes:
        raise DiagramSpecError("invalid_spec", "nodes 必须是非空数组")

    nodes: list[dict] = []
    seen: set[str] = set()
    max_col = 0
    for index, raw in enumerate(raw_nodes):
        if not isinstance(raw, Mapping):
            raise DiagramSpecError("invalid_spec", f"nodes[{index}] 必须是对象")
        node_id = raw.get("id")
        if not isinstance(node_id, str) or not node_id:
            raise DiagramSpecError("invalid_spec", f"nodes[{index}].id 必须是非空字符串")
        if node_id in seen:
            raise DiagramSpecError("duplicate_node", f"节点标识重复：{node_id}")
        seen.add(node_id)
        node_type = raw.get("type", "process")
        if node_type not in NODE_TYPES:
            raise DiagramSpecError("unknown_node_type", f"节点 {node_id} 的类型未知：{node_type}")
        role = raw.get("role", "neutral")
        if role not in ROLES:
            raise DiagramSpecError("unknown_role", f"节点 {node_id} 的角色未知：{role}")
        col = raw.get("col", 0)
        row = raw.get("row", 0)
        if not isinstance(col, int) or col < 0 or not isinstance(row, int) or row < 0:
            raise DiagramSpecError("invalid_spec", f"节点 {node_id} 的 col/row 必须是非负整数")
        text = raw.get("text")
        if not isinstance(text, str) or not text.strip():
            raise DiagramSpecError("invalid_spec", f"节点 {node_id} 缺少 text")
        subs = raw.get("sub", [])
        if not isinstance(subs, list) or any(not isinstance(item, str) for item in subs):
            raise DiagramSpecError("invalid_spec", f"节点 {node_id} 的 sub 必须是字符串数组")
        max_col = max(max_col, col)
        nodes.append({"id": node_id, "type": node_type, "role": role, "col": col, "row": row,
                      "text": text, "sub": subs})

    raw_edges = spec.get("edges", [])
    if not isinstance(raw_edges, list):
        raise DiagramSpecError("invalid_spec", "edges 必须是数组")
    rows = {node["id"]: node["row"] for node in nodes}
    cols = {node["id"]: node["col"] for node in nodes}
    edges: list[dict] = []
    for index, raw in enumerate(raw_edges):
        if not isinstance(raw, Mapping):
            raise DiagramSpecError("invalid_spec", f"edges[{index}] 必须是对象")
        source = raw.get("from")
        target = raw.get("to")
        if source not in rows:
            raise DiagramSpecError("dangling_edge", f"边的起点不存在：{source}")
        if target not in rows:
            raise DiagramSpecError("dangling_edge", f"边的终点不存在：{target}")
        if rows[target] < rows[source] or (rows[target] == rows[source] and cols[source] == cols[target]):
            raise DiagramSpecError("backward_edge", f"只支持向下或同行的跨列边：{source} → {target}")
        style = raw.get("style", "solid")
        if style not in ("solid", "dashed"):
            raise DiagramSpecError("invalid_spec", f"边 {source} → {target} 的 style 未知：{style}")
        label = raw.get("label")
        if label is not None and not isinstance(label, str):
            raise DiagramSpecError("invalid_spec", f"边 {source} → {target} 的 label 必须是字符串")
        edges.append({"from": source, "to": target, "style": style, "label": label})

    columns = spec.get("columns")
    if columns is None:
        widths = [0.0] * (max_col + 1)
    else:
        if not isinstance(columns, list) or len(columns) < max_col + 1:
            raise DiagramSpecError("invalid_spec", "columns 的数量必须覆盖全部列")
        widths = []
        for index, item in enumerate(columns):
            value = item.get("width") if isinstance(item, Mapping) else item
            if not isinstance(value, (int, float)) or value <= 0:
                raise DiagramSpecError("invalid_spec", f"columns[{index}] 宽度不合法")
            widths.append(float(value))
    return nodes, edges, widths


def _node_text_width(node: Mapping[str, Any], width: float) -> float:
    if node["type"] == "decision":
        return max(120.0, width * 0.6)
    return max(120.0, width - 44)


def _layout_text(nodes: list[dict], widths: list[float]) -> None:
    for node in nodes:
        width = widths[node["col"]] - 2 * NODE_INSET
        node["width"] = width
        inner = _node_text_width(node, width)
        node["title_lines"] = _wrap(node["text"], _font(NODE_TITLE_SIZE, True), inner)
        node["sub_lines"] = [line for sub in node["sub"]
                             for line in _wrap(sub, _font(NODE_SUB_SIZE), inner)]
        if node["type"] == "decision":
            height = 40 + 22 * len(node["title_lines"]) + 18 * len(node["sub_lines"])
            node["height"] = max(84.0, height)
        else:
            height = 2 * TEXT_PAD_Y + 24 * len(node["title_lines"])
            height += 19 * len(node["sub_lines"])
            node["height"] = max(NODE_MIN_H, height)


def _natural_width(node: Mapping[str, Any]) -> float:
    title_width = max((_measure(_font(NODE_TITLE_SIZE, True), line) for line in node["text"].split("\n")),
                      default=0) / SCALE
    sub_width = max((_measure(_font(NODE_SUB_SIZE), sub) for sub in node["sub"]), default=0) / SCALE
    inner = max(title_width, sub_width)
    if node["type"] == "decision":
        inner = inner / 0.6
    return max(NODE_MIN_W, min(NODE_MAX_W, inner + 44))


def _layout(spec: Mapping[str, Any]) -> tuple[Image.Image, dict[str, tuple[float, float, float, float]]]:
    nodes, edges, widths = _validate(spec)
    columns = spec.get("columns")
    if columns is None:
        for node in nodes:
            widths[node["col"]] = max(widths[node["col"]], _natural_width(node))
    widths = [max(NODE_MIN_W, min(NODE_MAX_W, width)) for width in widths]
    _layout_text(nodes, widths)

    rows = max(node["row"] for node in nodes) + 1
    row_heights = [0.0] * rows
    for node in nodes:
        row_heights[node["row"]] = max(row_heights[node["row"]], node["height"])

    content_width = sum(widths) + COL_GAP * (len(widths) - 1)
    content_height = sum(row_heights) + ROW_GAP * (rows - 1)

    title = str(spec.get("title", "") or "")
    subtitle = str(spec.get("subtitle", "") or "")
    footer = str(spec.get("footer", "") or "")
    legend = bool(spec.get("legend", True))

    title_width = _measure(_font(TITLE_SIZE, True), title) / SCALE if title else 0
    subtitle_width = _measure(_font(SUBTITLE_SIZE), subtitle) / SCALE if subtitle else 0
    canvas_width = max(content_width, title_width, subtitle_width, MIN_CANVAS_W) + 2 * MARGIN_X

    top = MARGIN_Y
    if title:
        top += 44
    if subtitle:
        top += 26
    left = (canvas_width - content_width) / 2

    col_x: list[float] = []
    cursor = left
    for width in widths:
        col_x.append(cursor)
        cursor += width + COL_GAP

    row_y: list[float] = []
    cursor = top
    for height in row_heights:
        row_y.append(cursor)
        cursor += height + ROW_GAP
    content_bottom = cursor - ROW_GAP

    rects: dict[str, tuple[float, float, float, float]] = {}
    for node in nodes:
        x0 = col_x[node["col"]] + NODE_INSET
        y0 = row_y[node["row"]] + (row_heights[node["row"]] - node["height"]) / 2
        width = node["width"]
        rects[node["id"]] = (x0, y0, x0 + width, y0 + node["height"])

    legend_entries = _legend_entries(nodes, edges) if legend else []
    legend_height = 0.0
    if legend_entries:
        legend_height = _legend_rows(legend_entries, canvas_width) * 32 + 14

    canvas_height = content_bottom + legend_height + (58 if footer else 30) + MARGIN_Y
    image = Image.new("RGB", (_px(canvas_width), _px(canvas_height)), "#FFFFFF")
    draw = ImageDraw.Draw(image)

    _draw_title(draw, canvas_width, title, subtitle)
    labels = _draw_edges(draw, nodes, edges, rects)
    _draw_nodes(draw, nodes, rects)
    _draw_edge_labels(draw, labels)
    if legend_entries:
        _draw_legend(draw, canvas_width, content_bottom + 22, legend_entries)
    if footer:
        _draw_footer(draw, canvas_width, canvas_height, footer)
    return image, rects


def _draw_title(draw: ImageDraw.ImageDraw, width: float, title: str, subtitle: str) -> None:
    y = MARGIN_Y + 18
    if title:
        draw.text((_px(width / 2), _px(y)), title, font=_font(TITLE_SIZE, True), fill=TEXT_INK, anchor="mm")
        y += 40
    if subtitle:
        draw.text((_px(width / 2), _px(y)), subtitle, font=_font(SUBTITLE_SIZE), fill=MUTED, anchor="mm")


def _dashed(draw: ImageDraw.ImageDraw, start: tuple[float, float], end: tuple[float, float],
            fill: str, width: int = 2, dash: float = 7, gap: float = 5) -> None:
    x0, y0 = start
    x1, y1 = end
    length = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
    if length == 0:
        return
    ux, uy = (x1 - x0) / length, (y1 - y0) / length
    offset = 0.0
    while offset < length:
        end_offset = min(offset + dash, length)
        draw.line((_px(x0 + ux * offset), _px(y0 + uy * offset),
                   _px(x0 + ux * end_offset), _px(y0 + uy * end_offset)),
                  fill=fill, width=max(1, width * SCALE))
        offset = end_offset + gap


def _arrow_head(draw: ImageDraw.ImageDraw, tip: tuple[float, float], direction: tuple[float, float],
                fill: str = EDGE_INK) -> None:
    ux, uy = direction
    length = (ux * ux + uy * uy) ** 0.5 or 1.0
    ux, uy = ux / length, uy / length
    px, py = -uy, ux
    base_x, base_y = tip[0] - ux * 10, tip[1] - uy * 10
    draw.polygon((_px(tip[0]), _px(tip[1]),
                  _px(base_x + px * 5.5), _px(base_y + py * 5.5),
                  _px(base_x - px * 5.5), _px(base_y - py * 5.5)), fill=fill)


def _draw_edges(draw: ImageDraw.ImageDraw, nodes: list[dict], edges: list[dict],
                rects: Mapping[str, tuple[float, float, float, float]],
                ) -> list[tuple[dict, list[tuple[float, float]]]]:
    node_by_id = {node["id"]: node for node in nodes}
    labels: list[tuple[dict, list[tuple[float, float]]]] = []
    for edge in edges:
        source_node = node_by_id[edge["from"]]
        target_node = node_by_id[edge["to"]]
        points = _edge_points(source_node, target_node, rects[edge["from"]], rects[edge["to"]])
        for start, end in zip(points[:-1], points[1:]):
            if edge["style"] == "dashed":
                _dashed(draw, start, end, EDGE_INK, 2)
            else:
                draw.line((_px(start[0]), _px(start[1]), _px(end[0]), _px(end[1])),
                          fill=EDGE_INK, width=2 * SCALE)
        _arrow_head(draw, points[-1], (points[-1][0] - points[-2][0], points[-1][1] - points[-2][1]))
        labels.append((edge, points))
    return labels


def _edge_points(source_node: Mapping[str, Any], target_node: Mapping[str, Any],
                 source_rect: tuple[float, float, float, float],
                 target_rect: tuple[float, float, float, float]) -> list[tuple[float, float]]:
    if source_node["row"] == target_node["row"]:
        cy = (source_rect[1] + source_rect[3]) / 2
        if target_node["col"] > source_node["col"]:
            return [(source_rect[2] + 2, cy), (target_rect[0] - 2, cy)]
        return [(source_rect[0] - 2, cy), (target_rect[2] + 2, cy)]
    sx = (source_rect[0] + source_rect[2]) / 2
    sy = source_rect[3]
    tx = (target_rect[0] + target_rect[2]) / 2
    ty = target_rect[1]
    if abs(sx - tx) < 0.5:
        return [(sx, sy), (tx, ty)]
    middle = (sy + ty) / 2
    return [(sx, sy), (sx, middle), (tx, middle), (tx, ty)]


def _draw_nodes(draw: ImageDraw.ImageDraw, nodes: list[dict],
                rects: Mapping[str, tuple[float, float, float, float]]) -> None:
    for node in nodes:
        x0, y0, x1, y1 = rects[node["id"]]
        border, fill, _ = ROLES[node["role"]]
        kind = node["type"]
        if kind == "start_end":
            draw.rounded_rectangle((_px(x0), _px(y0), _px(x1), _px(y1)), radius=_px((y1 - y0) / 2),
                                   fill=fill, outline=border, width=2 * SCALE)
        elif kind == "decision":
            cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
            draw.polygon((_px(cx), _px(y0), _px(x1), _px(cy), _px(cx), _px(y1), _px(x0), _px(cy)),
                         fill=fill, outline=border, width=2 * SCALE)
        elif kind == "data":
            skew = 16
            draw.polygon((_px(x0 + skew), _px(y0), _px(x1), _px(y0), _px(x1 - skew), _px(y1), _px(x0), _px(y1)),
                         fill=fill, outline=border, width=2 * SCALE)
        elif kind == "note":
            draw.rectangle((_px(x0), _px(y0), _px(x1), _px(y1)), fill=fill)
            _dashed(draw, (x0, y0), (x1, y0), border, 2)
            _dashed(draw, (x1, y0), (x1, y1), border, 2)
            _dashed(draw, (x1, y1), (x0, y1), border, 2)
            _dashed(draw, (x0, y1), (x0, y0), border, 2)
        else:
            draw.rectangle((_px(x0), _px(y0), _px(x1), _px(y1)), fill=fill, outline=border, width=2 * SCALE)
            if kind == "predefined":
                for offset in (16, -16):
                    draw.line((_px(x0 + offset), _px(y0), _px(x0 + offset), _px(y1)), fill=border, width=2 * SCALE)
        _draw_node_text(draw, node, x0, y0, x1, y1)


def _draw_node_text(draw: ImageDraw.ImageDraw, node: dict, x0: float, y0: float, x1: float, y1: float) -> None:
    lines = node["title_lines"] + node["sub_lines"]
    heights = [24 if index < len(node["title_lines"]) else 19 for index in range(len(lines))]
    total = sum(heights)
    y = (y0 + y1) / 2 - total / 2
    cx = (x0 + x1) / 2
    for index, line in enumerate(lines):
        bold = index < len(node["title_lines"])
        draw.text((_px(cx), _px(y + heights[index] / 2)), line,
                  font=_font(NODE_TITLE_SIZE if bold else NODE_SUB_SIZE, bold),
                  fill=TEXT_INK if bold else MUTED, anchor="mm")
        y += heights[index]


def _draw_edge_labels(draw: ImageDraw.ImageDraw,
                      labels: list[tuple[dict, list[tuple[float, float]]]]) -> None:
    for edge, points in labels:
        if not edge.get("label"):
            continue
        if len(points) == 2:
            mx = (points[0][0] + points[1][0]) / 2
            my = (points[0][1] + points[1][1]) / 2
        else:
            mx = (points[1][0] + points[2][0]) / 2
            my = (points[1][1] + points[2][1]) / 2
        text = edge["label"]
        font = _font(11)
        width = _measure(font, text) / SCALE
        draw.rectangle((_px(mx - width / 2 - 4), _px(my - 10), _px(mx + width / 2 + 4), _px(my + 10)), fill="#FFFFFF")
        draw.text((_px(mx), _px(my)), text, font=font, fill=MUTED, anchor="mm")


def _legend_entries(nodes: list[dict], edges: list[dict]) -> list[tuple[str, str, str]]:
    roles_used: list[str] = []
    for node in nodes:
        if node["role"] not in roles_used:
            roles_used.append(node["role"])
    entries = [(ROLES[role][2], ROLES[role][0], ROLES[role][1]) for role in roles_used]
    if any(edge["style"] == "dashed" for edge in edges):
        entries.append(("例外 / 迁移", EDGE_INK, "#FFFFFF"))
    return entries


def _legend_rows(entries: list[tuple[str, str, str]], width: float) -> int:
    available = width - 2 * MARGIN_X
    cursor = 0.0
    rows = 1
    for label, _, _ in entries:
        need = 38 + _measure(_font(LEGEND_SIZE), label) / SCALE + 32
        if cursor and cursor + need > available:
            rows += 1
            cursor = 0.0
        cursor += need
    return rows


def _draw_legend(draw: ImageDraw.ImageDraw, width: float, top: float,
                 entries: list[tuple[str, str, str]]) -> None:
    available = width - 2 * MARGIN_X
    cursor = MARGIN_X
    y = top
    for label, border, fill in entries:
        need = 38 + _measure(_font(LEGEND_SIZE), label) / SCALE + 32
        if cursor > MARGIN_X and cursor - MARGIN_X + need > available:
            cursor = MARGIN_X
            y += 32
        if fill == "#FFFFFF":
            _dashed(draw, (cursor, y + 6), (cursor + 30, y + 6), border, 2)
            _dashed(draw, (cursor + 30, y + 6), (cursor + 30, y + 26), border, 2)
            _dashed(draw, (cursor + 30, y + 26), (cursor, y + 26), border, 2)
            _dashed(draw, (cursor, y + 26), (cursor, y + 6), border, 2)
        else:
            draw.rounded_rectangle((_px(cursor), _px(y + 6), _px(cursor + 30), _px(y + 26)),
                                   radius=_px(5), fill=fill, outline=border, width=2 * SCALE)
        draw.text((_px(cursor + 38), _px(y + 16)), label, font=_font(LEGEND_SIZE), fill=MUTED, anchor="lm")
        cursor += need


def _draw_footer(draw: ImageDraw.ImageDraw, width: float, height: float, footer: str) -> None:
    draw.text((_px(width / 2), _px(height - MARGIN_Y + 4)), footer, font=_font(FOOTER_SIZE), fill=MUTED, anchor="mm")


def render(spec: Mapping[str, Any]) -> Image.Image:
    """按规格渲染，返回 RGB 图像。"""
    image, _ = _layout(spec)
    return image


def main(argv: Sequence[str]) -> int:
    args = [arg for arg in argv[1:]]
    scale = SCALE
    if "--scale" in args:
        index = args.index("--scale")
        try:
            scale = int(args[index + 1])
        except (IndexError, ValueError):
            print("--scale 需要一个整数", file=sys.stderr)
            return 2
        del args[index:index + 2]
    if len(args) != 2:
        print("用法：render.py <spec.json> <out.png> [--scale N]", file=sys.stderr)
        return 2
    source, target = Path(args[0]), Path(args[1])
    try:
        spec = json.loads(source.read_text(encoding="utf-8"))
    except OSError as error:
        print(f"读取规格失败：{error}", file=sys.stderr)
        return 1
    except json.JSONDecodeError as error:
        print(f"规格不是合法 JSON：{error}", file=sys.stderr)
        return 2
    try:
        image = render(spec)
    except DiagramSpecError as error:
        print(str(error), file=sys.stderr)
        return 2
    if scale != SCALE and scale > 1:
        image = image.resize((int(image.width * scale / SCALE), int(image.height * scale / SCALE)), Image.LANCZOS)
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        image.save(target, "PNG")
    except OSError as error:
        print(f"写入图片失败：{error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))


