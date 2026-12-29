import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Share2, X } from "lucide-react";
import { registerBackHandler } from "../lib/backHandler";
import {
  isTauriMobile,
  nativeSaveImageToGallery,
  nativeShareImageFile,
} from "../lib/mobileBridge";
import type { TierPosterOutput } from "../lib/tierPosterExporter";
import { useToast } from "../state/ToastContext";

interface TierPosterModalProps {
  poster: TierPosterOutput | null;
  onClose: () => void;
}

export const TierPosterModal: React.FC<TierPosterModalProps> = ({ poster, onClose }) => {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!poster) return;
    return registerBackHandler(() => {
      onClose();
      return true;
    });
  }, [onClose, poster]);

  if (!poster) return null;

  const fileName = `HoneyStarlight-Tier-${new Date().toISOString().slice(0, 10)}.png`;
  const base64Data = poster.dataUrl.replace(/^data:image\/png;base64,/, "");

  const handleSave = async () => {
    setBusy(true);
    try {
      if (isTauriMobile()) {
        const res = await nativeSaveImageToGallery(fileName, base64Data);
        notify(`已保存到手机相册：${res.savedPath}`, "success");
      } else {
        const a = document.createElement("a");
        a.href = poster.dataUrl;
        a.download = fileName;
        a.click();
        notify("已在浏览器触发海报下载", "success");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存相册失败", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleShare = async () => {
    setBusy(true);
    try {
      if (isTauriMobile()) {
        await nativeShareImageFile(fileName, base64Data);
      } else {
        notify("请在 Android 客户端内调用系统分享面板", "info");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "调起系统分享失败", "error");
    } finally {
      setBusy(false);
    }
  };

  const modal = (
    <div
      className="fixed inset-0 z-[110] flex flex-col bg-black/85 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        className="flex items-center justify-between px-4 pb-3 pt-[calc(env(safe-area-inset-top,14px)+12px)] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h3 className="text-base font-semibold">高清梯度榜海报</h3>
          <p className="text-[11px] text-white/65">
            {poster.width} × {poster.height} PNG · 本机渲染
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
          aria-label="关闭预览"
        >
          <X size={20} />
        </button>
      </div>

      <div
        className="flex-1 overflow-auto px-4 py-2"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={poster.dataUrl}
          alt="HACHI 个人梯度榜海报"
          className="mx-auto w-full max-w-2xl rounded-2xl border border-white/15 shadow-2xl"
        />
      </div>

      <div
        className="safe-pb flex gap-3 border-t border-white/10 bg-black/50 px-4 py-3"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSave()}
          className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white shadow disabled:opacity-50"
        >
          <Download size={16} /> 保存到相册
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleShare()}
          className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/10 text-sm font-semibold text-white disabled:opacity-50"
        >
          <Share2 size={16} /> 系统分享
        </button>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
};
