import React, { useEffect, useState } from "react";
import { Check, Copy, Download, Image as ImageIcon, Loader2, X } from "lucide-react";
import {
  renderTierPosterPng,
  type TierPosterInput,
  type TierPosterOutput,
} from "../lib/tierPosterExporter";
import { saveBinaryFileDialog } from "../lib/localDesktop";
import { isTauriRuntime } from "../lib/desktop";
import { useToast } from "../state/ToastContext";

interface TierExportModalProps {
  open: boolean;
  posterInput: TierPosterInput;
  onClose: () => void;
}

export const TierExportModal: React.FC<TierExportModalProps> = ({
  open,
  posterInput,
  onClose,
}) => {
  const { notify } = useToast();
  const [rendering, setRendering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<TierPosterOutput | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setRendering(true);
    setError(null);
    setCopied(false);
    setResult(null);
    void renderTierPosterPng(posterInput)
      .then((out) => {
        if (!cancelled) setResult(out);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "渲染分享长图失败");
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, posterInput]);

  if (!open) return null;

  const handleSavePng = async () => {
    if (!result || saving) return;
    setSaving(true);
    try {
      const dateStr = new Date().toISOString().slice(0, 10);
      const defaultName = `HACHI_TierList_${dateStr}.png`;
      if (isTauriRuntime()) {
        const bytes = new Uint8Array(await result.blob.arrayBuffer());
        const savedPath = await saveBinaryFileDialog(
          defaultName,
          "PNG 图片 (*.png)|*.png|所有文件 (*.*)|*.*",
          bytes
        );
        if (savedPath) {
          notify(`已保存高清长图至 ${savedPath}`, "success");
        }
      } else {
        const a = document.createElement("a");
        a.href = result.dataUrl;
        a.download = defaultName;
        a.click();
        notify("已开始下载高清分享长图 PNG", "success");
      }
    } catch (err) {
      const msg = typeof err === "string" ? err : err instanceof Error ? err.message : "保存失败";
      notify(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyClipboard = async () => {
    if (!result) return;
    try {
      if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
        throw new Error("当前环境不支持图片剪贴板，请改用「保存为 PNG」");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": result.blob })]);
      setCopied(true);
      notify("已复制高清分享长图到剪贴板，可直接粘贴分享", "success");
      window.setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      notify(err instanceof Error ? err.message : "复制到剪贴板失败", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="hs-glass flex max-h-[90vh] w-full max-w-4xl flex-col rounded-3xl p-6 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
              <ImageIcon size={17} className="text-[var(--accent-honey)]" />
              导出个人梯度分享长图
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {result
                ? `已渲染高清 PNG（${result.width} × ${result.height} px，宽度固定 2000px / 曲目多时自动加高防截断）`
                : "正在客户端本地离屏渲染高清长图（零服务器流量消耗）..."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-auto rounded-2xl border border-[var(--border-subtle)] bg-[#090E1C] p-3">
          {rendering ? (
            <div className="flex h-72 flex-col items-center justify-center gap-3 text-xs text-[var(--text-secondary)]">
              <Loader2 size={24} className="animate-spin text-[var(--accent-honey)]" />
              正在拉取专辑封面并合成 2000px 高清长图...
            </div>
          ) : error ? (
            <div className="flex h-56 items-center justify-center text-xs text-[var(--status-danger)]">
              {error}
            </div>
          ) : result ? (
            <img
              src={result.dataUrl}
              alt="HACHI 梯度表分享长图预览"
              className="mx-auto w-full rounded-xl shadow-lg"
            />
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            关闭
          </button>
          <button
            type="button"
            disabled={!result || rendering}
            onClick={() => void handleCopyClipboard()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-honey)] disabled:opacity-45"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            {copied ? "已复制图片" : "复制到剪贴板"}
          </button>
          <button
            type="button"
            disabled={!result || rendering || saving}
            onClick={() => void handleSavePng()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#0b1020] hover:brightness-110 disabled:opacity-45"
          >
            <Download size={14} />
            {saving ? "保存中..." : "保存为 PNG 文件"}
          </button>
        </div>
      </div>
    </div>
  );
};
