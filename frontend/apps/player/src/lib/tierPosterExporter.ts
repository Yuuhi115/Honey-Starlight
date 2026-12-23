import type { TrackSummary } from "@honey-starlight/shared";

export interface TierPosterTier {
  tier_index: number;
  label: string;
  color: string;
}

export interface TierPosterInput {
  tiers: TierPosterTier[];
  buckets: Record<number, string[]>;
  trackMap: Map<string, TrackSummary>;
  resolveCoverUrl: (rel: string | null) => string | null;
  nickname: string;
}

export interface TierPosterOutput {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

async function loadImageSafe(url: string): Promise<ImageBitmap | HTMLImageElement | null> {
  try {
    const res = await fetch(url, { mode: "cors" });
    if (res.ok) {
      const blob = await res.blob();
      if (typeof createImageBitmap === "function") {
        return await createImageBitmap(blob);
      }
      const objectUrl = URL.createObjectURL(blob);
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        };
        img.src = objectUrl;
      });
    }
  } catch {
    // fallback below
  }
  return null;
}

export async function renderTierPosterPng(input: TierPosterInput): Promise<TierPosterOutput> {
  const WIDTH = 2000;
  const MIN_HEIGHT = 1200;
  const PAD_X = 64;
  const HEADER_H = 148;
  const FOOTER_H = 64;
  const LABEL_W = 196;
  const ROW_GAP = 16;
  const CARD_W = 248;
  const CARD_H = 74;
  const CARD_GAP = 12;
  const ROW_PAD_X = 18;
  const ROW_PAD_Y = 16;

  const contentRightW = WIDTH - PAD_X * 2 - LABEL_W - ROW_PAD_X * 2;
  const cols = Math.max(1, Math.floor((contentRightW + CARD_GAP) / (CARD_W + CARD_GAP)));

  const rowHeights = input.tiers.map((_, idx) => {
    const count = (input.buckets[idx] ?? []).length;
    const lines = Math.max(1, Math.ceil(count / cols));
    return Math.max(114, ROW_PAD_Y * 2 + lines * CARD_H + (lines - 1) * CARD_GAP);
  });

  const rowsTotalH =
    rowHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, rowHeights.length - 1) * ROW_GAP;
  const HEIGHT = Math.max(MIN_HEIGHT, HEADER_H + rowsTotalH + FOOTER_H + 32);

  // Preload all unique cover images in parallel (capped concurrency via Promise.allSettled)
  const coverUrls = new Map<string, string>();
  for (let i = 0; i < input.tiers.length; i++) {
    for (const tid of input.buckets[i] ?? []) {
      const t = input.trackMap.get(tid);
      if (!t) continue;
      const u = input.resolveCoverUrl(t.cover_thumb_url || t.cover_full_url);
      if (u) coverUrls.set(tid, u);
    }
  }
  const coverBitmaps = new Map<string, ImageBitmap | HTMLImageElement>();
  const entries = Array.from(coverUrls.entries());
  const chunkSize = 12;
  for (let i = 0; i < entries.length; i += chunkSize) {
    const batch = entries.slice(i, i + chunkSize);
    const loaded = await Promise.all(
      batch.map(async ([tid, url]) => [tid, await loadImageSafe(url)] as const)
    );
    for (const [tid, bmp] of loaded) {
      if (bmp) coverBitmaps.set(tid, bmp);
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 Canvas 2D 渲染");

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  bg.addColorStop(0, "#090E1C");
  bg.addColorStop(0.55, "#101830");
  bg.addColorStop(1, "#0B1122");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Soft honey & starlight ambient glows
  const glow1 = ctx.createRadialGradient(280, 120, 10, 280, 120, 560);
  glow1.addColorStop(0, "rgba(245, 176, 65, 0.22)");
  glow1.addColorStop(1, "rgba(245, 176, 65, 0)");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const glow2 = ctx.createRadialGradient(WIDTH - 240, HEIGHT - 160, 10, WIDTH - 240, HEIGHT - 160, 620);
  glow2.addColorStop(0, "rgba(122, 162, 247, 0.16)");
  glow2.addColorStop(1, "rgba(122, 162, 247, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // Header
  const totalPlaced = Object.values(input.buckets).reduce((acc, arr) => acc + arr.length, 0);
  const dateStr = new Date().toISOString().slice(0, 10);

  ctx.fillStyle = "#F5B041";
  ctx.font = "600 18px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
  ctx.fillText("HONEY & STARLIGHT · HACHI PERSONAL TIER LIST", PAD_X, 56);

  ctx.fillStyle = "#F4F6FB";
  ctx.font = "700 42px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
  ctx.fillText(`${input.nickname || "HACHI 听众"} 的 HACHI 个人梯度榜`, PAD_X, 108);

  ctx.fillStyle = "#9CA8C7";
  ctx.font = "500 20px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
  const metaText = `${input.tiers.length} 层分级（1~${input.tiers.length} 分 → 10 分制归一化） · 已排 ${totalPlaced} 首 · ${dateStr}`;
  const metaW = ctx.measureText(metaText).width;
  ctx.fillText(metaText, WIDTH - PAD_X - metaW, 104);

  // Draw tier rows
  let cursorY = HEADER_H;
  for (let idx = 0; idx < input.tiers.length; idx++) {
    const tier = input.tiers[idx];
    const rowH = rowHeights[idx];
    const rowX = PAD_X;
    const rowW = WIDTH - PAD_X * 2;
    const trackIds = input.buckets[idx] ?? [];
    const rawScore = input.tiers.length - idx;
    const normScore = ((rawScore / input.tiers.length) * 10).toFixed(2);

    // Row container
    drawRoundedRect(ctx, rowX, cursorY, rowW, rowH, 22);
    ctx.fillStyle = "rgba(18, 25, 51, 0.82)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Left tier badge area
    ctx.save();
    drawRoundedRect(ctx, rowX, cursorY, rowW, rowH, 22);
    ctx.clip();
    ctx.fillStyle = `${tier.color}30`;
    ctx.fillRect(rowX, cursorY, LABEL_W, rowH);
    ctx.fillStyle = tier.color;
    ctx.fillRect(rowX + LABEL_W - 4, cursorY, 4, rowH);
    ctx.restore();

    ctx.fillStyle = "#F4F6FB";
    ctx.font = "700 30px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      truncateText(ctx, tier.label || `T${idx + 1}`, LABEL_W - 28),
      rowX + LABEL_W / 2,
      cursorY + rowH / 2 - 4
    );

    ctx.fillStyle = "#B8C4E0";
    ctx.font = "500 16px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
    ctx.fillText(`${rawScore}/${input.tiers.length} · ${normScore}分`, rowX + LABEL_W / 2, cursorY + rowH / 2 + 24);
    ctx.textAlign = "left";

    if (trackIds.length === 0) {
      ctx.fillStyle = "rgba(156, 168, 199, 0.45)";
      ctx.font = "400 18px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
      ctx.fillText("（暂未排入曲目）", rowX + LABEL_W + ROW_PAD_X + 8, cursorY + rowH / 2 + 6);
    } else {
      for (let k = 0; k < trackIds.length; k++) {
        const tid = trackIds[k];
        const track = input.trackMap.get(tid);
        if (!track) continue;
        const col = k % cols;
        const line = Math.floor(k / cols);
        const cx = rowX + LABEL_W + ROW_PAD_X + col * (CARD_W + CARD_GAP);
        const cy = cursorY + ROW_PAD_Y + line * (CARD_H + CARD_GAP);

        drawRoundedRect(ctx, cx, cy, CARD_W, CARD_H, 14);
        ctx.fillStyle = "rgba(26, 36, 71, 0.92)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
        ctx.lineWidth = 1;
        ctx.stroke();

        const coverSize = 54;
        const coverX = cx + 10;
        const coverY = cy + 10;
        const bmp = coverBitmaps.get(tid);
        ctx.save();
        drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 10);
        ctx.clip();
        if (bmp) {
          ctx.drawImage(bmp, coverX, coverY, coverSize, coverSize);
        } else {
          ctx.fillStyle = "#121933";
          ctx.fillRect(coverX, coverY, coverSize, coverSize);
          ctx.fillStyle = "#F5B041";
          ctx.font = "700 22px sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("♪", coverX + coverSize / 2, coverY + coverSize / 2 + 8);
          ctx.textAlign = "left";
        }
        ctx.restore();

        const textX = coverX + coverSize + 12;
        const textMaxW = CARD_W - (textX - cx) - 10;
        ctx.fillStyle = "#F4F6FB";
        ctx.font = "600 16px 'Noto Sans SC', 'Noto Sans JP', 'Microsoft YaHei UI', sans-serif";
        ctx.fillText(truncateText(ctx, track.title, textMaxW), textX, cy + 33);

        const sub = track.original_artist || track.album_title || track.artist || "HACHI";
        ctx.fillStyle = "#9CA8C7";
        ctx.font = "400 13px 'Noto Sans SC', 'Noto Sans JP', 'Microsoft YaHei UI', sans-serif";
        ctx.fillText(truncateText(ctx, sub, textMaxW), textX, cy + 55);
      }
    }

    cursorY += rowH + ROW_GAP;
  }

  // Footer
  ctx.fillStyle = "rgba(156, 168, 199, 0.65)";
  ctx.font = "400 16px 'Noto Sans SC', 'Microsoft YaHei UI', sans-serif";
  ctx.fillText(
    "Generated locally by Honey & Starlight · Midnight Singing Stream",
    PAD_X,
    HEIGHT - 26
  );

  // Release ImageBitmaps
  for (const bmp of coverBitmaps.values()) {
    if ("close" in bmp && typeof bmp.close === "function") {
      bmp.close();
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("生成 PNG 失败"))), "image/png");
  });
  const dataUrl = canvas.toDataURL("image/png");
  return { blob, dataUrl, width: WIDTH, height: HEIGHT };
}
