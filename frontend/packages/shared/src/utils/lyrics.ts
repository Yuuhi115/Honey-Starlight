import type { LyricLine } from "../types/api";

export function formatLyricTime(ms: number): string {
  const safe = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const centis = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export function parseLyricTime(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const hms = s.match(/^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (hms) {
    const h = Number(hms[1]);
    const m = Number(hms[2]);
    const sec = Number(hms[3]);
    const frac = hms[4] ? Number(hms[4].padEnd(3, "0")) : 0;
    return ((h * 60 + m) * 60 + sec) * 1000 + frac;
  }
  const ms = s.match(/^(\d{1,3}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (ms) {
    const m = Number(ms[1]);
    const sec = Number(ms[2]);
    const frac = ms[3] ? Number(ms[3].padEnd(3, "0")) : 0;
    return (m * 60 + sec) * 1000 + frac;
  }
  return null;
}

interface RawTimedRow {
  time_ms: number;
  text: string;
}

function extractLrcRows(raw: string): RawTimedRow[] {
  const rows: RawTimedRow[] = [];
  const tagRegex = /\[(\d{1,3}:\d{1,2}(?:[.,]\d{1,3})?)\]/g;
  for (const line of raw.replace(/\r/g, "").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    tagRegex.lastIndex = 0;
    while ((match = tagRegex.exec(trimmed)) !== null) {
      const parsed = parseLyricTime(match[1]);
      if (parsed !== null) timestamps.push(parsed);
    }
    const content = trimmed.replace(tagRegex, "").trim();
    if (timestamps.length > 0) {
      if (!content) continue;
      for (const ts of timestamps) {
        rows.push({ time_ms: ts, text: content });
      }
    }
  }
  rows.sort((a, b) => a.time_ms - b.time_ms);
  return rows;
}

export function parseLrcText(raw: string): LyricLine[] {
  const timed = extractLrcRows(raw);
  if (timed.length === 0) {
    return raw
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !/^\[[a-zA-Z]+:.*\]$/.test(l))
      .map((text, idx) => ({
        time_ms: idx * 3000,
        text,
        translation: null,
        romaji: null,
      }));
  }

  const merged: LyricLine[] = [];
  for (const row of timed) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.time_ms - row.time_ms) <= 50) {
      if (!prev.translation) {
        prev.translation = row.text;
      } else if (!prev.romaji) {
        prev.romaji = row.text;
      } else {
        merged.push({ time_ms: row.time_ms, text: row.text, translation: null, romaji: null });
      }
    } else {
      merged.push({ time_ms: row.time_ms, text: row.text, translation: null, romaji: null });
    }
  }
  return merged;
}

