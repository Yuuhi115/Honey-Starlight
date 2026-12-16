import React, { useState } from "react";
import { ApiClientError, HoneyStarLoader } from "@honey-starlight/shared";
import { CheckCircle2, Globe, ShieldCheck } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

export const AdminLoginScreen: React.FC = () => {
  const { api, serverUrl, setServerUrl, login } = useAdminAuth();
  const { notify } = useToast();

  const [urlInput, setUrlInput] = useState(serverUrl);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [healthText, setHealthText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCheck = async () => {
    setChecking(true);
    setHealthText(null);
    setErrorMsg(null);
    try {
      setServerUrl(urlInput);
      const { health, latencyMs } = await api.checkHealth(urlInput);
      setHealthText(`已连接 ${health.app} v${health.version} (${latencyMs} ms)`);
      notify("服务器连通正常", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "连接服务器失败";
      setErrorMsg(msg);
      notify(msg, "error");
    } finally {
      setChecking(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setServerUrl(urlInput);
    setLoading(true);
    try {
      await login(email.trim(), password);
      notify("已进入 Honey & Starlight Studio", "success");
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "管理员认证失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hs-ambient-canvas relative flex h-full w-full items-center justify-center p-6">
      <div className="hs-glass w-full max-w-md rounded-3xl p-8 shadow-[var(--shadow-glass)]">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            <ShieldCheck size={24} />
          </div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">
            Honey &amp; Starlight Studio
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            独立桌面管理员工作台 · 仅限管理员账号登录
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs text-[var(--text-secondary)]">管理员邮箱</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@example.com"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-[var(--text-secondary)]">密码</span>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="输入管理员密码"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-3 py-2 text-xs text-[var(--status-danger)]">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center rounded-xl bg-[var(--accent-honey)] py-2.5 text-sm font-semibold text-[#0b1020] hover:bg-[var(--accent-honey-hover)] disabled:opacity-60"
          >
            {loading ? <HoneyStarLoader size={20} /> : "登录管理员控制台"}
          </button>
        </form>

        <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Globe size={13} /> 目标服务器地址
          </span>
          <div className="flex gap-2">
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:8000"
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs outline-none focus:border-[var(--accent-star)]"
            />
            <button
              type="button"
              disabled={checking}
              onClick={handleCheck}
              className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-xs hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
            >
              {checking ? "检测中..." : "测试连通"}
            </button>
          </div>
          {healthText && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--status-success)]">
              <CheckCircle2 size={13} /> {healthText}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
