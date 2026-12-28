export interface EditableSliceRow {
  uid: string;
  title: string;
  artist: string;
  originalArtist: string;
  startText: string;
  endText: string;
  startSec: number;
  endSec: number;
}

export function parseTimeToSec(raw: string): number | null {
  const clean = raw.trim().replace("：", ":");
  if (!clean) return null;
  const parts = clean.split(":").map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function formatSecToTime(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${String(h).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

function splitTitleAndOriginal(rawTitle: string): { title: string; originalArtist: string } {
  const cleaned = rawTitle
    .replace(/^\d+[.)、\s-]+/, "")
    .replace(/^[-–—|·•\s]+/, "")
    .trim();
  const slashMatch = cleaned.match(/^(.+?)\s*[/／]\s*(.+)$/);
  if (slashMatch) {
    return {
      title: slashMatch[1].trim(),
      originalArtist: slashMatch[2].trim(),
    };
  }
  return { title: cleaned, originalArtist: "" };
}

export function parseSliceTimelineText(
  rawText: string,
  defaultArtist = "HACHI",
  totalDurationSec = 0
): EditableSliceRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rangeRegex =
    /(\d{1,2}:\d{2}(?::\d{2})?)\s*[-~～—–至到]\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*(.*)$/;
  const singleRegex = /^.*?(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/;

  const parsed: Array<{
    startSec: number;
    endSec: number | null;
    rawTitle: string;
  }> = [];

  for (const line of lines) {
    const rMatch = line.match(rangeRegex);
    if (rMatch) {
      const s = parseTimeToSec(rMatch[1]);
      const e = parseTimeToSec(rMatch[2]);
      if (s !== null && e !== null && e > s) {
        const prefixTitle = line.slice(0, rMatch.index ?? 0).trim();
        const suffixTitle = rMatch[3].trim();
        parsed.push({
          startSec: s,
          endSec: e,
          rawTitle: suffixTitle || prefixTitle || `切片 ${parsed.length + 1}`,
        });
        continue;
      }
    }

    const sMatch = line.match(singleRegex);
    if (sMatch) {
      const s = parseTimeToSec(sMatch[1]);
      if (s !== null) {
        parsed.push({
          startSec: s,
          endSec: null,
          rawTitle: sMatch[2].trim(),
        });
      }
    }
  }

  return parsed.map((item, idx) => {
    const nextStart = parsed[idx + 1]?.startSec;
    let endSec = item.endSec;
    if (endSec === null) {
      if (nextStart !== undefined && nextStart > item.startSec) {
        endSec = nextStart;
      } else if (totalDurationSec > item.startSec) {
        endSec = Math.min(totalDurationSec, item.startSec + 270);
      } else {
        endSec = item.startSec + 240;
      }
    }
    const { title, originalArtist } = splitTitleAndOriginal(item.rawTitle);
    return {
      uid: `sl_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: title || `歌回切片 ${idx + 1}`,
      artist: defaultArtist,
      originalArtist,
      startText: formatSecToTime(item.startSec),
      endText: formatSecToTime(endSec),
      startSec: item.startSec,
      endSec,
    };
  });
}
