import React, { useCallback, useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type PaginatedResponse,
  type TrackSummary,
  type UserTierBoard,
} from "@honey-starlight/shared";
import { Award, Layers } from "lucide-react";
import { CommunityRankingsTab } from "../components/CommunityRankingsTab";
import { MyTierBoardTab } from "../components/MyTierBoardTab";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

export const TierRankingsPage: React.FC = () => {
  const { api } = useAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<"mine" | "community">("mine");
  const [board, setBoard] = useState<UserTierBoard | null>(null);
  const [allTracks, setAllTracks] = useState<TrackSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [jumpFilter, setJumpFilter] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [boardRes, firstPage] = await Promise.all([
        api.get<UserTierBoard>("/api/v1/tier-list/me"),
        api.get<PaginatedResponse<TrackSummary>>("/api/v1/tracks?page=1&page_size=100"),
      ]);
      const tracks = [...firstPage.items];
      const totalPages = Math.ceil(firstPage.total / 100);
      for (let p = 2; p <= Math.min(totalPages, 10); p++) {
        const next = await api.get<PaginatedResponse<TrackSummary>>(
          `/api/v1/tracks?page=${p}&page_size=100`
        );
        tracks.push(...next.items);
      }
      setBoard(boardRes);
      setAllTracks(tracks);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载梯度表失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, notify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="hs-fade-in space-y-5 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">梯度排行</h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            自定义 3~10 层个人主观梯度表，并与全站听众一起汇聚 10 分制归一化均分榜
          </p>
        </div>

        <div className="flex gap-1.5 rounded-2xl bg-[var(--bg-elevated)] p-1 text-xs">
          <button
            type="button"
            onClick={() => setTab("mine")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 transition ${
              tab === "mine"
                ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Layers size={14} /> 我的梯度表
          </button>
          <button
            type="button"
            onClick={() => setTab("community")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 transition ${
              tab === "community"
                ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Award size={14} /> 全站均分榜
          </button>
        </div>
      </div>

      {tab === "mine" ? (
        loading || !board ? (
          <div className="py-16">
            <HoneyStarLoader label="正在加载你的个人梯度表..." />
          </div>
        ) : (
          <MyTierBoardTab
            key={`${board.updated_at ?? "init"}-${jumpFilter}`}
            board={board}
            allTracks={allTracks}
            initialFilterQuery={jumpFilter}
            onBoardSaved={(saved) => {
              setBoard(saved);
              setRefreshVersion((v) => v + 1);
            }}
          />
        )
      ) : (
        <CommunityRankingsTab
          refreshVersion={refreshVersion}
          onJumpToRank={(title) => {
            setJumpFilter(title);
            setTab("mine");
          }}
        />
      )}
    </div>
  );
};
