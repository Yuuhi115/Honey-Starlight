import React, { useCallback, useEffect, useMemo, useState } from "react";
import { formatDuration, type SliceQualityMode } from "@honey-starlight/shared";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FolderHeart,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Scissors,
  Search,
  User,
} from "lucide-react";
import {
  biliGetFavFolders,
  biliGetFavItems,
  type BatchCrawlItemInput,
  type BiliAccountStatus,
  type BiliFavFolder,
  type BiliVideoItem,
} from "../lib/bilibiliBridge";
import { isTauriMobile } from "../lib/mobileBridge";
import { useToast } from "../state/ToastContext";

interface BilibiliFavoritesPanelProps {
  account: BiliAccountStatus;
  collectedBvids: Set<string>;
  defaultQuality: SliceQualityMode;
  onLogin: () => Promise<void>;
  onLogout: () => Promise<void>;
  onPickSlice: (url: string, title: string) => void;
  onOpenMultiP: (video: BiliVideoItem) => void;
  onStartBatch: (payload: {
    items: BatchCrawlItemInput[];
    qualityMode: SliceQualityMode;
    playlistName: string | null;
  }) => Promise<void>;
}

export const BilibiliFavoritesPanel: React.FC<BilibiliFavoritesPanelProps> = ({
  account,
  collectedBvids,
  defaultQuality,
  onLogin,
  onLogout,
  onPickSlice,
  onOpenMultiP,
  onStartBatch,
}) => {
  const { notify } = useToast();

  const [loadingFolders, setLoadingFolders] = useState(false);
  const [createdFolders, setCreatedFolders] = useState<BiliFavFolder[]>([]);
  const [collectedFolders, setCollectedFolders] = useState<BiliFavFolder[]>([]);
  const [folderTab, setFolderTab] = useState<"created" | "collected">("created");
  const [activeFolder, setActiveFolder] = useState<BiliFavFolder | null>(null);

  const [items, setItems] = useState<BiliVideoItem[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [folderKeyword, setFolderKeyword] = useState("");

  const [selectedMap, setSelectedMap] = useState<Record<string, BiliVideoItem>>({});
  const [artistMode, setArtistMode] = useState<"uploader" | "hachi">("uploader");
  const [qualityMode, setQualityMode] = useState<SliceQualityMode>(defaultQuality);
  const [autoPlaylist, setAutoPlaylist] = useState(true);
  const [playlistName, setPlaylistName] = useState("");
  const [starting, setStarting] = useState(false);

  const loadFolders = useCallback(async () => {
    if (!account.loggedIn || !isTauriMobile()) return;
    setLoadingFolders(true);
    try {
      const res = await biliGetFavFolders();
      setCreatedFolders(res.created);
      setCollectedFolders(res.collected);
      const first = res.created[0] ?? res.collected[0] ?? null;
      setActiveFolder((prev) => prev ?? first);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载 B 站收藏夹失败", "error");
    } finally {
      setLoadingFolders(false);
    }
  }, [account.loggedIn, notify]);

  useEffect(() => {
    if (account.loggedIn) {
      void loadFolders();
    } else {
      setCreatedFolders([]);
      setCollectedFolders([]);
      setActiveFolder(null);
      setItems([]);
      setSelectedMap({});
    }
  }, [account.loggedIn, loadFolders]);

  const loadFolderItems = useCallback(
    async (folder: BiliFavFolder, targetPage: number, kw: string) => {
      setLoadingItems(true);
      try {
        const res = await biliGetFavItems({
          mediaId: folder.id,
          page: targetPage,
          keyword: kw,
          isSeason: folder.isSeason,
        });
        setPage(res.page);
        setHasMore(res.hasMore);
        setItems((prev) => (targetPage === 1 ? res.items : [...prev, ...res.items]));
      } catch (err) {
        notify(err instanceof Error ? err.message : "读取收藏夹视频失败", "error");
      } finally {
        setLoadingItems(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    if (!activeFolder) return;
    setSelectedMap({});
    setFolderKeyword("");
    setPlaylistName(activeFolder.title);
    void loadFolderItems(activeFolder, 1, "");
  }, [activeFolder, loadFolderItems]);

  const visibleFolders = folderTab === "created" ? createdFolders : collectedFolders;
  const selectedList = useMemo(() => Object.values(selectedMap), [selectedMap]);

  const toggleSelect = (v: BiliVideoItem) => {
    if (v.invalid || !v.bvid) return;
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[v.bvid]) delete next[v.bvid];
      else next[v.bvid] = v;
      return next;
    });
  };

  const selectAllUncollected = () => {
    const next: Record<string, BiliVideoItem> = { ...selectedMap };
    items.forEach((v) => {
      if (!v.invalid && v.bvid && !collectedBvids.has(v.bvid) && v.durationSec < 1200) {
        next[v.bvid] = v;
      }
    });
    setSelectedMap(next);
  };

  const handleConfirmBatch = async () => {
    if (selectedList.length === 0 || starting) return;
    setStarting(true);
    try {
      const batchItems: BatchCrawlItemInput[] = selectedList.map((v) => ({
        url: v.url,
        title: v.title,
        artist: artistMode === "hachi" ? "HACHI" : v.uploader || "HACHI",
        originalArtist: null,
        albumTitle: activeFolder?.title || null,
      }));
      await onStartBatch({
        items: batchItems,
        qualityMode,
        playlistName: autoPlaylist && playlistName.trim() ? playlistName.trim() : null,
      });
    } finally {
      setStarting(false);
    }
  };

  if (!account.loggedIn) {
    return (
      <div className="hs-glass space-y-4 rounded-[24px] p-5 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
          <FolderHeart size={28} />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--text-primary)]">登录 B 站导入个人收藏夹</h2>
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            支持浏览你创建的全部公开/私密收藏夹与订阅合集，多选歌曲串行批量采集入库，并自动归入同名本地歌单。
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            B 站登录凭证仅保存在手机本机私有目录，绝不上传服务器，也不与 YouTube 混用。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onLogin()}
          className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white shadow-sm"
        >
          <LogIn size={16} /> 登录 B 站账号
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Account Header */}
      <div className="hs-glass flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            {account.face ? (
              <img src={account.face} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
            ) : (
              <User size={16} />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="truncate text-xs font-bold text-[var(--text-primary)]">{account.uname}</p>
              {account.vipStatus === 1 && (
                <span className="rounded-full bg-pink-500/15 px-1.5 py-0.5 text-[9px] font-bold text-pink-600">
                  大会员
                </span>
              )}
            </div>
            <p className="text-[10px] text-[var(--text-secondary)]">UID {account.mid}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={loadingFolders}
            onClick={() => void loadFolders()}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            aria-label="刷新收藏夹"
          >
            <RefreshCw size={13} className={loadingFolders ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={() => void onLogout()}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--bg-elevated)] px-2.5 text-[11px] text-[var(--text-secondary)]"
          >
            <LogOut size={11} /> 退出
          </button>
        </div>
      </div>

      {/* Created vs Collected Folder Tabs */}
      <div className="hs-glass space-y-2.5 rounded-[22px] p-3.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFolderTab("created")}
            className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold ${
              folderTab === "created"
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            我创建的 ({createdFolders.length})
          </button>
          <button
            type="button"
            onClick={() => setFolderTab("collected")}
            className={`min-h-[32px] rounded-full px-3 text-[11px] font-semibold ${
              folderTab === "collected"
                ? "bg-[var(--accent-honey)] text-white"
                : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
            }`}
          >
            收藏与合集 ({collectedFolders.length})
          </button>
        </div>

        {loadingFolders ? (
          <div className="flex items-center gap-2 py-3 text-xs text-[var(--text-secondary)]">
            <Loader2 size={14} className="animate-spin text-[var(--accent-honey)]" /> 加载收藏夹列表...
          </div>
        ) : visibleFolders.length === 0 ? (
          <p className="py-2 text-xs text-[var(--text-secondary)]">该分类下暂无收藏夹</p>
        ) : (
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {visibleFolders.map((f) => {
              const active = activeFolder?.id === f.id && activeFolder?.isSeason === f.isSeason;
              return (
                <button
                  key={`${f.group}-${f.id}`}
                  type="button"
                  onClick={() => setActiveFolder(f)}
                  className={`shrink-0 rounded-2xl border px-3 py-2 text-left transition ${
                    active
                      ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 text-[var(--text-secondary)]"
                  }`}
                >
                  <p className="max-w-[150px] truncate text-xs font-semibold">{f.title}</p>
                  <p className="mt-0.5 text-[10px] opacity-80">
                    {f.mediaCount} 个视频{f.isSeason ? " · 合集" : ""}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Folder Content + Multi-Select */}
      {activeFolder && (
        <div className="space-y-2.5">
          {/* In-folder Search + Quick Select */}
          <div className="hs-glass space-y-2 rounded-2xl p-3">
            <div className="flex gap-2">
              <div className="flex flex-1 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-2.5">
                <Search size={13} className="text-[var(--text-secondary)]" />
                <input
                  type="text"
                  value={folderKeyword}
                  onChange={(e) => setFolderKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void loadFolderItems(activeFolder, 1, folderKeyword);
                  }}
                  placeholder={`在「${activeFolder.title}」内筛选...`}
                  className="h-9 w-full bg-transparent text-xs text-[var(--text-primary)] outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadFolderItems(activeFolder, 1, folderKeyword)}
                className="min-h-[36px] rounded-xl bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)]"
              >
                筛选
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[var(--text-secondary)]">
                已勾选 <strong className="text-[var(--accent-honey)]">{selectedList.length}</strong> 首
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={selectAllUncollected}
                  className="font-semibold text-[var(--accent-honey)]"
                >
                  全选未采集单曲
                </button>
                {selectedList.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedMap({})}
                    className="text-[var(--text-secondary)]"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Items List */}
          {loadingItems && page === 1 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-secondary)]">
              <Loader2 size={16} className="animate-spin text-[var(--accent-honey)]" /> 加载收藏夹视频...
            </div>
          ) : items.length === 0 ? (
            <div className="hs-glass rounded-2xl p-6 text-center text-xs text-[var(--text-secondary)]">
              当前收藏夹下没有匹配视频
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((v, idx) => {
                const checked = Boolean(v.bvid && selectedMap[v.bvid]);
                const collected = Boolean(v.bvid && collectedBvids.has(v.bvid));
                const isLong = v.durationSec >= 1200;
                return (
                  <div
                    key={`${v.bvid || "inv"}-${idx}`}
                    className={`hs-glass flex items-center gap-2.5 rounded-2xl p-2.5 transition ${
                      v.invalid ? "opacity-45" : checked ? "ring-1 ring-[var(--accent-honey)]" : ""
                    }`}
                  >
                    <button
                      type="button"
                      disabled={v.invalid}
                      onClick={() => toggleSelect(v)}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border transition ${
                        checked
                          ? "border-[var(--accent-honey)] bg-[var(--accent-honey)] text-white"
                          : "border-[var(--border-strong)] bg-[var(--bg-surface-solid)]"
                      }`}
                      aria-label="选择视频"
                    >
                      {checked && <Check size={14} strokeWidth={3} />}
                    </button>

                    <button
                      type="button"
                      disabled={v.invalid}
                      onClick={() => toggleSelect(v)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-[var(--bg-elevated)]">
                        {v.cover ? (
                          <img
                            src={v.cover}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : null}
                        {!v.invalid && (
                          <span className="tabular-nums absolute bottom-0.5 right-0.5 rounded bg-black/70 px-1 text-[9px] text-white">
                            {formatDuration(v.durationSec)}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-semibold leading-snug text-[var(--text-primary)]">
                          {v.invalid ? "已失效视频" : v.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-secondary)]">
                          <span className="truncate max-w-[96px]">{v.uploader}</span>
                          {collected && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 size={9} /> 已采集
                            </span>
                          )}
                          {v.pageCount > 1 && (
                            <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.5 font-semibold">
                              共 {v.pageCount} P
                            </span>
                          )}
                          {isLong && !v.invalid && (
                            <span className="rounded-full bg-[var(--accent-honey-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent-honey)]">
                              歌回/长视频
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    {!v.invalid && (isLong || v.pageCount > 1) && (
                      <div className="flex shrink-0 flex-col gap-1">
                        {isLong && (
                          <button
                            type="button"
                            onClick={() => onPickSlice(v.url, v.title)}
                            className="inline-flex min-h-[28px] items-center gap-0.5 rounded-lg bg-[var(--accent-honey-soft)] px-2 text-[10px] font-semibold text-[var(--accent-honey)]"
                          >
                            <Scissors size={10} /> 切片
                          </button>
                        )}
                        {v.pageCount > 1 && (
                          <button
                            type="button"
                            onClick={() => onOpenMultiP(v)}
                            className="inline-flex min-h-[28px] items-center gap-0.5 rounded-lg bg-[var(--bg-elevated)] px-2 text-[10px] font-medium text-[var(--text-secondary)]"
                          >
                            <Layers size={10} /> 选 P
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {hasMore && (
                <button
                  type="button"
                  disabled={loadingItems}
                  onClick={() => void loadFolderItems(activeFolder, page + 1, folderKeyword)}
                  className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)] disabled:opacity-50"
                >
                  {loadingItems ? <Loader2 size={14} className="animate-spin" /> : null}
                  {loadingItems ? "加载中..." : "加载下一页视频"}
                </button>
              )}
            </div>
          )}

          {/* Batch Import Confirmation Card */}
          {selectedList.length > 0 && (
            <div className="hs-glass space-y-3 rounded-[24px] border border-[var(--accent-honey)]/40 p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  批量采集确认（已选 {selectedList.length} 首）
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">串行 2~4s 间隔防风控</span>
              </div>

              {selectedList.length > 20 && (
                <div className="flex items-start gap-1.5 rounded-xl bg-amber-500/15 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>单次勾选超过 20 首，建议分批采集以降低 B 站临时限流风险（可继续执行）。</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <p className="mb-1 text-[10px] font-medium text-[var(--text-secondary)]">歌手名填充</p>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ["uploader", "UP 主名"],
                        ["hachi", "统一 HACHI"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setArtistMode(k)}
                        className={`min-h-[32px] rounded-lg text-[11px] font-semibold ${
                          artistMode === k
                            ? "bg-[var(--accent-honey)] text-white"
                            : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-[10px] font-medium text-[var(--text-secondary)]">导出音质</p>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        ["m4a_192k", "192k M4A"],
                        ["original", "原音质"],
                      ] as [SliceQualityMode, string][]
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setQualityMode(k)}
                        className={`min-h-[32px] rounded-lg text-[11px] font-semibold ${
                          qualityMode === k
                            ? "bg-[var(--accent-honey)] text-white"
                            : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={autoPlaylist}
                    onChange={(e) => setAutoPlaylist(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent-honey)]"
                  />
                  自动创建/追加到本地歌单
                </label>
                {autoPlaylist && (
                  <input
                    type="text"
                    value={playlistName}
                    onChange={(e) => setPlaylistName(e.target.value)}
                    placeholder="本地歌单名称"
                    className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
                  />
                )}
              </div>

              <button
                type="button"
                disabled={starting}
                onClick={() => void handleConfirmBatch()}
                className="min-h-[46px] w-full rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white shadow-sm disabled:opacity-50"
              >
                {starting ? "正在启动队列..." : `开始批量采集（${selectedList.length} 首）`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
