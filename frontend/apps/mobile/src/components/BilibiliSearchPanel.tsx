import React, { useState } from "react";
import { formatDuration } from "@honey-starlight/shared";
import {
  CheckCircle2,
  Compass,
  Loader2,
  LogIn,
  LogOut,
  Music,
  Scissors,
  Search,
  User,
} from "lucide-react";
import {
  biliOpenWebBrowse,
  biliSearch,
  type BiliAccountStatus,
  type BiliVideoItem,
} from "../lib/bilibiliBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "../state/ToastContext";

interface BilibiliSearchPanelProps {
  account: BiliAccountStatus;
  collectedBvids: Set<string>;
  onLogin: () => Promise<void>;
  onLogout: () => Promise<void>;
  onPickSingle: (url: string, title: string, uploader: string) => void;
  onPickSlice: (url: string, title: string) => void;
  onOpenMultiP: (video: BiliVideoItem) => void;
}

const SORT_OPTIONS: [string, string][] = [
  ["totalrank", "综合"],
  ["click", "最多播放"],
  ["pubdate", "最新发布"],
];

export const BilibiliSearchPanel: React.FC<BilibiliSearchPanelProps> = ({
  account,
  collectedBvids,
  onLogin,
  onLogout,
  onPickSingle,
  onPickSlice,
  onOpenMultiP,
}) => {
  const { notify } = useToast();
  const [keyword, setKeyword] = useState("");
  const [order, setOrder] = useState("totalrank");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [items, setItems] = useState<BiliVideoItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const runSearch = async (targetPage: number, nextOrder = order, kw = keyword) => {
    const clean = kw.trim();
    if (!clean) {
      notify("请输入歌曲名、歌手或歌回关键词", "info");
      return;
    }
    if (!isTauriMobile()) {
      notify("B 站站内搜索仅在 Android 客户端中可用", "info");
      return;
    }
    setLoading(true);
    setError(null);
    setSearchedOnce(true);
    try {
      const res = await biliSearch(clean, targetPage, nextOrder);
      setPage(res.page);
      setHasMore(res.hasMore);
      setItems((prev) => (targetPage === 1 ? res.items : [...prev, ...res.items]));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "B 站搜索失败";
      setError(msg);
      if (targetPage === 1) setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenWebBrowse = async () => {
    if (!isTauriMobile()) {
      notify("网页版直搜仅在 Android 客户端中可用", "info");
      return;
    }
    try {
      const res = await biliOpenWebBrowse(keyword);
      if (res.cancelled || !res.url) return;
      if (res.action === "slice") {
        onPickSlice(res.url, res.title || "");
      } else {
        onPickSingle(res.url, res.title || "", "");
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "打开网页版直搜失败", "error");
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Bilibili Login Strip + Web Fallback */}
      <div className="hs-glass flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-xs">
        {account.loggedIn ? (
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
              {account.face ? (
                <img src={account.face} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              ) : (
                <User size={14} />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate font-semibold text-[var(--text-primary)]">{account.uname}</p>
              <p className="text-[10px] text-[var(--text-secondary)]">已登录 B 站 · 更高音质 & 低风控</p>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void onLogin()}
            className="inline-flex min-h-[34px] items-center gap-1.5 font-semibold text-[var(--accent-honey)]"
          >
            <LogIn size={14} /> 登录 B 站（防风控 / 更高音质）
          </button>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          {account.loggedIn && (
            <button
              type="button"
              onClick={() => void onLogout()}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-secondary)]"
            >
              <LogOut size={11} /> 退出
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleOpenWebBrowse()}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--accent-honey-soft)] px-2.5 text-[11px] font-semibold text-[var(--accent-honey)]"
          >
            <Compass size={12} /> 网页版直搜
          </button>
        </div>
      </div>

      {/* Search Bar + Sort */}
      <div className="hs-glass space-y-2.5 rounded-[22px] p-3.5">
        <div className="flex gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3">
            <Search size={15} className="shrink-0 text-[var(--text-secondary)]" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void runSearch(1);
              }}
              placeholder="搜 B 站歌曲、翻唱、HACHI 歌回..."
              className="h-11 w-full bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] outline-none"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void runSearch(1)}
            className="min-h-[44px] shrink-0 rounded-2xl bg-[var(--accent-honey)] px-4 text-xs font-semibold text-white disabled:opacity-50"
          >
            {loading && page === 1 ? "搜索中" : "搜索"}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {SORT_OPTIONS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setOrder(key);
                if (keyword.trim()) void runSearch(1, key);
              }}
              className={`min-h-[30px] rounded-full px-3 text-[11px] font-semibold transition ${
                order === key
                  ? "bg-[var(--accent-honey)] text-white"
                  : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Error with Web Fallback CTA */}
      {error && (
        <div className="space-y-2.5 rounded-2xl border border-[#d64545]/30 bg-[#d64545]/10 p-3.5 text-xs text-[#b53232]">
          <p className="leading-relaxed">{error}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleOpenWebBrowse()}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-3 text-xs font-semibold text-white"
            >
              <Compass size={13} /> 切换网页版直搜
            </button>
            {!account.loggedIn && (
              <button
                type="button"
                onClick={() => void onLogin()}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[var(--bg-surface-solid)] px-3 text-xs font-semibold text-[var(--text-primary)]"
              >
                <LogIn size={13} /> 登录 B 站
              </button>
            )}
          </div>
        </div>
      )}

      {/* Results List */}
      {!searchedOnce ? (
        <div className="hs-glass space-y-2 rounded-[22px] p-5 text-center text-xs text-[var(--text-secondary)]">
          <p className="font-semibold text-[var(--text-primary)]">在 App 内直接搜索 B 站视频</p>
          <p className="leading-relaxed">
            所有 B 站请求严格国内直连；找到喜欢的翻唱或歌回可直接一键采集或送入歌回切片。
          </p>
        </div>
      ) : items.length === 0 && !loading && !error ? (
        <div className="hs-glass rounded-[22px] p-6 text-center text-xs text-[var(--text-secondary)]">
          没有找到相关 B 站视频，换个关键词或点右上角「网页版直搜」试试
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((v) => {
            const isLong = v.durationSec >= 1200;
            const collected = collectedBvids.has(v.bvid);
            return (
              <div
                key={v.bvid}
                className="hs-glass space-y-2.5 rounded-2xl p-3"
              >
                <div className="flex gap-3">
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                    {v.cover ? (
                      <img
                        src={v.cover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : null}
                    <span className="tabular-nums absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {formatDuration(v.durationSec)}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--text-primary)]">
                      {v.title}
                    </p>
                    <p className="mt-1 truncate text-[11px] text-[var(--text-secondary)]">
                      UP：{v.uploader || "未知"} · {v.bvid}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {collected && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 size={10} /> 已采集
                        </span>
                      )}
                      {isLong && (
                        <span className="rounded-full bg-[var(--accent-honey-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                          歌回 / 长视频
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {isLong ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onPickSlice(v.url, v.title)}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
                      >
                        <Scissors size={13} /> 送去歌回切片
                      </button>
                      <button
                        type="button"
                        onClick={() => onPickSingle(v.url, v.title, v.uploader)}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)]"
                      >
                        <Music size={13} /> 整首采集
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onPickSingle(v.url, v.title, v.uploader)}
                        className="inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-xl bg-[var(--accent-honey)] text-xs font-semibold text-white"
                      >
                        <Music size={13} /> 采集单曲
                      </button>
                      <button
                        type="button"
                        onClick={() => onPickSlice(v.url, v.title)}
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)]"
                      >
                        <Scissors size={13} /> 切片
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenMultiP(v)}
                    className="min-h-[36px] rounded-xl bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)]"
                  >
                    分 P
                  </button>
                </div>
              </div>
            );
          })}

          {hasMore && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void runSearch(page + 1)}
              className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] disabled:opacity-50"
            >
              {loading ? <Loader2 size={14} className="animate-spin" /> : null}
              {loading ? "加载中..." : "加载更多结果"}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
