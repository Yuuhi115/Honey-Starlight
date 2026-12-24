import React, { useCallback, useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type CommentItem,
  type CommentLikeResponse,
  type CommentSort,
  type CommentTargetType,
  type PaginatedResponse,
} from "@honey-starlight/shared";
import { Flag, Heart, Reply, Send, ShieldCheck, Trash2, X } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";
import { BottomSheet } from "./BottomSheet";

interface MobileCommentsSheetProps {
  open: boolean;
  onClose: () => void;
  targetType: CommentTargetType;
  targetId: string;
  title: string;
}

function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export const MobileCommentsSheet: React.FC<MobileCommentsSheetProps> = ({
  open,
  onClose,
  targetType,
  targetId,
  title,
}) => {
  const { api, user } = useAuth();
  const { notify } = useToast();

  const [sort, setSort] = useState<CommentSort>("latest");
  const [items, setItems] = useState<CommentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [content, setContent] = useState("");
  const [replyTarget, setReplyTarget] = useState<CommentItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const endpoint =
    targetType === "track"
      ? `/api/v1/tracks/${targetId}/comments`
      : `/api/v1/albums/${targetId}/comments`;

  const load = useCallback(async () => {
    if (!open || !targetId) return;
    setLoading(true);
    try {
      const res = await api.get<PaginatedResponse<CommentItem>>(
        `${endpoint}?page=1&page_size=40&sort=${sort}`
      );
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载评论失败", "error");
    } finally {
      setLoading(false);
    }
  }, [api, endpoint, notify, open, sort, targetId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await api.post<CommentItem>(endpoint, {
        content: trimmed,
        parent_id: replyTarget ? replyTarget.id : null,
      });
      setContent("");
      setReplyTarget(null);
      notify(replyTarget ? "回复已发送" : "评论已发布", "success");
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "发送评论失败", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const toggleLike = async (c: CommentItem) => {
    try {
      const res = c.liked_by_me
        ? await api.delete<CommentLikeResponse>(`/api/v1/comments/${c.id}/like`)
        : await api.post<CommentLikeResponse>(`/api/v1/comments/${c.id}/like`);
      const patch = (item: CommentItem): CommentItem =>
        item.id === c.id
          ? { ...item, like_count: res.like_count, liked_by_me: res.liked_by_me }
          : { ...item, replies: item.replies.map(patch) };
      setItems((prev) => prev.map(patch));
    } catch (err) {
      notify(err instanceof Error ? err.message : "操作失败", "error");
    }
  };

  const deleteComment = async (id: string) => {
    try {
      await api.delete(`/api/v1/comments/${id}`);
      notify("评论已删除", "info");
      await load();
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const reportComment = async (id: string) => {
    try {
      await api.post(`/api/v1/comments/${id}/report`, { reason: "用户移动端举报不当内容" });
      notify("已提交举报给管理员处理", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "举报失败", "error");
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`评论区 (${total})`}
      subtitle={title}
      maxHeightClass="max-h-[86vh]"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--text-secondary)]">仅支持纯文字评论（1~500 字）</span>
          <div className="flex gap-1 rounded-xl bg-[var(--bg-elevated)] p-1 text-xs">
            {(["latest", "hot"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSort(s)}
                className={`rounded-lg px-2.5 py-1 font-medium ${
                  sort === s
                    ? "bg-[var(--accent-honey)] text-white"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {s === "latest" ? "最新" : "最热"}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2 rounded-2xl bg-[var(--bg-elevated)] p-3">
          {replyTarget && (
            <div className="flex items-center justify-between rounded-xl bg-[var(--accent-honey-soft)] px-2.5 py-1 text-xs text-[var(--accent-honey)]">
              <span>回复 @{replyTarget.user.nickname}</span>
              <button type="button" onClick={() => setReplyTarget(null)}>
                <X size={14} />
              </button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={500}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="写下你的听歌感受..."
              className="flex-1 resize-none rounded-xl bg-[var(--bg-surface-solid)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none"
            />
            <button
              type="submit"
              disabled={submitting || !content.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-honey)] text-white disabled:opacity-40"
              aria-label="发送评论"
            >
              <Send size={17} />
            </button>
          </div>
        </form>

        {loading ? (
          <div className="py-8">
            <HoneyStarLoader label="正在加载评论..." />
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
            还没有评论，来写下第一句感受吧 ♪
          </p>
        ) : (
          <div className="space-y-3 pb-4">
            {items.map((c) => (
              <div key={c.id} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {c.user.nickname}
                    </span>
                    {c.user.role === "admin" && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                        <ShieldCheck size={10} /> Admin
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-[var(--text-secondary)]">{fmtTime(c.created_at)}</span>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-[var(--text-primary)]">
                  {c.content}
                </p>
                <div className="mt-2.5 flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                  <button
                    type="button"
                    onClick={() => void toggleLike(c)}
                    className={`flex items-center gap-1 ${c.liked_by_me ? "text-[var(--accent-honey)]" : ""}`}
                  >
                    <Heart size={14} className={c.liked_by_me ? "fill-current" : ""} />
                    <span className="tabular-nums">{c.like_count}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(c)}
                    className="flex items-center gap-1"
                  >
                    <Reply size={14} /> 回复
                  </button>
                  {(user?.id === c.user.id || user?.role === "admin") && (
                    <button
                      type="button"
                      onClick={() => void deleteComment(c.id)}
                      className="flex items-center gap-1 text-[var(--status-danger)]"
                    >
                      <Trash2 size={13} /> 删除
                    </button>
                  )}
                  {user?.id !== c.user.id && (
                    <button
                      type="button"
                      onClick={() => void reportComment(c.id)}
                      className="ml-auto flex items-center gap-1 opacity-70"
                    >
                      <Flag size={13} /> 举报
                    </button>
                  )}
                </div>

                {c.replies.length > 0 && (
                  <div className="mt-2.5 space-y-2 border-l-2 border-[var(--border-strong)] pl-3">
                    {c.replies.map((r) => (
                      <div key={r.id} className="text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-[var(--text-primary)]">{r.user.nickname}</span>
                          {r.user.role === "admin" && (
                            <span className="rounded bg-[var(--accent-honey-soft)] px-1 text-[10px] text-[var(--accent-honey)]">
                              Admin
                            </span>
                          )}
                          <span className="ml-auto text-[10px] text-[var(--text-secondary)]">
                            {fmtTime(r.created_at)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[var(--text-primary)]">{r.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
