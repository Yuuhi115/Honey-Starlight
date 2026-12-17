import React, { useCallback, useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type CommentItem,
  type CommentLikeResponse,
  type CommentSort,
  type CommentTargetType,
  type PaginatedResponse,
} from "@honey-starlight/shared";
import { Flag, Heart, MessageSquare, Reply, Send, ShieldCheck, Trash2, X } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

interface CommentsSectionProps {
  targetType: CommentTargetType;
  targetId: string;
  compact?: boolean;
  onCountChange?: (total: number) => void;
}

function formatTime(iso: string): string {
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

export const CommentsSection: React.FC<CommentsSectionProps> = ({
  targetType,
  targetId,
  compact = false,
  onCountChange,
}) => {
  const { api, user } = useAuth();
  const { notify } = useToast();

  const [sort, setSort] = useState<CommentSort>("latest");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<CommentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [content, setContent] = useState("");
  const [replyTarget, setReplyTarget] = useState<CommentItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [reportTarget, setReportTarget] = useState<CommentItem | null>(null);
  const [reportReason, setReportReason] = useState("");

  const endpoint =
    targetType === "track"
      ? `/api/v1/tracks/${targetId}/comments`
      : `/api/v1/albums/${targetId}/comments`;

  const loadComments = useCallback(
    async (nextPage = 1, append = false) => {
      if (!append) setLoading(true);
      try {
        const res = await api.get<PaginatedResponse<CommentItem>>(
          `${endpoint}?page=${nextPage}&page_size=20&sort=${sort}`
        );
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setTotal(res.total);
        setPage(nextPage);
        onCountChange?.(res.total);
      } catch (err) {
        notify(err instanceof Error ? err.message : "加载评论失败", "error");
      } finally {
        setLoading(false);
      }
    },
    [api, endpoint, notify, onCountChange, sort]
  );

  useEffect(() => {
    setReplyTarget(null);
    void loadComments(1, false);
  }, [loadComments]);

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
      await loadComments(1, false);
    } catch (err) {
      notify(err instanceof Error ? err.message : "发送评论失败", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLike = async (comment: CommentItem) => {
    try {
      const res = comment.liked_by_me
        ? await api.delete<CommentLikeResponse>(`/api/v1/comments/${comment.id}/like`)
        : await api.post<CommentLikeResponse>(`/api/v1/comments/${comment.id}/like`);
      const patch = (c: CommentItem): CommentItem =>
        c.id === comment.id
          ? { ...c, like_count: res.like_count, liked_by_me: res.liked_by_me }
          : { ...c, replies: c.replies.map(patch) };
      setItems((prev) => prev.map(patch));
    } catch (err) {
      notify(err instanceof Error ? err.message : "点赞失败", "error");
    }
  };

  const handleDelete = async (comment: CommentItem) => {
    const tip =
      !comment.parent_id && comment.reply_count > 0
        ? "确定删除这条主评论及其全部子回复吗？"
        : "确定删除这条评论吗？";
    if (!window.confirm(tip)) return;
    try {
      await api.delete(`/api/v1/comments/${comment.id}`);
      notify("评论已删除", "success");
      await loadComments(1, false);
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !reportReason.trim()) return;
    try {
      await api.post(`/api/v1/comments/${reportTarget.id}/report`, {
        reason: reportReason.trim(),
      });
      notify("已提交举报，感谢共同维护星夜氛围", "success");
      setReportTarget(null);
      setReportReason("");
    } catch (err) {
      notify(err instanceof Error ? err.message : "举报提交失败", "error");
    }
  };

  const renderComment = (comment: CommentItem, isChild = false) => {
    const canDelete = user?.id === comment.user.id || user?.role === "admin";
    return (
      <div
        key={comment.id}
        className={
          isChild
            ? "rounded-xl bg-[var(--bg-elevated)]/65 px-3 py-2 text-xs"
            : "rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/75 p-3.5 text-xs"
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[var(--text-primary)]">{comment.user.nickname}</span>
            {comment.user.role === "admin" && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                <ShieldCheck size={10} /> Admin
              </span>
            )}
            <span className="text-[10px] text-[var(--text-secondary)]">
              {formatTime(comment.created_at)}
            </span>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <button
              type="button"
              onClick={() => void handleToggleLike(comment)}
              className={`inline-flex items-center gap-1 transition hover:text-[var(--accent-honey)] ${
                comment.liked_by_me ? "text-[var(--accent-honey)]" : ""
              }`}
            >
              <Heart size={12} fill={comment.liked_by_me ? "currentColor" : "none"} />
              <span className="tabular-nums">{comment.like_count}</span>
            </button>
            <button
              type="button"
              onClick={() => setReplyTarget(comment)}
              className="inline-flex items-center gap-0.5 hover:text-[var(--accent-star)]"
            >
              <Reply size={12} /> 回复
            </button>
            {canDelete ? (
              <button
                type="button"
                onClick={() => void handleDelete(comment)}
                className="hover:text-[var(--status-danger)]"
                title="删除评论"
              >
                <Trash2 size={12} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setReportTarget(comment);
                  setReportReason("");
                }}
                className="hover:text-[var(--status-danger)]"
                title="举报评论"
              >
                <Flag size={11} />
              </button>
            )}
          </div>
        </div>

        <p className="mt-1.5 whitespace-pre-wrap break-words leading-relaxed text-[var(--text-primary)]">
          {comment.reply_to_nickname && (
            <span className="mr-1 font-medium text-[var(--accent-star)]">
              @{comment.reply_to_nickname}
            </span>
          )}
          {comment.content}
        </p>

        {!isChild && comment.replies.length > 0 && (
          <div className="mt-2.5 space-y-2 border-l-2 border-[var(--border-subtle)] pl-3">
            {comment.replies.map((reply) => renderComment(reply, true))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`flex flex-col ${compact ? "h-[460px]" : "space-y-4"}`}>
      <div className="flex items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
          <MessageSquare size={15} className="text-[var(--accent-honey)]" />
          <span>{targetType === "track" ? "单曲评论" : "专辑评论"}</span>
          <span className="text-xs font-normal text-[var(--text-secondary)]">（{total}）</span>
        </div>
        <div className="flex gap-1 rounded-xl bg-[var(--bg-elevated)] p-0.5 text-[11px]">
          {(
            [
              { id: "latest", label: "最新" },
              { id: "hot", label: "最热" },
            ] as { id: CommentSort; label: string }[]
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSort(opt.id)}
              className={`rounded-lg px-2.5 py-1 transition ${
                sort === opt.id
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2 pb-3">
        {replyTarget && (
          <div className="flex items-center justify-between rounded-xl bg-[var(--accent-star-soft)] px-3 py-1.5 text-[11px] text-[var(--accent-star)]">
            <span className="truncate">
              正在回复 @{replyTarget.user.nickname}：{replyTarget.content.slice(0, 36)}
            </span>
            <button type="button" onClick={() => setReplyTarget(null)}>
              <X size={13} />
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value.slice(0, 500))}
            rows={compact ? 2 : 3}
            placeholder={
              replyTarget
                ? `回复 @${replyTarget.user.nickname}（纯文字 1~500 字）...`
                : "写下你对这首歌/这张专辑的感受（纯文字 1~500 字）..."
            }
            className="flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
          />
          <button
            type="submit"
            disabled={submitting || !content.trim()}
            className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl bg-[var(--accent-honey)] px-4 text-xs font-semibold text-[#0b1020] transition hover:bg-[var(--accent-honey-hover)] disabled:opacity-40"
          >
            <Send size={14} />
            <span>{submitting ? "..." : "发送"}</span>
          </button>
        </div>
        <div className="text-right text-[10px] text-[var(--text-secondary)]">
          纯文字评论 · {content.trim().length} / 500
        </div>
      </form>

      <div className={compact ? "min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1" : "space-y-3"}>
        {loading ? (
          <div className="py-10">
            <HoneyStarLoader label="正在加载评论..." />
          </div>
        ) : items.length === 0 ? (
          <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
            还没有人留下足迹，来做第一个评论的人吧。
          </p>
        ) : (
          <>
            {items.map((item) => renderComment(item, false))}
            {items.length < total && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => void loadComments(page + 1, true)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-xs text-[var(--text-secondary)] hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
                >
                  加载更多评论
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={handleSubmitReport}
            className="hs-glass w-full max-w-sm space-y-3 rounded-2xl p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">举报评论</h3>
              <button type="button" onClick={() => setReportTarget(null)}>
                <X size={15} className="text-[var(--text-secondary)]" />
              </button>
            </div>
            <p className="rounded-xl bg-[var(--bg-elevated)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              @{reportTarget.user.nickname}：{reportTarget.content.slice(0, 80)}
            </p>
            <textarea
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value.slice(0, 200))}
              rows={3}
              placeholder="请简述举报原因（1~200 字，如广告、剧透、不友善发言等）"
              className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--text-secondary)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!reportReason.trim()}
                className="rounded-xl bg-[var(--status-danger)] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                提交举报
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
