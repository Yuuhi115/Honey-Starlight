import React, { useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type InviteCodeItem,
  type PaginatedResponse,
  type UserProfile,
} from "@honey-starlight/shared";
import { Ban, CheckCircle2, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

export const InvitesUsersPage: React.FC = () => {
  const { api, user: currentUser } = useAdminAuth();
  const { notify } = useToast();

  const [invites, setInvites] = useState<InviteCodeItem[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [count, setCount] = useState(3);
  const [maxUses, setMaxUses] = useState(1);
  const [expiresInDays, setExpiresInDays] = useState(30);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [invRes, usrRes] = await Promise.all([
        api.get<{ items: InviteCodeItem[] } | InviteCodeItem[]>("/api/v1/admin/invites"),
        api.get<PaginatedResponse<UserProfile>>("/api/v1/admin/users?page=1&page_size=100"),
      ]);
      setInvites(Array.isArray(invRes) ? invRes : invRes.items ?? []);
      setUsers(usrRes.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/api/v1/admin/invites", {
        count,
        max_uses: maxUses,
        expires_in_days: expiresInDays,
        note: note.trim() || null,
      });
      setNote("");
      notify(`成功生成 ${count} 个邀请码`, "success");
      void loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : "生成邀请码失败", "error");
    }
  };

  const handleRevoke = async (id: string) => {
    await api.delete(`/api/v1/admin/invites/${id}`);
    notify("邀请码已禁用", "info");
    void loadAll();
  };

  const handleToggleUserStatus = async (u: UserProfile) => {
    const next = u.status === "active" ? "banned" : "active";
    try {
      await api.patch(`/api/v1/admin/users/${u.id}/status`, { status: next });
      setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, status: next } : item)));
      notify(next === "banned" ? `已封禁 ${u.nickname}` : `已解封 ${u.nickname}`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "操作失败", "error");
    }
  };

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载邀请码与用户..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-6 text-xs">
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">邀请码与用户治理</h1>

      <section className="hs-glass space-y-4 rounded-2xl p-5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
          <KeyRound size={15} className="text-[var(--accent-honey)]" /> 批量生成邀请码
        </h2>
        <form onSubmit={handleGenerate} className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">生成数量</span>
            <input
              type="number"
              min={1}
              max={50}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">单码可用次数</span>
            <input
              type="number"
              min={1}
              max={100}
              value={maxUses}
              onChange={(e) => setMaxUses(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">有效天数</span>
            <input
              type="number"
              min={1}
              max={365}
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">备注</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="如 朋友内测"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2"
            />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1 rounded-xl bg-[var(--accent-honey)] py-2 font-semibold text-[#0b1020]"
            >
              <Plus size={14} /> 生成邀请码
            </button>
          </div>
        </form>

        <div className="max-h-56 space-y-1.5 overflow-y-auto pt-2">
          {invites.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-elevated)]/70 px-3.5 py-2"
            >
              <div className="flex items-center gap-3">
                <code className="font-mono text-xs font-semibold text-[var(--accent-honey)]">
                  {inv.code}
                </code>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  已用 {inv.used_count}/{inv.max_uses} {inv.note ? `· ${inv.note}` : ""}
                </span>
                {!inv.is_active && (
                  <span className="rounded bg-[var(--status-danger)]/20 px-1.5 py-0.5 text-[10px] text-[var(--status-danger)]">
                    已禁用
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(inv.code);
                    notify(`已复制邀请码 ${inv.code}`, "success");
                  }}
                  className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--accent-star)]"
                  title="复制邀请码"
                >
                  <Copy size={13} />
                </button>
                {inv.is_active && (
                  <button
                    type="button"
                    onClick={() => void handleRevoke(inv.id)}
                    className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    title="作废"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="hs-glass rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-primary)]">
          已注册用户（{users.length}）
        </h2>
        <div className="space-y-2">
          {users.map((u) => (
            <div
              key={u.id}
              className="flex items-center justify-between rounded-xl bg-[var(--bg-elevated)]/70 px-4 py-2.5"
            >
              <div>
                <p className="font-medium text-[var(--text-primary)]">
                  {u.nickname}{" "}
                  <span className="ml-1 rounded bg-[var(--accent-honey-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-honey)]">
                    {u.role}
                  </span>
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {u.email} · 注册于 {new Date(u.created_at).toLocaleDateString()}
                </p>
              </div>
              {u.id !== currentUser?.id && (
                <button
                  type="button"
                  onClick={() => void handleToggleUserStatus(u)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 ${
                    u.status === "active"
                      ? "border-[var(--status-danger)]/50 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10"
                      : "border-[var(--status-success)]/50 text-[var(--status-success)] hover:bg-[var(--status-success)]/10"
                  }`}
                >
                  {u.status === "active" ? (
                    <>
                      <Ban size={12} /> 封禁
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={12} /> 解封
                    </>
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
