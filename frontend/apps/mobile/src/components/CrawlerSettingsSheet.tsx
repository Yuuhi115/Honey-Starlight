import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cookie,
  FileUp,
  Globe,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wifi,
} from "lucide-react";
import {
  cookiesClear,
  cookiesGetStatus,
  cookiesOpenWebViewLogin,
  cookiesPickFile,
  cookiesSaveText,
  crawlerGetEngineInfo,
  crawlerTestProxy,
  crawlerUpdateYtDlp,
  DEFAULT_CRAWLER_SETTINGS,
  type CookiesStatus,
  type CrawlerEngineInfo,
  type CrawlerSettings,
  type SliceStrategy,
} from "../lib/crawlerBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface CrawlerSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  settings: CrawlerSettings;
  onChange: (next: CrawlerSettings) => void;
  onCookiesUpdated?: (st: CookiesStatus) => void;
}

export const CrawlerSettingsSheet: React.FC<CrawlerSettingsSheetProps> = ({
  open,
  onClose,
  settings,
  onChange,
  onCookiesUpdated,
}) => {
  const { notify } = useToast();
  const [cookies, setCookies] = useState<CookiesStatus>({
    exists: false,
    lineCount: 0,
    hasLoginSession: false,
    updatedAt: 0,
  });
  const [engine, setEngine] = useState<CrawlerEngineInfo>({
    initialized: false,
    ytDlpVersion: "bundled",
    ffmpegReady: true,
  });
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [testingProxy, setTestingProxy] = useState(false);
  const [proxyMsg, setProxyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [updatingKernel, setUpdatingKernel] = useState(false);

  const syncStatus = async () => {
    try {
      const [ck, eng] = await Promise.all([cookiesGetStatus(), crawlerGetEngineInfo()]);
      setCookies(ck);
      setEngine(eng);
      onCookiesUpdated?.(ck);
    } catch {
      // ignore preview
    }
  };

  useEffect(() => {
    if (open) {
      setProxyMsg(null);
      void syncStatus();
    }
  }, [open]);

  const handleWebViewCookies = async () => {
    if (!isTauriMobile()) {
      notify("内置 YouTube 登录仅在 Android 客户端可用", "info");
      return;
    }
    try {
      const st = await cookiesOpenWebViewLogin();
      if (st.cancelled) return;
      setCookies(st);
      onCookiesUpdated?.(st);
      notify(
        st.hasLoginSession
          ? `已提取 ${st.lineCount} 条 YouTube 登录 Cookies`
          : `已保存 ${st.lineCount} 条 Cookies（未检测到登录态）`,
        "success"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "提取 Cookies 失败", "error");
    }
  };

  const handlePickCookiesFile = async () => {
    if (!isTauriMobile()) {
      notify("文件导入仅在 Android 客户端可用", "info");
      return;
    }
    try {
      const st = await cookiesPickFile();
      if (st.cancelled) return;
      setCookies(st);
      onCookiesUpdated?.(st);
      notify(`已导入 ${st.lineCount} 条 Cookies`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "导入文件失败", "error");
    }
  };

  const handleSavePasteCookies = async () => {
    if (!pasteText.trim()) return;
    try {
      const st = await cookiesSaveText(pasteText);
      setCookies(st);
      onCookiesUpdated?.(st);
      setPasteText("");
      setPasteOpen(false);
      notify(`已保存 ${st.lineCount} 条 Cookies`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存 Cookies 失败", "error");
    }
  };

  const handleClearCookies = async () => {
    await cookiesClear();
    const empty = { exists: false, lineCount: 0, hasLoginSession: false, updatedAt: 0 };
    setCookies(empty);
    onCookiesUpdated?.(empty);
    notify("已清除本地 YouTube Cookies", "info");
  };

  const handleTestProxy = async () => {
    setTestingProxy(true);
    setProxyMsg(null);
    try {
      const res = await crawlerTestProxy(settings.proxyUrl);
      setProxyMsg({ ok: res.ok, text: res.message });
    } catch (err) {
      setProxyMsg({ ok: false, text: err instanceof Error ? err.message : "连通性测试失败" });
    } finally {
      setTestingProxy(false);
    }
  };

  const handleUpdateYtDlp = async () => {
    if (!isTauriMobile()) {
      notify("内核热更新仅在 Android 客户端可用", "info");
      return;
    }
    setUpdatingKernel(true);
    try {
      const res = await crawlerUpdateYtDlp(settings.proxyUrl, settings.mirrorPrefix);
      setEngine((prev) => ({ ...prev, initialized: true, ytDlpVersion: res.version }));
      notify(`yt-dlp 内核已更新至 ${res.version}`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "热更新失败", "error");
    } finally {
      setUpdatingKernel(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="采集网络、Cookies 与内核"
      subtitle="以下配置仅存于手机本机，绝不上传至阿里云服务器"
    >
      <div className="space-y-4 pb-4">
        {/* Cookies Card */}
        <section className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Cookie size={16} className="text-[var(--accent-honey)]" />
              <span>YouTube Cookies（风控 / 会员歌回）</span>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={settings.useCookies}
                onChange={(e) => onChange({ ...settings, useCookies: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-honey)]"
              />
              启用
            </label>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {cookies.exists
              ? `已保存 ${cookies.lineCount} 条记录${cookies.hasLoginSession ? "（含登录态）" : "（未检测到登录态）"}`
              : "未导入 Cookies（公开视频在干净节点下通常可直接下载）"}
          </p>
          <button
            type="button"
            onClick={() => void handleWebViewCookies()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white active:opacity-90"
          >
            <ShieldCheck size={15} /> 内置登录 YouTube 一键提取 Cookies
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => void handlePickCookiesFile()}
              className="flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)]"
            >
              <FileUp size={13} /> 导入文件
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen((v) => !v)}
              className="flex min-h-[38px] items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)]"
            >
              粘贴文本
            </button>
            <button
              type="button"
              disabled={!cookies.exists}
              onClick={() => void handleClearCookies()}
              className="flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--status-danger)] disabled:opacity-40"
            >
              <Trash2 size={13} /> 清空
            </button>
          </div>
          {pasteOpen && (
            <div className="space-y-2 pt-1">
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder="粘贴 Netscape 格式 cookies.txt 内容..."
                className="w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] p-2.5 text-xs text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSavePasteCookies()}
                className="min-h-[38px] w-full rounded-xl bg-[var(--accent-honey-soft)] text-xs font-semibold text-[var(--accent-honey)]"
              >
                保存粘贴的 Cookies
              </button>
            </div>
          )}
        </section>

        {/* Proxy Card */}
        <section className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Globe size={16} className="text-[var(--accent-honey)]" />
            <span>采集代理（默认留空跟随手机 VPN）</span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            仅作用于海外采集与内核更新，不影响阿里云曲库直连；识别 B 站（bilibili.com / b23.tv）等国内站点时将自动直连并绕过此处代理与 YouTube Cookies。
          </p>
          <input
            value={settings.proxyUrl}
            onChange={(e) => onChange({ ...settings, proxyUrl: e.target.value })}
            placeholder="留空跟随 VPN，或填 http://127.0.0.1:7890"
            className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {[
              ["跟随 VPN", ""],
              ["Clash 7890", "http://127.0.0.1:7890"],
              ["FlClash 7897", "http://127.0.0.1:7897"],
              ["v2rayNG 10809", "http://127.0.0.1:10809"],
            ].map(([label, val]) => (
              <button
                key={label}
                type="button"
                onClick={() => onChange({ ...settings, proxyUrl: val })}
                className="rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-secondary)]"
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={testingProxy}
            onClick={() => void handleTestProxy()}
            className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-primary)]"
          >
            <Wifi size={14} /> {testingProxy ? "正在测试连通 YouTube..." : "测试连接 YouTube"}
          </button>
          {proxyMsg && (
            <p className={`text-[11px] ${proxyMsg.ok ? "text-[var(--status-success)]" : "text-[var(--status-danger)]"}`}>
              {proxyMsg.text}
            </p>
          )}
        </section>

        {/* Built-in Kernel & Update Card */}
        <section className="space-y-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <CheckCircle2 size={16} className="text-[var(--status-success)]" />
              <span>内置 yt-dlp & ffmpeg 内核</span>
            </div>
            <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
              {engine.ytDlpVersion}
            </span>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--text-secondary)]">
              GitHub 加速镜像前缀（热更新用）
            </label>
            <div className="flex gap-1.5">
              <input
                value={settings.mirrorPrefix}
                onChange={(e) => onChange({ ...settings, mirrorPrefix: e.target.value })}
                placeholder="留空直连 GitHub"
                className="h-10 flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={() =>
                  onChange({ ...settings, mirrorPrefix: DEFAULT_CRAWLER_SETTINGS.mirrorPrefix })
                }
                className="rounded-xl bg-[var(--bg-surface)] px-2.5 text-[11px] text-[var(--text-secondary)]"
              >
                默认
              </button>
              <button
                type="button"
                onClick={() => onChange({ ...settings, mirrorPrefix: "" })}
                className="rounded-xl bg-[var(--bg-surface)] px-2.5 text-[11px] text-[var(--text-secondary)]"
              >
                直连
              </button>
            </div>
          </div>
          <button
            type="button"
            disabled={updatingKernel}
            onClick={() => void handleUpdateYtDlp()}
            className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--accent-honey-soft)] text-xs font-semibold text-[var(--accent-honey)] disabled:opacity-60"
          >
            <RefreshCw size={14} className={updatingKernel ? "animate-spin" : ""} />
            {updatingKernel ? "正在拉取最新 yt-dlp..." : "一键热更新 yt-dlp 内核"}
          </button>
        </section>

        {/* Advanced Folding */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3">
          <button
            type="button"
            onClick={() => setAdvancedOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-semibold text-[var(--text-secondary)]"
          >
            <span>高级参数（切片策略 / extractor-args）</span>
            {advancedOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {advancedOpen && (
            <div className="mt-3 space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-secondary)]">歌回切片下载策略</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ["auto", "智能自动"],
                      ["full_audio", "整段切片"],
                      ["sections", "区间直下"],
                    ] as Array<[SliceStrategy, string]>
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => onChange({ ...settings, defaultStrategy: val })}
                      className={`min-h-[36px] rounded-xl text-[11px] font-medium ${
                        settings.defaultStrategy === val
                          ? "bg-[var(--accent-honey)] text-white"
                          : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-[var(--text-secondary)]">
                  自定义 --extractor-args（可选，留空自动使用内置 QuickJS）
                </label>
                <input
                  value={settings.extractorArgs}
                  onChange={(e) => onChange({ ...settings, extractorArgs: e.target.value })}
                  placeholder="例如 youtube:player_client=android_vr,web"
                  className="h-10 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
                />
              </div>
            </div>
          )}
        </section>
      </div>
    </BottomSheet>
  );
};
