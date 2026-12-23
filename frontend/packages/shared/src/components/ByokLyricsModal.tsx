import React, { useEffect, useState } from "react";
import type { LyricLine } from "../types/api";
import {
  DEFAULT_HACHI_LIVE_SKILL_PROMPT,
  loadByokConfig,
  saveByokConfig,
  type ByokAiConfig,
  type ByokGenerateResult,
  type ByokProgressSnapshot,
  type ByokStageProgress,
} from "../types/byok";
import { parseByokLyricsJson } from "../utils/lyrics";

export interface ByokLyricsModalProps {
  open: boolean;
  storageKey: string;
  trackTitle: string;
  originalArtist?: string | null;
  onGenerate: (params: {
    config: ByokAiConfig;
    referenceLyrics: string;
  }) => Promise<ByokGenerateResult>;
  onPollProgress?: () => Promise<ByokProgressSnapshot | null>;
  onImport: (lines: LyricLine[], mode: "replace" | "append") => void;
  onClose: () => void;
}

const StageBar: React.FC<{ title: string; stage: ByokStageProgress }> = ({ title, stage }) => {
  const pct = Math.max(0, Math.min(100, Math.round(stage.percent || 0)));
  const statusLabel =
    stage.status === "done"
      ? "完成"
      : stage.status === "active"
        ? `${pct}%`
        : stage.status === "error"
          ? "失败"
          : stage.status === "skipped"
            ? "已跳过"
            : "等待中";
  const barColor =
    stage.status === "error"
      ? "bg-[var(--status-danger)]"
      : stage.status === "done"
        ? "bg-[var(--status-success)]"
        : stage.status === "skipped"
          ? "bg-[var(--border-subtle)]"
          : "bg-[var(--accent-honey)]";
  const badgeColor =
    stage.status === "error"
      ? "text-[var(--status-danger)]"
      : stage.status === "done"
        ? "text-[var(--status-success)]"
        : stage.status === "active"
          ? "text-[var(--accent-honey)]"
          : "text-[var(--text-secondary)]";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-medium text-[var(--text-primary)]">{title}</span>
        <span className={`truncate ${badgeColor}`}>
          {stage.detail || statusLabel} · {statusLabel}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${stage.status === "skipped" ? 100 : pct}%` }}
        />
      </div>
    </div>
  );
};

export const ByokLyricsModal: React.FC<ByokLyricsModalProps> = ({
  open,
  storageKey,
  trackTitle,
  originalArtist,
  onGenerate,
  onPollProgress,
  onImport,
  onClose,
}) => {
  const [cfg, setCfg] = useState<ByokAiConfig>(() => loadByokConfig(storageKey));
  const [referenceLyrics, setReferenceLyrics] = useState("");
  const [showSkill, setShowSkill] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asrTranscript, setAsrTranscript] = useState<string | null>(null);
  const [rawOutput, setRawOutput] = useState("");
  const [showRawOutput, setShowRawOutput] = useState(false);
  const [progress, setProgress] = useState<ByokProgressSnapshot | null>(null);
  const [previewLines, setPreviewLines] = useState<LyricLine[]>([]);

  useEffect(() => {
    if (open) {
      setCfg(loadByokConfig(storageKey));
      setError(null);
    }
  }, [open, storageKey]);

  if (!open) return null;

  const updateCfg = (patch: Partial<ByokAiConfig>) => {
    setCfg((prev) => {
      const next = { ...prev, ...patch };
      saveByokConfig(storageKey, next);
      return next;
    });
  };

  const applyPreset = (preset: "gemini" | "qwen_omni" | "zhipu_two_step") => {
    if (preset === "gemini") {
      updateCfg({
        mode: "multimodal_single",
        multimodalProvider: "gemini",
        mmBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
        mmModel: "gemini-2.5-flash",
      });
    } else if (preset === "qwen_omni") {
      updateCfg({
        mode: "multimodal_single",
        multimodalProvider: "openai_compatible",
        mmBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        mmModel: "qwen-omni-turbo",
      });
    } else {
      updateCfg({
        mode: "asr_plus_llm",
        asrBaseUrl: "https://open.bigmodel.cn/api/paas/v4/audio/transcriptions",
        asrModel: "glm-asr-2512",
        llmBaseUrl: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
        llmModel: "glm-4.5-flash",
      });
    }
  };

  const handleReparseRaw = () => {
    setError(null);
    try {
      const parsed = parseByokLyricsJson(rawOutput);
      setPreviewLines(parsed);
      setShowRawOutput(false);
    } catch (err) {
      const msg =
        typeof err === "string" ? err : err instanceof Error ? err.message : "重新解析失败";
      setError(msg);
      setShowRawOutput(true);
    }
  };

  const handleRun = async () => {
    setError(null);
    setAsrTranscript(null);
    setRawOutput("");
    setShowRawOutput(false);
    if (cfg.mode === "multimodal_single" && !cfg.mmApiKey.trim()) {
      setError("请先填写原生音频模型的 API Key（仅保存在本机，不会上传服务器）");
      return;
    }
    if (cfg.mode === "asr_plus_llm" && (!cfg.asrApiKey.trim() || !cfg.llmApiKey.trim())) {
      setError("两步模式请填写 ASR 与文本模型的 API Key（若同一平台可填相同 Key）");
      return;
    }
    setRunning(true);
    setProgress({
      active: true,
      mode: cfg.mode,
      transcode: { status: "active", percent: 5, detail: "准备启动预处理..." },
      asr:
        cfg.mode === "asr_plus_llm"
          ? { status: "pending", percent: 0, detail: "等待 25s 分段语音转写" }
          : { status: "skipped", percent: 100, detail: "原生多模态直出，无需独立 ASR" },
      llm: { status: "pending", percent: 0, detail: "等待 AI 生成三轨歌词" },
      asr_preview: "",
      error: null,
    });
    const timer = onPollProgress
      ? window.setInterval(() => {
          void onPollProgress()
            .then((snap) => {
              if (!snap) return;
              setProgress(snap);
              if (snap.asr_preview.trim()) setAsrTranscript(snap.asr_preview);
            })
            .catch(() => undefined);
        }, 350)
      : null;
    try {
      saveByokConfig(storageKey, cfg);
      const res = await onGenerate({ config: cfg, referenceLyrics: referenceLyrics.trim() });
      if (res.asr_transcript) setAsrTranscript(res.asr_transcript);
      setRawOutput(res.raw_text || "");
      try {
        const parsed = parseByokLyricsJson(res.raw_text);
        setPreviewLines(parsed);
      } catch (parseErr) {
        setShowRawOutput(true);
        throw parseErr;
      }
    } catch (err) {
      const msg =
        typeof err === "string" ? err : err instanceof Error ? err.message : "AI 歌回歌词生成失败";
      setError(msg);
    } finally {
      if (timer !== null) window.clearInterval(timer);
      if (onPollProgress) {
        try {
          const finalSnap = await onPollProgress();
          if (finalSnap) {
            setProgress(finalSnap);
            if (finalSnap.asr_preview.trim()) setAsrTranscript(finalSnap.asr_preview);
          }
        } catch {
          // ignore
        }
      }
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="hs-glass flex max-h-[90vh] w-full max-w-4xl flex-col rounded-3xl p-6 shadow-2xl">
        <div className="mb-3 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              BYOK AI 歌回三轨纯文本生成（不含时间轴）
            </h3>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              当前曲目：{trackTitle}
              {originalArtist ? ` · 原唱 ${originalArtist}` : ""} · API Key 严格仅存本机，直连外部模型，自动识别歌词、`[笑场]` 与口播并按网易云三轨规范输出
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
          >
            关闭
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--bg-elevated)]/70 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => updateCfg({ mode: "multimodal_single" })}
                className={`rounded-xl px-3 py-1.5 font-medium transition ${
                  cfg.mode === "multimodal_single"
                    ? "bg-[var(--accent-honey)] text-[#111522]"
                    : "border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                通道 1：原生音频直出（推荐）
              </button>
              <button
                type="button"
                onClick={() => updateCfg({ mode: "asr_plus_llm" })}
                className={`rounded-xl px-3 py-1.5 font-medium transition ${
                  cfg.mode === "asr_plus_llm"
                    ? "bg-[var(--accent-honey)] text-[#111522]"
                    : "border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                通道 2：ASR 听写 + LLM 整理两步串联
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[var(--text-secondary)]">快捷预设：</span>
              <button
                type="button"
                onClick={() => applyPreset("gemini")}
                className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:border-[var(--accent-honey)]"
              >
                Gemini 2.5 Flash
              </button>
              <button
                type="button"
                onClick={() => applyPreset("qwen_omni")}
                className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:border-[var(--accent-honey)]"
              >
                Qwen-Omni
              </button>
              <button
                type="button"
                onClick={() => applyPreset("zhipu_two_step")}
                className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:border-[var(--accent-honey)]"
              >
                智谱 GLM-ASR + GLM
              </button>
            </div>
          </div>

          {cfg.mode === "multimodal_single" ? (
            <div className="grid gap-2.5 rounded-2xl border border-[var(--border-subtle)] p-3 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">接口协议类型</span>
                <select
                  value={cfg.multimodalProvider}
                  onChange={(e) =>
                    updateCfg({
                      multimodalProvider: e.target.value as ByokAiConfig["multimodalProvider"],
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                >
                  <option value="gemini">Google Gemini 原生协议（inline_data）</option>
                  <option value="openai_compatible">OpenAI 兼容多模态（input_audio / Qwen-Omni）</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">模型名</span>
                <input
                  value={cfg.mmModel}
                  onChange={(e) => updateCfg({ mmModel: e.target.value })}
                  placeholder="gemini-2.5-flash"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">Base URL / Endpoint</span>
                <input
                  value={cfg.mmBaseUrl}
                  onChange={(e) => updateCfg({ mmBaseUrl: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">API Key（仅存本机）</span>
                <input
                  type="password"
                  value={cfg.mmApiKey}
                  onChange={(e) => updateCfg({ mmApiKey: e.target.value })}
                  placeholder="AIza... 或 sk-..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
            </div>
          ) : (
            <div className="grid gap-2.5 rounded-2xl border border-[var(--border-subtle)] p-3 md:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">1) ASR 接口地址</span>
                <input
                  value={cfg.asrBaseUrl}
                  onChange={(e) => updateCfg({ asrBaseUrl: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">ASR 模型名</span>
                <input
                  value={cfg.asrModel}
                  onChange={(e) => updateCfg({ asrModel: e.target.value })}
                  placeholder="glm-asr-2512"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">ASR API Key</span>
                <input
                  type="password"
                  value={cfg.asrApiKey}
                  onChange={(e) => updateCfg({ asrApiKey: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">2) 文本 LLM 接口地址</span>
                <input
                  value={cfg.llmBaseUrl}
                  onChange={(e) => updateCfg({ llmBaseUrl: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">文本 LLM 模型名</span>
                <input
                  value={cfg.llmModel}
                  onChange={(e) => updateCfg({ llmModel: e.target.value })}
                  placeholder="glm-4.5-flash / deepseek-chat"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">文本 LLM API Key</span>
                <input
                  type="password"
                  value={cfg.llmApiKey}
                  onChange={(e) => updateCfg({ llmApiKey: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <div className="md:col-span-3 rounded-xl bg-[var(--bg-elevated)]/60 px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                自动预处理：两步模式会自动调用本机 <code className="text-[var(--text-primary)]">ffmpeg</code> 将音频转为 16kHz 单声道 MP3；使用智谱 <code className="text-[var(--text-primary)]">GLM-ASR</code> 时会自动按 25 秒分段转写再拼接（适配官方 30 秒单次上限），整首 3~5 分钟曲目约需 30~120 秒。
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-[var(--text-secondary)]">
                可选：粘贴原唱参考歌词（帮助 AI 更精准核对汉字与歌回改词/笑场位置）
              </span>
              <textarea
                rows={4}
                value={referenceLyrics}
                onChange={(e) => setReferenceLyrics(e.target.value)}
                placeholder="可从网易云/网上粘贴原唱歌词纯文本，留空则完全按音频听写..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
              />
            </label>
            <div className="space-y-2">
              <label className="block">
                <span className="mb-1 block text-[var(--text-secondary)]">可选本机代理（访问海外 API 时填写）</span>
                <input
                  value={cfg.proxyUrl}
                  onChange={(e) => updateCfg({ proxyUrl: e.target.value })}
                  placeholder="留空直连，如 http://127.0.0.1:7890"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[var(--text-primary)] outline-none"
                />
              </label>
              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => setShowSkill((v) => !v)}
                  className="text-[11px] text-[var(--accent-star)] underline-offset-2 hover:underline"
                >
                  {showSkill ? "收起 HACHI 歌回 Skill Prompt" : "查看 / 微调 HACHI 歌回 Skill Prompt"}
                </button>
                {showSkill && (
                  <button
                    type="button"
                    onClick={() => updateCfg({ skillPrompt: DEFAULT_HACHI_LIVE_SKILL_PROMPT })}
                    className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
                  >
                    恢复默认 Skill
                  </button>
                )}
              </div>
              {showSkill && (
                <textarea
                  rows={5}
                  value={cfg.skillPrompt}
                  onChange={(e) => updateCfg({ skillPrompt: e.target.value })}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 font-mono text-[11px] text-[var(--text-primary)] outline-none"
                />
              )}
            </div>
          </div>

          {progress && (
            <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 p-3">
              <StageBar
                title={
                  progress.mode === "asr_plus_llm"
                    ? "① ffmpeg 音频转码与 25s 分段"
                    : "① 读取并编码音频"
                }
                stage={progress.transcode}
              />
              {progress.mode === "asr_plus_llm" && (
                <StageBar title="② 25s 分段 ASR 语音转写" stage={progress.asr} />
              )}
              <StageBar title="③ AI 流式生成三轨歌词" stage={progress.llm} />
            </div>
          )}

          {error && <div className="rounded-xl bg-red-500/15 px-3 py-2 text-xs text-[var(--status-danger)]">{error}</div>}

          {asrTranscript && (
            <div className="rounded-xl bg-[var(--bg-elevated)]/60 p-2.5 text-[11px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">ASR 转写草稿：</span>
              {asrTranscript.slice(0, 260)}
              {asrTranscript.length > 260 ? "…" : ""}
            </div>
          )}

          {rawOutput && (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowRawOutput((v) => !v)}
                  className="text-[11px] font-medium text-[var(--accent-star)] hover:underline"
                >
                  {showRawOutput
                    ? "收起 AI 原始输出"
                    : `查看 / 手动编辑 AI 原始输出（${rawOutput.length} 字符）`}
                </button>
                {showRawOutput && (
                  <button
                    type="button"
                    onClick={handleReparseRaw}
                    className="rounded-lg bg-[var(--accent-honey)] px-2.5 py-1 text-[11px] font-semibold text-[#111522] hover:brightness-110"
                  >
                    重新解析原始输出
                  </button>
                )}
              </div>
              {showRawOutput && (
                <textarea
                  rows={6}
                  value={rawOutput}
                  onChange={(e) => setRawOutput(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 font-mono text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                />
              )}
            </div>
          )}

          {previewLines.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-[var(--status-success)]">
                  已生成 {previewLines.length} 行三轨歌回脚本（时间轴初始为 00:00.00，导入后敲空格打点即可）
                </span>
              </div>
              <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                {previewLines.map((line, i) => (
                  <div key={i} className="rounded-lg bg-[var(--bg-surface)]/80 px-2.5 py-1.5">
                    <div className="font-medium text-[var(--text-primary)]">
                      <span className="mr-2 text-[10px] text-[var(--text-secondary)]">#{i + 1}</span>
                      {line.text}
                    </div>
                    {line.translation && (
                      <div className="text-[11px] text-[var(--accent-honey)]">{line.translation}</div>
                    )}
                    {line.romaji && (
                      <div className="text-[11px] text-[var(--text-secondary)]">{line.romaji}</div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRun()}
            className="rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#111522] hover:brightness-110 disabled:opacity-50"
          >
            {running
              ? "正在调用本机 BYOK AI 解析音频（分段转写与三轨整理约 30~120 秒）..."
              : "开始生成三轨歌回文本"}
          </button>

          {previewLines.length > 0 && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  onImport(previewLines, "append");
                  onClose();
                }}
                className="rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-honey)]"
              >
                追加到现有歌词
              </button>
              <button
                type="button"
                onClick={() => {
                  onImport(previewLines, "replace");
                  onClose();
                }}
                className="rounded-xl bg-[var(--accent-star)] px-3.5 py-2 text-xs font-semibold text-[#0b1020] hover:brightness-110"
              >
                替换导入并去敲空格打点
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
