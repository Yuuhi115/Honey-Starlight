import React, { useEffect, useState } from "react";
import {
  DEFAULT_HACHI_LIVE_SKILL_PROMPT,
  loadByokConfig,
  parseByokLyricsJson,
  saveByokConfig,
  type ByokAiConfig,
  type ByokStageProgress,
  type LyricLine,
} from "@honey-starlight/shared";
import { ChevronDown, ChevronUp, ShieldCheck, Sparkles, Square } from "lucide-react";
import {
  byokCancel,
  byokGetStatus,
  runMobileByokJob,
  type MobileByokStatus,
} from "../lib/lyricsBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

const MOBILE_BYOK_KEY = "hs_mobile_byok_config_v1";

interface MobileByokSheetProps {
  open: boolean;
  onClose: () => void;
  trackTitle: string;
  originalArtist?: string | null;
  audioFilePath?: string | null;
  audioUrl?: string | null;
  onImport: (lines: LyricLine[], mode: "replace" | "append") => void;
}

const StageBar: React.FC<{ title: string; stage: ByokStageProgress }> = ({ title, stage }) => {
  const pct = Math.max(0, Math.min(100, Math.round(stage.percent || 0)));
  const statusText =
    stage.status === "done"
      ? "完成"
      : stage.status === "active"
        ? `${pct}%`
        : stage.status === "error"
          ? "失败"
          : stage.status === "skipped"
            ? "跳过"
            : "等待中";
  const barCls =
    stage.status === "error"
      ? "bg-[var(--status-danger)]"
      : stage.status === "done"
        ? "bg-[var(--status-success)]"
        : stage.status === "skipped"
          ? "bg-[var(--border-strong)]"
          : "bg-[var(--accent-honey)]";

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[var(--text-primary)]">{title}</span>
        <span className="tabular-nums text-[var(--text-secondary)]">{statusText}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barCls}`}
          style={{ width: `${stage.status === "skipped" ? 100 : pct}%` }}
        />
      </div>
      <p className="text-[10px] text-[var(--text-secondary)]">{stage.detail}</p>
    </div>
  );
};

export const MobileByokSheet: React.FC<MobileByokSheetProps> = ({
  open,
  onClose,
  trackTitle,
  originalArtist,
  audioFilePath,
  audioUrl,
  onImport,
}) => {
  const { notify } = useToast();
  const [config, setConfig] = useState<ByokAiConfig>(() => loadByokConfig(MOBILE_BYOK_KEY));
  const [referenceLyrics, setReferenceLyrics] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<MobileByokStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rawText, setRawText] = useState("");
  const [rawEditorOpen, setRawEditorOpen] = useState(false);
  const [previewLines, setPreviewLines] = useState<LyricLine[]>([]);

  const updateCfg = (patch: Partial<ByokAiConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveByokConfig(MOBILE_BYOK_KEY, next);
      return next;
    });
  };

  useEffect(() => {
    if (!open || !isTauriMobile()) return;
    void byokGetStatus()
      .then((st) => {
        if (st.state === "running") {
          setStatus(st);
          setRunning(true);
        }
      })
      .catch(() => undefined);
  }, [open]);

  const handleStart = async () => {
    if (!isTauriMobile()) {
      notify("BYOK AI 原生音频转码与流式解析仅在 Android 客户端可用", "info");
      return;
    }
    if (config.mode === "asr_plus_llm") {
      if (!config.asrApiKey.trim() || !config.llmApiKey.trim()) {
        setError("两步模式需填写 ASR API Key 与 LLM API Key（例如智谱同一 Key 可填两处）");
        return;
      }
    } else if (!config.mmApiKey.trim()) {
      setError("单步多模态模式需填写模型 API Key");
      return;
    }

    setError(null);
    setPreviewLines([]);
    setRawText("");
    setRawEditorOpen(false);
    setRunning(true);

    try {
      const res = await runMobileByokJob({
        config,
        trackTitle,
        originalArtist,
        referenceLyrics,
        audioFilePath,
        audioUrl,
        onStatus: (st) => setStatus(st),
      });
      setRawText(res.raw_text);
      try {
        const parsed = parseByokLyricsJson(res.raw_text);
        if (parsed.length === 0) throw new Error("未解析到有效歌词行");
        setPreviewLines(parsed);
        notify(`已生成 ${parsed.length} 行三轨歌词，可一键导入打点`, "success");
      } catch (parseErr) {
        setRawEditorOpen(true);
        setError(
          `AI 已返回内容，但 JSON 存在格式瑕疵（${
            parseErr instanceof Error ? parseErr.message : "解析失败"
          }），可在下方微调原始文本后重新解析。`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "BYOK AI 生成失败");
    } finally {
      setRunning(false);
    }
  };

  const handleReparseRaw = () => {
    setError(null);
    try {
      const parsed = parseByokLyricsJson(rawText);
      if (parsed.length === 0) throw new Error("未解析到有效歌词行");
      setPreviewLines(parsed);
      setRawEditorOpen(false);
      notify(`容错解析成功，共 ${parsed.length} 行`, "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "重新解析失败");
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="BYOK AI 歌回三轨歌词生成"
      subtitle="前台服务防杀保活 · Key 仅存于手机本机"
      maxHeightClass="max-h-[90vh]"
    >
      <div className="space-y-4 pb-5">
        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => updateCfg({ mode: "asr_plus_llm" })}
            className={`min-h-[48px] rounded-2xl px-3 py-2 text-left text-xs transition ${
              config.mode === "asr_plus_llm"
                ? "bg-[var(--accent-honey)] font-semibold text-white shadow-sm"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <div>两步（ASR + 文本）</div>
            <div className="text-[10px] opacity-85">推荐智谱免费/低价模型</div>
          </button>
          <button
            type="button"
            disabled={running}
            onClick={() => updateCfg({ mode: "multimodal_single" })}
            className={`min-h-[48px] rounded-2xl px-3 py-2 text-left text-xs transition ${
              config.mode === "multimodal_single"
                ? "bg-[var(--accent-honey)] font-semibold text-white shadow-sm"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            <div>单步原生音频模型</div>
            <div className="text-[10px] opacity-85">Gemini / Qwen-Omni</div>
          </button>
        </div>

        {/* Credentials */}
        {config.mode === "asr_plus_llm" ? (
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 text-xs">
            <p className="font-semibold text-[var(--text-primary)]">第 1 步：语音听写（ASR，25s 自动分段）</p>
            <input
              value={config.asrBaseUrl}
              onChange={(e) => updateCfg({ asrBaseUrl: e.target.value })}
              placeholder="ASR 接口地址"
              className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={config.asrModel}
                onChange={(e) => updateCfg({ asrModel: e.target.value })}
                placeholder="模型名 (glm-asr-2512)"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
              <input
                type="password"
                value={config.asrApiKey}
                onChange={(e) => updateCfg({ asrApiKey: e.target.value })}
                placeholder="ASR API Key"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
            </div>

            <p className="pt-1 font-semibold text-[var(--text-primary)]">第 2 步：三轨翻译与罗马音整理（LLM 流式）</p>
            <input
              value={config.llmBaseUrl}
              onChange={(e) => updateCfg({ llmBaseUrl: e.target.value })}
              placeholder="LLM Chat Completions 地址"
              className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={config.llmModel}
                onChange={(e) => updateCfg({ llmModel: e.target.value })}
                placeholder="模型名 (glm-4.5-flash)"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
              <input
                type="password"
                value={config.llmApiKey}
                onChange={(e) => updateCfg({ llmApiKey: e.target.value })}
                placeholder="LLM API Key"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["gemini", "Gemini 原生 API"],
                  ["openai_compatible", "OpenAI 兼容多模态"],
                ] as const
              ).map(([prov, label]) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => updateCfg({ multimodalProvider: prov })}
                  className={`h-9 rounded-xl font-medium ${
                    config.multimodalProvider === prov
                      ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <input
              value={config.mmBaseUrl}
              onChange={(e) => updateCfg({ mmBaseUrl: e.target.value })}
              placeholder="API Base URL"
              className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={config.mmModel}
                onChange={(e) => updateCfg({ mmModel: e.target.value })}
                placeholder="gemini-2.5-flash"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
              <input
                type="password"
                value={config.mmApiKey}
                onChange={(e) => updateCfg({ mmApiKey: e.target.value })}
                placeholder="API Key"
                className="h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
            </div>
          </div>
        )}

        {/* Reference lyrics */}
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-[var(--text-secondary)]">
            原唱参考歌词（可选，粘贴后可大幅提升日文与专有名词准确度）
          </label>
          <textarea
            rows={3}
            value={referenceLyrics}
            onChange={(e) => setReferenceLyrics(e.target.value)}
            placeholder="可选：粘贴原唱日文歌词，AI 将严格按 HACHI 实际唱出的顺序保留笑场/口播并补齐三轨..."
            className="w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-2.5 text-xs outline-none"
          />
        </div>

        {/* Advanced folding */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-semibold text-[var(--text-secondary)]"
          >
            <span>高级设置（代理与 HACHI 歌回 Skill Prompt）</span>
            {advancedOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {advancedOpen && (
            <div className="mt-2.5 space-y-2.5">
              <input
                value={config.proxyUrl}
                onChange={(e) => updateCfg({ proxyUrl: e.target.value })}
                placeholder="可选代理（留空跟随手机 VPN），如 http://127.0.0.1:7890"
                className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs outline-none"
              />
              <textarea
                rows={4}
                value={config.skillPrompt}
                onChange={(e) => updateCfg({ skillPrompt: e.target.value })}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-2.5 text-[11px] outline-none"
              />
              <button
                type="button"
                onClick={() => updateCfg({ skillPrompt: DEFAULT_HACHI_LIVE_SKILL_PROMPT })}
                className="text-[11px] font-medium text-[var(--accent-honey)]"
              >
                恢复默认歌回三轨 Prompt
              </button>
            </div>
          )}
        </div>

        {/* Live 3-stage Progress */}
        {status && (running || status.state === "done" || status.state === "error") && (
          <div className="space-y-2.5 rounded-2xl border border-[var(--accent-honey)]/30 bg-[var(--bg-elevated)]/70 p-3.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-honey)]">
                <ShieldCheck size={13} />
                {running ? "安卓前台服务保活中 · 切微信/息屏不断连" : "解析阶段明细"}
              </span>
              {running && (
                <button
                  type="button"
                  onClick={() => void byokCancel()}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--status-danger)]/15 px-2.5 py-0.5 font-medium text-[var(--status-danger)]"
                >
                  <Square size={10} /> 取消
                </button>
              )}
            </div>
            <StageBar title="1. 内置 ffmpeg 音频转码与分段" stage={status.transcode} />
            <StageBar title="2. 分段 ASR 语音听写" stage={status.asr} />
            <StageBar title="3. AI 流式整理三轨歌词" stage={status.llm} />
            {status.asr_preview && (
              <details className="pt-1 text-[11px]">
                <summary className="cursor-pointer font-medium text-[var(--text-secondary)]">
                  查看 ASR 听写草稿（{status.asr_preview.length} 字）
                </summary>
                <pre className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[var(--bg-surface-solid)] p-2 text-[10px] text-[var(--text-secondary)]">
                  {status.asr_preview}
                </pre>
              </details>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-2xl bg-[var(--status-danger)]/10 p-3 text-xs text-[var(--status-danger)]">
            {error}
          </div>
        )}

        {/* Fallback raw JSON editor */}
        {rawEditorOpen && rawText && (
          <div className="space-y-2 rounded-2xl border border-[var(--border-strong)] p-3">
            <p className="text-xs font-semibold text-[var(--text-primary)]">AI 原始输出微调（不浪费已消耗额度）</p>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] p-2 font-mono text-[10px] outline-none"
            />
            <button
              type="button"
              onClick={handleReparseRaw}
              className="min-h-[38px] w-full rounded-xl bg-[var(--accent-honey-soft)] text-xs font-semibold text-[var(--accent-honey)]"
            >
              重新容错解析
            </button>
          </div>
        )}

        {/* Preview & Import */}
        {previewLines.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-[var(--status-success)]/30 bg-[var(--bg-elevated)]/60 p-3">
            <p className="text-xs font-semibold text-[var(--status-success)]">
              已就绪：共 {previewLines.length} 行三轨歌回歌词（待敲屏打点）
            </p>
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
              {previewLines.slice(0, 12).map((l, idx) => (
                <div key={idx} className="rounded-lg bg-[var(--bg-surface-solid)] p-2">
                  <div className="font-medium text-[var(--text-primary)]">{l.text}</div>
                  {l.translation && <div className="text-[var(--accent-honey)]">{l.translation}</div>}
                  {l.romaji && <div className="text-[10px] text-[var(--text-secondary)]">{l.romaji}</div>}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onImport(previewLines, "append");
                  onClose();
                }}
                className="min-h-[42px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-xs font-semibold text-[var(--text-primary)]"
              >
                追加到现有歌词
              </button>
              <button
                type="button"
                onClick={() => {
                  onImport(previewLines, "replace");
                  onClose();
                }}
                className="min-h-[42px] rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
              >
                替换导入并去打点
              </button>
            </div>
          </div>
        )}

        {/* Primary Action */}
        <button
          type="button"
          disabled={running}
          onClick={() => void handleStart()}
          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-honey)] text-xs font-semibold text-white shadow-sm disabled:opacity-55"
        >
          <Sparkles size={15} />
          {running ? "正在后台流式生成三轨歌词..." : "开始生成三轨歌回歌词"}
        </button>
      </div>
    </BottomSheet>
  );
};
