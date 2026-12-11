import { randomUUID } from "node:crypto";
import type { PdfChunk } from "./pdf-types.js";

export interface PositionedText {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Cell {
  x: number;
  right: number;
  text: string;
}

function groupLines(items: PositionedText[]) {
  const rows: { y: number; items: PositionedText[] }[] = [];
  for (const item of items.filter(({ text }) => text.trim()).sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1);
    if (row && Math.abs(row.y - item.y) <= 3) row.items.push(item);
    else rows.push({ y: item.y, items: [item] });
  }

  return rows.map(({ y, items: row }) => {
    const cells: Cell[] = [];
    for (const item of row.sort((a, b) => a.x - b.x)) {
      const text = item.text.trim();
      const previous = cells.at(-1);
      if (previous && item.x - previous.right <= Math.max(10, item.height)) {
        previous.text += " " + text;
        previous.right = Math.max(previous.right, item.x + item.width);
      } else {
        cells.push({ x: item.x, right: item.x + item.width, text });
      }
    }
    return { y, cells };
  });
}

type Structure = { role: string; children: Structure[] } | { type: string; id: string };
type TextRange = { start: number; end: number };

export function taggedTables(
  root: Structure | null,
  items: PositionedText[],
  ranges: ReadonlyMap<string, TextRange>,
) {
  const blocks: string[] = [];
  const used = new Set<number>();

  function indexes(node: Structure): number[] {
    if ("role" in node) return node.children.flatMap(indexes);
    const range = node.type === "content" ? ranges.get(node.id) : undefined;
    return range ? Array.from({ length: range.end - range.start }, (_, i) => range.start + i) : [];
  }

  function readTable(table: Extract<Structure, { role: string }>) {
    const headings: string[] = [];
    const headingIndexes: number[] = [];

    function readRows(node: Structure) {
      if (!("role" in node) || node.role === "Table") return;
      if (node.role !== "TR") {
        node.children.forEach(readRows);
        return;
      }

      const cells = node.children.filter((cell) => "role" in cell && (cell.role === "TH" || cell.role === "TD"));
      const itemIndexes = cells.map((cell) => [...new Set(indexes(cell))]);
      const values = itemIndexes.map((indices) => indices.map((i) => items[i].text.trim()).filter(Boolean).join(" "));
      if (!values.some(Boolean)) return;

      if (cells.every((cell) => "role" in cell && cell.role === "TH")) {
        headings.push(values.join(" | "));
        headingIndexes.push(...itemIndexes.flat());
        return;
      }
      blocks.push([...headings, values.join(" | ")].join("\n"));
      for (const index of headingIndexes) used.add(index);
      for (const index of itemIndexes.flat()) used.add(index);
    }

    table.children.forEach(readRows);
  }

  function visit(node: Structure) {
    if (!("role" in node)) return;
    if (node.role === "Table") readTable(node);
    else node.children.forEach(visit);
  }

  if (root) visit(root);
  return { blocks, used };
}

function aligned(header: Cell[], row: Cell[]) {
  return header.length > 1 && header.length === row.length &&
    header.every((cell, index) => Math.abs(cell.x - row[index].x) <= 8);
}

function splitProse(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    let end = remaining.lastIndexOf("\n", limit);
    if (end < limit / 2) end = remaining.lastIndexOf(" ", limit);
    if (end < limit / 2) end = limit;
    // Keep UTF-16 surrogate pairs together when splitting a long token.
    if (/^[\uDC00-\uDFFF]$/.test(remaining[end])) end--;
    chunks.push(remaining.slice(0, end).trim());
    remaining = remaining.slice(end).trimStart();
  }
  if (remaining.trim()) chunks.push(remaining.trim());
  return chunks;
}

export function chunkPage(
  items: PositionedText[],
  filename: string,
  pageNumber: number,
  tagged?: ReturnType<typeof taggedTables>,
): PdfChunk[] {
  const rows = groupLines(items.filter((_, index) => !tagged?.used.has(index)));
  const blocks: string[] = [];
  let prose: string[] = [];

  for (let index = 0; index < rows.length; index++) {
    const header = rows[index].cells;
    let end = index + 1;
    while (end < rows.length && rows[end - 1].y - rows[end].y <= 36 && aligned(header, rows[end].cells)) end++;

    if (end === index + 1) {
      prose.push(header.map((cell) => cell.text).join(" | "));
      continue;
    }

    blocks.push(...splitProse(prose.join("\n"), 1_200));
    prose = [];
    const headings = header.map((cell) => cell.text).join(" | ");
    for (const { cells } of rows.slice(index + 1, end)) {
      blocks.push(headings + "\n" + cells.map((cell) => cell.text).join(" | "));
    }
    index = end - 1;
  }

  blocks.push(...splitProse(prose.join("\n"), 1_200));
  if (tagged) blocks.push(...tagged.blocks);
  return blocks.map((text, position) => ({ id: randomUUID(), filename, pageNumber, position, text }));
}
