import React, { useCallback, useEffect, useState } from "react";
import {
  EmptyState,
  HoneyStarLoader,
  type AdminCommentItem,
  type CommentLikeResponse,
  type CommentReportItem,
  type CommentTargetType,
  type PaginatedResponse,
  type ReportStatus,
} from "@honey-starlight/shared";
import {
  Check,
  Flag,
  Heart,
  MessageSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

function fmtDate(iso: string): string {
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

export const CommentsModerationPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();

  const [tab, setTab] = useState<"comments" | "reports">("comments");

  const [targetFilter, setTargetFilter] = useState<"all" | CommentTargetType>("all");
  const [query, setQuery] = useState("");
  const [cPage, setCPage] = useState(1);
  const [comments, setComments] = useState<AdminCommentItem[]>([]);
  const [cTotal, setCTotal] = useState(0);
  const [cLoading, setCLoading] = useState(true);

  const [replyingTo, setReplyingTo] = useState<AdminCommentItem | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);

  const [reportStatus, setReportStatus] = useState<ReportStatus | "all">("pending");
  const [rPage, setRPage] = useState(1);
  const [reports, setReports] = useState<CommentReportItem[]>([]);
  const [rTotal, setRTotal] = useState(0);
  const [rLoading, setRLoading] = useState(false);

  const loadComments = useCallback(async () => {
    setCLoading(true);
    try {
      const params = new URLSearchParams({ page: String(cPage), page_size: "20" });
      if (targetFilter !== "all") params.set("target_type", targetFilter);
      if (query.trim()) params.set("q", query.trim());
      const res = await api.get<PaginatedResponse<AdminCommentItem>>(
        `/api/v1/admin/comments?${params.toString()}`
      );
      setComments(res.items);
      setCTotal(res.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载全站评论失败", "error");
    } finally {
      setCLoading(false);
    }
  }, [api, cPage, notify, query, targetFilter]);

  const loadReports = useCallback(async () => {
    setRLoading(true);
    try {
      const params = new URLSearchParams({
        status: reportStatus,
        page: String(rPage),
        page_size: "20",
      });
      const res = await api.get<PaginatedResponse<CommentReportItem>>(
        `/api/v1/admin/reports?${params.toString()}`
      );
      setReports(res.items);
      setRTotal(res.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载举报列表失败", "error");
    } finally {
      setRLoading(false);
    }
  }, [api, notify, rPage, reportStatus]);

  useEffect(() => {
    if (tab === "comments") void loadComments();
    else void loadReports();
  }, [loadComments, loadReports, tab]);

  const handleToggleLike = async (item: AdminCommentItem) => {
    try {
      const res = item.liked_by_me
        ? await api.delete<CommentLikeResponse>(`/api/v1/comments/${item.id}/like`)
        : await api.post<CommentLikeResponse>(`/api/v1/comments/${item.id}/like`);
      setComments((prev) =>
        prev.map((c) =>
          c.id === item.id ? { ...c, like_count: res.like_count, liked_by_me: res.liked_by_me } : c
        )
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "操作点赞失败", "error");
    }
  };

  const handleDeleteComment = async (id: string) => {
    if (!window.confirm("确定删除该评论吗？（主评论将级联删除其下全部子回复）")) return;
    try {
      await api.delete(`/api/v1/comments/${id}`);
      notify("评论已删除", "success");
      await loadComments();
    } catch (err) {
      notify(err instanceof Error ? err.message : "删除失败", "error");
    }
  };

  const handleAdminReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyingTo || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const path =
        replyingTo.target_type === "track"
          ? `/api/v1/tracks/${replyingTo.target_id}/comments`
          : `/api/v1/albums/${replyingTo.target_id}/comments`;
      await api.post(path, { content: replyText.trim(), parent_id: replyingTo.id });
      notify("管理员回复已发送（附带 Admin 徽章）", "success");
      setReplyingTo(null);
      setReplyText("");
      await loadComments();
    } catch (err) {
      notify(err instanceof Error ? err.message : "发送回复失败", "error");
    } finally {
      setSendingReply(false);
    }
  };

  const handleResolveReport = async (
    reportId: string,
    status: "resolved" | "dismissed",
    deleteComment: boolean
  ) => {
    try {
      await api.patch(`/api/v1/admin/reports/${reportId}`, {
        status,
        delete_comment: deleteComment,
      });
      notify(
        deleteComment
          ? "已处理举报并删除被举报评论"
          : status === "resolved"
            ? "已标记为已处理"
            : "已忽略该举报",
        "success"
      );
      await loadReports();
    } catch (err) {
      notify(err instanceof Error ? err.message : "处理举报失败", "error");
    }
  };

  return (
    <div className="space-y-5 pb-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">评论与举报治理</h1>
          <p className="text-[var(--text-secondary)]">
            聚合管理全站单曲与专辑纯文字评论，支持点赞、带 Admin 徽章回复、删除与举报处置
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 rounded-xl bg-[var(--bg-elevated)] p-1">
            <button
              type="button"
              onClick={() => setTab("comments")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 ${
                tab === "comments"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <MessageSquare size={13} /> 全部评论
            </button>
            <button
              type="button"
              onClick={() => setTab("reports")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 ${
                tab === "reports"
                  ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              <Flag size={13} /> 举报处理
            </button>
          </div>
          <button
            type="button"
            onClick={() => void (tab === "comments" ? loadComments() : loadReports())}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-strong)] px-3 py-1.5 hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
          >
            <RefreshCw size={12} /> 刷新
          </button>
        </div>
      </div>

      {tab === "comments" ? (
        <>
          <div className="hs-glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3.5">
            <div className="flex gap-1.5">
              {(["all", "track", "album"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTargetFilter(t);
                    setCPage(1);
                  }}
                  className={`rounded-xl px-3 py-1 ${
                    targetFilter === t
                      ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                      : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                  }`}
                >
                  {t === "all" ? "全部" : t === "track" ? "单曲评论" : "专辑评论"}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5">
              <Search size={12} className="text-[var(--text-secondary)]" />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setCPage(1);
                }}
                placeholder="搜评论内容 / 昵称 / 曲名或专辑"
                className="w-52 bg-transparent text-[var(--text-primary)] outline-none"
              />
            </div>
          </div>

          {cLoading ? (
            <div className="py-12">
              <HoneyStarLoader label="正在加载全站评论..." />
            </div>
          ) : comments.length === 0 ? (
            <EmptyState title="暂无符合条件的评论" />
          ) : (
            <div className="space-y-2.5">
              {comments.map((item) => (
                <div key={item.id} className="hs-glass rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--text-primary)]">{item.user.nickname}</span>
                      {item.user.role === "admin" && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-honey-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-honey)]">
                          <ShieldCheck size={10} /> Admin
                        </span>
                      )}
                      <span className="rounded-full bg-[var(--accent-star-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-star)]">
                        {item.target_type === "track" ? "单曲" : "专辑"} · {item.target_title}
                      </span>
                      {item.parent_id && (
                        <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          楼中楼回复
                        </span>
                      )}
                      <span className="text-[10px] text-[var(--text-secondary)]">{fmtDate(item.created_at)}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(item)}
                        className={`inline-flex items-center gap-1 ${
                          item.liked_by_me ? "text-[var(--accent-honey)]" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <Heart size={13} fill={item.liked_by_me ? "currentColor" : "none"} />
                        {item.like_count}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingTo(item);
                          setReplyText("");
                        }}
                        className="inline-flex items-center gap-1 text-[var(--accent-star)] hover:underline"
                      >
                        <Reply size={13} /> 回复
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteComment(item.id)}
                        className="inline-flex items-center gap-1 text-[var(--status-danger)] hover:underline"
                      >
                        <Trash2 size={13} /> 删除
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-[var(--text-primary)]">
                    {item.reply_to_nickname && (
                      <span className="mr-1 font-medium text-[var(--accent-star)]">
                        @{item.reply_to_nickname}
                      </span>
                    )}
                    {item.content}
                  </p>
                </div>
              ))}
              {cTotal > 20 && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={cPage <= 1}
                    onClick={() => setCPage((p) => p - 1)}
                    className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <span className="text-[var(--text-secondary)]">
                    第 {cPage} 页 · 共 {cTotal} 条
                  </span>
                  <button
                    type="button"
                    disabled={cPage * 20 >= cTotal}
                    onClick={() => setCPage((p) => p + 1)}
                    className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="hs-glass flex items-center gap-2 rounded-2xl p-3.5">
            {(["pending", "resolved", "dismissed", "all"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setReportStatus(st);
                  setRPage(1);
                }}
                className={`rounded-xl px-3 py-1 ${
                  reportStatus === st
                    ? "bg-[var(--accent-honey)] font-semibold text-[#0b1020]"
                    : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
                }`}
              >
                {st === "pending"
                  ? "待处理"
                  : st === "resolved"
                    ? "已处理"
                    : st === "dismissed"
                      ? "已忽略"
                      : "全部"}
              </button>
            ))}
          </div>

          {rLoading ? (
            <div className="py-12">
              <HoneyStarLoader label="正在加载举报记录..." />
            </div>
          ) : reports.length === 0 ? (
            <EmptyState title="当前状态暂无举报记录" />
          ) : (
            <div className="space-y-2.5">
              {reports.map((rep) => (
                <div key={rep.id} className="hs-glass space-y-2 rounded-2xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[var(--status-danger)]/20 px-2 py-0.5 text-[10px] font-semibold text-[var(--status-danger)]">
                        {rep.status}
                      </span>
                      <span className="text-[var(--text-secondary)]">
                        举报人：{rep.reporter.nickname} · {fmtDate(rep.created_at)}
                      </span>
                    </div>
                    {rep.status === "pending" && (
                      <div className="flex items-center gap-2">
                        {rep.comment && (
                          <button
                            type="button"
                            onClick={() => void handleResolveReport(rep.id, "resolved", true)}
                            className="inline-flex items-center gap-1 rounded-xl bg-[var(--status-danger)] px-3 py-1 font-semibold text-white"
                          >
                            <Trash2 size={12} /> 删评并结案
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, "resolved", false)}
                          className="inline-flex items-center gap-1 rounded-xl bg-[var(--status-success)]/20 px-3 py-1 text-[var(--status-success)]"
                        >
                          <Check size={12} /> 仅标记已处理
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, "dismissed", false)}
                          className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 text-[var(--text-secondary)]"
                        >
                          忽略
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-[var(--text-primary)]">
                    <span className="text-[var(--text-secondary)]">举报原因：</span>
                    {rep.reason}
                  </p>
                  {rep.comment ? (
                    <div className="rounded-xl bg-[var(--bg-elevated)]/70 p-3">
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        被举报评论（{rep.comment.target_type === "track" ? "单曲" : "专辑"} ·{" "}
                        {rep.comment.target_title} · 作者 @{rep.comment.user.nickname}）：
                      </p>
                      <p className="mt-1 text-[var(--text-primary)]">{rep.comment.content}</p>
                    </div>
                  ) : (
                    <p className="text-[11px] italic text-[var(--text-secondary)]">
                      关联评论已被删除
                    </p>
                  )}
                </div>
              ))}
              {rTotal > 20 && (
                <div className="flex items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={rPage <= 1}
                    onClick={() => setRPage((p) => p - 1)}
                    className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <span className="text-[var(--text-secondary)]">
                    第 {rPage} 页 · 共 {rTotal} 条
                  </span>
                  <button
                    type="button"
                    disabled={rPage * 20 >= rTotal}
                    onClick={() => setRPage((p) => p + 1)}
                    className="rounded-xl border border-[var(--border-subtle)] px-3 py-1 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {replyingTo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form
            onSubmit={handleAdminReply}
            className="hs-glass w-full max-w-md space-y-3 rounded-2xl p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                以管理员身份回复 @{replyingTo.user.nickname}
              </h3>
              <button type="button" onClick={() => setReplyingTo(null)}>
                <X size={15} className="text-[var(--text-secondary)]" />
              </button>
            </div>
            <p className="rounded-xl bg-[var(--bg-elevated)] p-2.5 text-[11px] text-[var(--text-secondary)]">
              {replyingTo.content}
            </p>
            <textarea
              required
              rows={3}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value.slice(0, 500))}
              placeholder="输入回复内容（纯文字 1~500 字，发布后自动带 Admin 蜂蜜金徽章）..."
              className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-[var(--text-secondary)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={sendingReply || !replyText.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent-honey)] px-4 py-1.5 font-semibold text-[#0b1020] disabled:opacity-40"
              >
                <Send size={13} /> {sendingReply ? "发送中..." : "发送回复"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