function attachTrack(base: LyricLine[], extraRows: RawTimedRow[], field: "translation" | "romaji") {
  if (extraRows.length === 0) return;
  for (const row of extraRows) {
    let bestIdx = -1;
    let bestDiff = 350;
    for (let i = 0; i < base.length; i++) {
      const diff = Math.abs(base[i].time_ms - row.time_ms);
      if (diff <= bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0 && !base[bestIdx][field]) {
      base[bestIdx][field] = row.text;
    }
  }
}

export function mergeBilingualLrc(
  mainRaw: string,
  translationRaw?: string | null,
  romajiRaw?: string | null
): LyricLine[] {
  const baseRows = extractLrcRows(mainRaw);
  const lines: LyricLine[] = baseRows.map((r) => ({
    time_ms: r.time_ms,
    text: r.text,
    translation: null,
    romaji: null,
  }));
  if (lines.length === 0) {
    return parseLrcText(mainRaw);
  }
  if (translationRaw) {
    attachTrack(lines, extractLrcRows(translationRaw), "translation");
  }
  if (romajiRaw) {
    attachTrack(lines, extractLrcRows(romajiRaw), "romaji");
  }
  return lines;
}

export function parseSubtitleText(raw: string): LyricLine[] {
  const blocks = raw.replace(/\r/g, "").replace(/^WEBVTT[^\n]*\n?/i, "").split(/\n{2,}/);
  const lines: LyricLine[] = [];
  for (const block of blocks) {
    const rows = block.split("\n").map((r) => r.trim()).filter(Boolean);
    const arrowIdx = rows.findIndex((r) => r.includes("-->"));
    if (arrowIdx < 0) continue;
    const startPart = rows[arrowIdx].split("-->")[0]?.trim() ?? "";
    const timeMs = parseLyricTime(startPart);
    if (timeMs === null) continue;
    const textRows = rows
      .slice(arrowIdx + 1)
      .map((r) => r.replace(/<[^>]+>/g, "").trim())
      .filter(Boolean);
    if (textRows.length === 0) continue;
    const text = textRows[0];
    const translation = textRows.length > 1 ? textRows.slice(1).join(" ") : null;
    const prev = lines[lines.length - 1];
    if (prev && prev.text === text && Math.abs(prev.time_ms - timeMs) < 500) continue;
    lines.push({ time_ms: timeMs, text, translation, romaji: null });
  }
  lines.sort((a, b) => a.time_ms - b.time_ms);
  return lines;
}

export function serializeLrc(lines: LyricLine[]): string {
  const sorted = [...lines].sort((a, b) => a.time_ms - b.time_ms);
  const out: string[] = [];
  for (const line of sorted) {
    const tag = `[${formatLyricTime(line.time_ms)}]`;
    out.push(`${tag}${line.text}`);
    if (line.translation?.trim()) {
      out.push(`${tag}${line.translation.trim()}`);
    }
    if (line.romaji?.trim()) {
      out.push(`${tag}${line.romaji.trim()}`);
    }
  }
  return out.join("\n");
}

export function findActiveLyricIndex(
  lines: LyricLine[],
  currentTimeMs: number,
  offsetMs = 0
): number {
  if (lines.length === 0) return -1;
  const effective = currentTimeMs + offsetMs;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time_ms <= effective) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

export interface RangeReanchorOptions {
  mode: "shift" | "linear";
  newStartMs: number;
  newEndMs?: number;
}

/**
 * 区间重锚定（M5）：对选定行区间 [startIdx, endIdx] 做整体平移或双锚点按比例线性重排。
 */
export function reanchorLyricRange(
  lines: LyricLine[],
  startIdx: number,
  endIdx: number,
  options: RangeReanchorOptions
): LyricLine[] {
  if (lines.length === 0) return lines;
  const lo = Math.max(0, Math.min(startIdx, endIdx));
  const hi = Math.min(lines.length - 1, Math.max(startIdx, endIdx));
  const newStart = Math.max(0, Math.round(options.newStartMs));
  const next = lines.map((l) => ({ ...l }));

  if (options.mode === "shift") {
    const delta = newStart - next[lo].time_ms;
    for (let i = lo; i <= hi; i++) {
      next[i].time_ms = Math.max(0, Math.round(next[i].time_ms + delta));
    }
    return next;
  }

  const newEnd = Math.max(newStart, Math.round(options.newEndMs ?? newStart));
  if (lo === hi) {
    next[lo].time_ms = newStart;
    return next;
  }

  const oldStart = next[lo].time_ms;
  const oldEnd = next[hi].time_ms;
  const oldSpan = oldEnd - oldStart;
  const newSpan = newEnd - newStart;

  for (let i = lo; i <= hi; i++) {
    const ratio = oldSpan > 0 ? (next[i].time_ms - oldStart) / oldSpan : (i - lo) / (hi - lo);
    const clampedRatio = Math.max(0, Math.min(1, ratio));
    next[i].time_ms = Math.max(0, Math.round(newStart + clampedRatio * newSpan));
  }
  return next;
}

function stripLeadingTimestamp(raw: string): string {
  return raw.replace(/^(?:\[\d{1,3}:\d{1,2}(?:[.,]\d{1,3})?\]\s*)+/, "").trim();
}

/**
 * 解析 BYOK AI 输出的三轨纯文本 JSON（容错处理 markdown 代码块或包装对象），
 * 严格按网易云三轨结构对齐输出 LyricLine[]（time_ms 统一初始化为 0 交由人工敲空格打点）。
 */
export function parseByokLyricsJson(raw: string): LyricLine[] {
  const cleaned = raw.trim();
  if (!cleaned) {
    throw new Error("AI 返回内容为空");
  }

  const candidates: string[] = [];
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    candidates.push(fenceMatch[1].trim());
  }
  const firstArr = cleaned.indexOf("[");
  const lastArr = cleaned.lastIndexOf("]");
  if (firstArr >= 0 && lastArr > firstArr) {
    candidates.push(cleaned.slice(firstArr, lastArr + 1));
  }
  candidates.push(cleaned);

  let parsed: unknown = null;
  let lastErr: unknown = null;
  for (const cand of candidates) {
    try {
      parsed = JSON.parse(cand);
      break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!parsed) {
    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr ?? "");
    throw new Error(`无法解析 AI 返回的 JSON 结构：${msg.slice(0, 120)}`);
  }

  const arr = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { lines?: unknown }).lines)
      ? (parsed as { lines: unknown[] }).lines
      : null;

  if (!arr || arr.length === 0) {
    throw new Error("AI 返回的 JSON 中未包含有效歌词行数组");
  }

  const result: LyricLine[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const rawText = String(obj.text ?? obj.original ?? obj.ja ?? "").trim();
    const text = stripLeadingTimestamp(rawText);
    if (!text) continue;
    const rawTrans = obj.translation ?? obj.zh ?? obj.cn ?? null;
    const rawRomaji = obj.romaji ?? obj.romanization ?? null;
    const translation =
      typeof rawTrans === "string" && rawTrans.trim() ? stripLeadingTimestamp(rawTrans) : null;
    const romaji =
      typeof rawRomaji === "string" && rawRomaji.trim() ? stripLeadingTimestamp(rawRomaji) : null;
    result.push({
      time_ms: 0,
      text,
      translation,
      romaji,
    });
  }

  if (result.length === 0) {
    throw new Error("解析后有效歌词行数为 0，请检查 Skill Prompt 或重试");
  }
  return result;
}
