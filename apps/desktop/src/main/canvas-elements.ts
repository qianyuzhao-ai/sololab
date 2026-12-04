/**
 * Excalidraw 元素规整器：把 Agent 传来的简化图形描述补全成 Excalidraw 可直接渲染的完整元素。
 *
 * 支持：
 * - `rectangle` / `ellipse` / `diamond` 上直接写 `label`，自动生成居中绑定的 `text` 子元素；
 * - `arrow` 上直接写 `fromId` / `toId`（以及可选 `label`），自动计算起终点边缘坐标并双向绑定；
 * - 独立 `text` 未给宽高时按字符数与行数自动估算；
 * - 补全 `seed`、`version`、`versionNonce`、`roughness`、`boundElements` 等 Excalidraw 必填字段。
 */
import { randomInt, randomUUID } from "node:crypto";
import type { CanvasElement } from "../shared/canvas.ts";

export type BoundRef = { id: string; type: "text" | "arrow" };

function randomSeed(): number {
  return randomInt(1, 2_000_000_000);
}

function defaultRoundness(type: string): { type: number } | null {
  if (type === "rectangle" || type === "diamond") return { type: 3 };
  if (type === "line" || type === "arrow") return { type: 2 };
  return null;
}

function estimateTextBox(text: string, fontSize: number): { width: number; height: number } {
  const lines = text.split("\n");
  let maxUnits = 1;
  for (const line of lines) {
    let units = 0;
    for (const ch of line) {
      units += ch.charCodeAt(0) > 0x7f ? 1.05 : 0.6;
    }
    if (units > maxUnits) maxUnits = units;
  }
  const width = Math.max(20, Math.ceil(maxUnits * fontSize + 8));
  const height = Math.max(fontSize * 1.25, Math.ceil(lines.length * fontSize * 1.25));
  return { width, height };
}

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function baseDefaults(raw: CanvasElement, type: string, now: number): CanvasElement {
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : randomUUID();
  return {
    id,
    type,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    width: num(raw.width, type === "text" ? 120 : 180),
    height: num(raw.height, type === "text" ? 28 : 80),
    angle: num(raw.angle, 0),
    strokeColor: str(raw.strokeColor, "#1e1e1e"),
    backgroundColor: str(raw.backgroundColor, "transparent"),
    fillStyle: str(raw.fillStyle, "solid"),
    strokeWidth: num(raw.strokeWidth, 2),
    strokeStyle: str(raw.strokeStyle, "solid"),
    roughness: num(raw.roughness, 1),
    opacity: num(raw.opacity, 100),
    groupIds: Array.isArray(raw.groupIds) ? raw.groupIds : [],
    frameId: raw.frameId ?? null,
    index: typeof raw.index === "string" ? raw.index : null,
    roundness: raw.roundness !== undefined ? raw.roundness : defaultRoundness(type),
    seed: num(raw.seed, randomSeed()),
    version: num(raw.version, 1),
    versionNonce: num(raw.versionNonce, randomSeed()),
    isDeleted: raw.isDeleted === true,
    boundElements: Array.isArray(raw.boundElements) ? [...raw.boundElements] : null,
    updated: num(raw.updated, now),
    link: typeof raw.link === "string" ? raw.link : null,
    locked: raw.locked === true,
  };
}

function appendBoundRef(element: CanvasElement, ref: BoundRef): void {
  const current = Array.isArray(element.boundElements)
    ? [...(element.boundElements as BoundRef[])]
    : [];
  if (!current.some((item) => item.id === ref.id)) {
    current.push(ref);
  }
  element.boundElements = current;
}

function buildBoundTextElement(
  text: string,
  container: CanvasElement,
  now: number,
  options?: { fontSize?: number; strokeColor?: string },
): CanvasElement {
  const fontSize = options?.fontSize ?? 16;
  const { width, height } = estimateTextBox(text, fontSize);
  const containerX = num(container.x, 0);
  const containerY = num(container.y, 0);
  const containerW = num(container.width, 180);
  const containerH = num(container.height, 80);

  return {
    ...baseDefaults({}, "text", now),
    x: containerX + (containerW - width) / 2,
    y: containerY + (containerH - height) / 2,
    width,
    height,
    strokeColor: options?.strokeColor ?? str(container.strokeColor, "#1e1e1e"),
    backgroundColor: "transparent",
    roundness: null,
    text,
    fontSize,
    fontFamily: 5,
    textAlign: "center",
    verticalAlign: "middle",
    containerId: container.id,
    originalText: text,
    autoResize: true,
    lineHeight: 1.25,
  };
}

function centerOf(el: CanvasElement): { cx: number; cy: number; hw: number; hh: number } {
  const x = num(el.x, 0);
  const y = num(el.y, 0);
  const w = num(el.width, 0);
  const h = num(el.height, 0);
  return { cx: x + w / 2, cy: y + h / 2, hw: w / 2, hh: h / 2 };
}

