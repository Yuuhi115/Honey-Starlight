import React, { useState } from "react";
import { ApiClientError, HoneyStarLoader } from "@honey-starlight/shared";
import { CheckCircle2, Globe, KeyRound, Mail, Sparkles, User } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

export const AuthScreen: React.FC = () => {
  const { api, serverUrl, setServerUrl, login, register } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [healthText, setHealthText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCheckServer = async () => {
    setChecking(true);
    setHealthText(null);
    setErrorMsg(null);
    try {
      setServerUrl(urlInput);
      const { health, latencyMs } = await api.checkHealth(urlInput);
      setHealthText(`已连接 ${health.app} v${health.version}（延迟 ${latencyMs} ms）`);
      notify("服务器连通性检测成功", "success");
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
      if (mode === "login") {
        await login(email.trim(), password);
        notify("欢迎回到 Honey & Starlight", "success");
      } else {
        await register({
          invite_code: inviteCode.trim(),
          email: email.trim(),
          password,
          nickname: nickname.trim(),
        });
        notify("注册成功，已自动登录", "success");
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "认证失败，请重试";
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="hs-ambient-canvas relative flex h-full w-full items-center justify-center overflow-auto p-6">
      <div className="hs-grain-overlay" />
      <div className="hs-glass relative z-10 w-full max-w-md rounded-3xl p-8 shadow-[var(--shadow-glass)]">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]">
            <Sparkles size={24} />
          </div>
          <h1 className="text-xl font-semibold tracking-wide text-[var(--text-primary)]">
            Honey &amp; Starlight
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            HACHI 专属深夜唱片馆 · 私有学习向播放器
          </p>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl bg-[var(--bg-elevated)] p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === "login"
                ? "bg-[var(--accent-honey)] text-[#0b1020] shadow"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            账号登录
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg(null);
            }}
            className={`rounded-lg py-2 transition ${
              mode === "register"
                ? "bg-[var(--accent-honey)] text-[#0b1020] shadow"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            邀请码注册
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "register" && (
            <>
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-secondary)]">邀请码</span>
                <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                  <KeyRound size={15} className="text-[var(--accent-honey)]" />
                  <input
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="如 HACHI-8K2P9Q"
                    className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/60"
                  />
                </div>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-secondary)]">昵称</span>
                <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
                  <User size={15} className="text-[var(--accent-star)]" />
                  <input
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="深夜星光听众"
                    className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/60"
                  />
                </div>
              </label>
            </>
          )}

          <label className="block">
            <span className="mb-1 block text-xs text-[var(--text-secondary)]">邮箱</span>
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <Mail size={15} className="text-[var(--text-secondary)]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/60"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-[var(--text-secondary)]">密码</span>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位密码"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/60 focus:border-[var(--accent-honey)]"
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
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-honey)] py-2.5 text-sm font-semibold text-[#0b1020] transition hover:bg-[var(--accent-honey-hover)] disabled:opacity-60"
          >
            {loading ? <HoneyStarLoader size={20} /> : mode === "login" ? "进入唱片馆" : "验证邀请码并注册"}
          </button>
        </form>

        <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
          <span className="mb-1.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Globe size={13} /> 自定义服务器地址（本地联调 / 公网 IP）
          </span>
          <div className="flex gap-2">
            <input
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:8000"
              className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-star)]"
            />
            <button
              type="button"
              disabled={checking}
              onClick={handleCheckServer}
              className="rounded-xl border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)] disabled:opacity-50"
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
