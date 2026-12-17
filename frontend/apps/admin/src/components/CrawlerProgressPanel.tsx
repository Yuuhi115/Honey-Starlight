import React from "react";
import { CheckCircle2, Circle, Loader2, XCircle } from "lucide-react";

export type CrawlerStepKey = "download" | "transcode" | "create" | "upload";
export type StepStatus = "idle" | "running" | "done" | "skipped" | "error";

export interface CrawlerStepState {
  status: StepStatus;
  percent: number;
  detail: string;
}

export type CrawlerPipelineState = Record<CrawlerStepKey, CrawlerStepState>;

export function createIdlePipeline(): CrawlerPipelineState {
  return {
    download: { status: "idle", percent: 0, detail: "等待开始" },
    transcode: { status: "idle", percent: 0, detail: "等待开始" },
    create: { status: "idle", percent: 0, detail: "等待开始" },
    upload: { status: "idle", percent: 0, detail: "等待开始" },
  };
}

const STEP_META: { key: CrawlerStepKey; label: string }[] = [
  { key: "download", label: "1. 音轨与封面下载" },
  { key: "transcode", label: "2. ffmpeg 转码" },
  { key: "create", label: "3. 创建曲目记录" },
  { key: "upload", label: "4. 上传音频到云服务器" },
];

export const CrawlerProgressPanel: React.FC<{ pipeline: CrawlerPipelineState }> = ({ pipeline }) => {
  const activeStep = STEP_META.find((s) => pipeline[s.key].status === "running");
  const weights: Record<CrawlerStepKey, number> = {
    download: 30,
    transcode: 30,
    create: 5,
    upload: 35,
  };
  const overall = Math.round(
    STEP_META.reduce((acc, s) => {
      const st = pipeline[s.key];
      const pct = st.status === "done" || st.status === "skipped" ? 100 : st.percent;
      return acc + (weights[s.key] * pct) / 100;
    }, 0)
  );

  return (
    <div className="mb-3 space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--text-primary)]">
          {activeStep ? `当前阶段：${activeStep.label}` : overall >= 100 ? "全部步骤已完成" : "任务阶段进度"}
        </span>
        <span className="tabular-nums font-semibold text-[var(--accent-honey)]">{overall}%</span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-black/35">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[var(--accent-star)] to-[var(--accent-honey)] transition-all duration-300"
          style={{ width: `${overall}%` }}
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {STEP_META.map((step) => {
          const st = pipeline[step.key];
          const barPct = st.status === "done" || st.status === "skipped" ? 100 : st.percent;
          const borderCls =
            st.status === "running"
              ? "border-[var(--accent-honey)]/70 bg-[var(--accent-honey-soft)]/30"
              : st.status === "error"
                ? "border-[var(--status-danger)]/60 bg-[var(--status-danger)]/10"
                : st.status === "done"
                  ? "border-[var(--status-success)]/40 bg-[var(--bg-surface)]/70"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/45";
          return (
            <div key={step.key} className={`rounded-xl border p-2.5 text-[11px] transition ${borderCls}`}>
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  {st.status === "done" ? (
                    <CheckCircle2 size={13} className="shrink-0 text-[var(--status-success)]" />
                  ) : st.status === "running" ? (
                    <Loader2 size={13} className="shrink-0 animate-spin text-[var(--accent-honey)]" />
                  ) : st.status === "error" ? (
                    <XCircle size={13} className="shrink-0 text-[var(--status-danger)]" />
                  ) : (
                    <Circle size={12} className="shrink-0 text-[var(--text-secondary)]/60" />
                  )}
                  <span className="truncate">{step.label}</span>
                </span>
                <span className="tabular-nums shrink-0 text-[10px] text-[var(--text-secondary)]">
                  {st.status === "skipped" ? "跳过" : `${barPct}%`}
                </span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-black/30">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    st.status === "error"
                      ? "bg-[var(--status-danger)]"
                      : st.status === "done"
                        ? "bg-[var(--status-success)]"
                        : "bg-[var(--accent-honey)]"
                  }`}
                  style={{ width: `${barPct}%` }}
                />
              </div>
              <p className="mt-1.5 truncate text-[10px] text-[var(--text-secondary)]" title={st.detail}>
                {st.detail}
              </p>
            </div>
          );
        })}
      </div>
    </div>
  );
};