function edgePointToward(
  from: { cx: number; cy: number; hw: number; hh: number },
  to: { cx: number; cy: number },
  padding = 4,
): { x: number; y: number } {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  if (dx === 0 && dy === 0) return { x: from.cx, y: from.cy };
  const scaleX = from.hw > 0 ? Math.abs(dx) / (from.hw + padding) : 0;
  const scaleY = from.hh > 0 ? Math.abs(dy) / (from.hh + padding) : 0;
  const scale = Math.max(scaleX, scaleY, 1e-6);
  return {
    x: from.cx + dx / scale,
    y: from.cy + dy / scale,
  };
}

/**
 * 把输入的简写或完整元素列表规整为 Excalidraw 元素数组。
 * `existingElements` 用于解析跨批次的 `fromId` / `toId` 引用。
 */
export function normalizeCanvasElements(
  inputs: CanvasElement[],
  existingElements: CanvasElement[] = [],
): CanvasElement[] {
  const now = Date.now();
  const result: CanvasElement[] = [];
  const byId = new Map<string, CanvasElement>();

  for (const existing of existingElements) {
    if (typeof existing.id === "string") {
      byId.set(existing.id, existing);
    }
  }

  const pendingArrows: {
    arrow: CanvasElement;
    fromId?: string;
    toId?: string;
    label?: string;
    fontSize?: number;
  }[] = [];

  for (const raw of inputs) {
    if (!raw || typeof raw !== "object") continue;
    const type = str(raw.type, "rectangle");
    const label = typeof raw.label === "string" && raw.label.trim() ? raw.label : undefined;
    const fromId =
      typeof raw.fromId === "string" && raw.fromId.trim() ? raw.fromId.trim() : undefined;
    const toId = typeof raw.toId === "string" && raw.toId.trim() ? raw.toId.trim() : undefined;

    const clean: CanvasElement = { ...raw };
    delete clean.label;
    delete clean.fromId;
    delete clean.toId;

    const el = { ...clean, ...baseDefaults(clean, type, now) };

    if (type === "text") {
      const text = str(raw.text, label ?? "");
      const fontSize = num(raw.fontSize, 18);
      const estimated = estimateTextBox(text, fontSize);
      if (raw.width === undefined) el.width = estimated.width;
      if (raw.height === undefined) el.height = estimated.height;
      el.text = text;
      el.originalText = str(raw.originalText, text);
      el.fontSize = fontSize;
      el.fontFamily = num(raw.fontFamily, 5);
      el.textAlign = str(raw.textAlign, "left");
      el.verticalAlign = str(raw.verticalAlign, "top");
      el.containerId = raw.containerId ?? null;
      el.autoResize = raw.autoResize !== false;
      el.lineHeight = num(raw.lineHeight, 1.25);
    } else if (type === "arrow" || type === "line") {
      const points = Array.isArray(raw.points)
        ? raw.points
        : [
            [0, 0],
            [num(raw.width, 120), num(raw.height, 0)],
          ];
      el.points = points;
      el.lastCommittedPoint = raw.lastCommittedPoint ?? null;
      el.startBinding = raw.startBinding ?? null;
      el.endBinding = raw.endBinding ?? null;
      el.startArrowhead = raw.startArrowhead !== undefined ? raw.startArrowhead : null;
      el.endArrowhead =
        raw.endArrowhead !== undefined ? raw.endArrowhead : type === "arrow" ? "arrow" : null;
      el.elbowed = raw.elbowed === true;
    }

    result.push(el);
    byId.set(el.id as string, el);

    if (type === "arrow" && (fromId || toId)) {
      pendingArrows.push({
        arrow: el,
        fromId,
        toId,
        label,
        fontSize: typeof raw.fontSize === "number" ? raw.fontSize : undefined,
      });
    } else if (label && (type === "rectangle" || type === "ellipse" || type === "diamond")) {
      const textEl = buildBoundTextElement(label, el, now, {
        fontSize: typeof raw.fontSize === "number" ? raw.fontSize : 16,
      });
      appendBoundRef(el, { id: textEl.id as string, type: "text" });
      result.push(textEl);
      byId.set(textEl.id as string, textEl);
    } else if (label && type === "arrow") {
      const textEl = buildBoundTextElement(label, el, now, {
        fontSize: typeof raw.fontSize === "number" ? raw.fontSize : 14,
      });
      appendBoundRef(el, { id: textEl.id as string, type: "text" });
      result.push(textEl);
      byId.set(textEl.id as string, textEl);
    }
  }

  // 解析连线的 fromId / toId
  for (const item of pendingArrows) {
    const { arrow, fromId, toId, label, fontSize } = item;
    const fromEl = fromId ? byId.get(fromId) : undefined;
    const toEl = toId ? byId.get(toId) : undefined;

    if (fromEl && toEl) {
      const fromCenter = centerOf(fromEl);
      const toCenter = centerOf(toEl);
      const start = edgePointToward(fromCenter, toCenter);
      const end = edgePointToward(toCenter, fromCenter);
      const dx = end.x - start.x;
      const dy = end.y - start.y;

      arrow.x = start.x;
      arrow.y = start.y;
      arrow.width = Math.abs(dx);
      arrow.height = Math.abs(dy);
      arrow.points = [
        [0, 0],
        [dx, dy],
      ];
      arrow.startBinding = { elementId: fromEl.id, focus: 0, gap: 4 };
      arrow.endBinding = { elementId: toEl.id, focus: 0, gap: 4 };
      appendBoundRef(fromEl, { id: arrow.id as string, type: "arrow" });
      appendBoundRef(toEl, { id: arrow.id as string, type: "arrow" });
    }

    if (label) {
      const pts = arrow.points as [number, number][];
      const last = pts[pts.length - 1] ?? [0, 0];
      const midX = num(arrow.x, 0) + last[0] / 2;
      const midY = num(arrow.y, 0) + last[1] / 2;
      const textEl = buildBoundTextElement(
        label,
        {
          id: arrow.id,
          x: midX - 40,
          y: midY - 12,
          width: 80,
          height: 24,
          strokeColor: arrow.strokeColor,
        },
        now,
        { fontSize: fontSize ?? 14 },
      );
      appendBoundRef(arrow, { id: textEl.id as string, type: "text" });
      result.push(textEl);
      byId.set(textEl.id as string, textEl);
    }
  }

  return result;
}

export function applyCanvasElementUpdates(
  existing: CanvasElement[],
  updates: CanvasElement[],
): { elements: CanvasElement[]; updatedCount: number } {
  const now = Date.now();
  const next = existing.map((el) => ({ ...el }));
  const byId = new Map<string, CanvasElement>();
  for (const el of next) {
    if (typeof el.id === "string") byId.set(el.id, el);
  }

  let updatedCount = 0;
  for (const patch of updates) {
    const id = typeof patch.id === "string" ? patch.id.trim() : "";
    if (!id) continue;
    const target = byId.get(id);
    if (!target) continue;

    const label = typeof patch.label === "string" ? patch.label : undefined;
    const cleanPatch = { ...patch };
    delete cleanPatch.id;
    delete cleanPatch.label;

    Object.assign(target, cleanPatch, {
      version: num(target.version, 1) + 1,
      versionNonce: randomSeed(),
      updated: now,
    });
    updatedCount++;

    if (target.type === "text" && typeof patch.text === "string") {
      target.originalText = patch.text;
    }

    if (label !== undefined) {
      const boundText = next.find((el) => el.type === "text" && el.containerId === id);
      if (boundText) {
        boundText.text = label;
        boundText.originalText = label;
        const size = num(boundText.fontSize, 16);
        const box = estimateTextBox(label, size);
        boundText.width = box.width;
        boundText.height = box.height;
        boundText.x = num(target.x, 0) + (num(target.width, 180) - box.width) / 2;
        boundText.y = num(target.y, 0) + (num(target.height, 80) - box.height) / 2;
        boundText.version = num(boundText.version, 1) + 1;
        boundText.versionNonce = randomSeed();
        boundText.updated = now;
      } else {
        const textEl = buildBoundTextElement(label, target, now);
        appendBoundRef(target, { id: textEl.id as string, type: "text" });
        next.push(textEl);
        byId.set(textEl.id as string, textEl);
      }
    }
  }

  return { elements: next, updatedCount };
}

export function deleteCanvasElements(
  existing: CanvasElement[],
  ids: string[],
): { elements: CanvasElement[]; deletedCount: number } {
  const removeSet = new Set(ids.map((id) => id.trim()).filter(Boolean));
  if (removeSet.size === 0) return { elements: existing, deletedCount: 0 };

  // 级联删除绑定在被删图形上的文字
  for (const el of existing) {
    if (
      el.type === "text" &&
      typeof el.containerId === "string" &&
      removeSet.has(el.containerId) &&
      typeof el.id === "string"
    ) {
      removeSet.add(el.id);
    }
  }

  const remaining: CanvasElement[] = [];
  let deletedCount = 0;

  for (const el of existing) {
    if (typeof el.id === "string" && removeSet.has(el.id)) {
      deletedCount++;
      continue;
    }
    if (Array.isArray(el.boundElements)) {
      const filtered = (el.boundElements as BoundRef[]).filter((ref) => !removeSet.has(ref.id));
      remaining.push({
        ...el,
        boundElements: filtered.length > 0 ? filtered : null,
      });
    } else {
      remaining.push(el);
    }
  }

  return { elements: remaining, deletedCount };
}
