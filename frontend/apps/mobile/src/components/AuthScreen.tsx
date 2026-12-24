import React, { useState } from "react";
import { ApiClientError } from "@honey-starlight/shared";
import { Eye, EyeOff, RefreshCw, Sparkles, Wifi } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

export const AuthScreen: React.FC = () => {
  const { api, serverUrl, setServerUrl, resetServerUrl, login, register } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isNetworkErr, setIsNetworkErr] = useState(false);

  // Hidden developer escape hatch (7 taps on logo or network failure recovery)
  const [logoTapCount, setLogoTapCount] = useState(0);
  const [escapeOpen, setEscapeOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [testingUrl, setTestingUrl] = useState(false);

  const handleLogoTap = () => {
    const next = logoTapCount + 1;
    setLogoTapCount(next);
    if (next >= 7) {
      setDraftUrl(serverUrl);
      setEscapeOpen(true);
      setLogoTapCount(0);
      notify("已开启开发者应急服务器连接设置", "info");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsNetworkErr(false);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email.trim(), password);
        notify("欢迎回来 ♪", "success");
      } else {
        await register({
          invite_code: inviteCode.trim(),
          email: email.trim(),
          password,
          nickname: nickname.trim(),
        });
        notify("注册成功，欢迎来到 Honey & Starlight ♪", "success");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "操作失败";
      setErrorMsg(msg);
      if (err instanceof ApiClientError && err.status === 0) {
        setIsNetworkErr(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyEscapeUrl = async () => {
    setTestingUrl(true);
    try {
      const { latencyMs } = await api.checkHealth(draftUrl);
      setServerUrl(draftUrl);
      setEscapeOpen(false);
      setIsNetworkErr(false);
      setErrorMsg(null);
      notify(`连接正常 (${latencyMs}ms)，已切换服务器`, "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "目标服务器不可达", "error");
    } finally {
      setTestingUrl(false);
    }
  };

  return (
    <div className="hs-mobile-canvas-light safe-pt safe-pb flex min-h-full w-full flex-col justify-center overflow-y-auto px-5 py-8">
      <div className="mx-auto w-full max-w-sm space-y-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center">
          <button
            type="button"
            onClick={handleLogoTap}
            className="flex h-16 w-16 items-center justify-center rounded-[22px] bg-gradient-to-br from-[#f5b041] to-[#d48817] text-white shadow-lg active:scale-95"
            aria-label="Honey & Starlight"
          >
            <Sparkles size={30} />
          </button>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Honey &amp; Starlight
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            HACHI 专属私有音乐馆 · Android 移动版
          </p>
        </div>

        {/* Auth Card */}
        <div className="hs-glass rounded-[28px] p-5 shadow-xl">
          <div className="mb-5 flex rounded-2xl bg-[var(--bg-elevated)] p-1 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setErrorMsg(null);
              }}
              className={`min-h-[42px] flex-1 rounded-xl transition ${
                mode === "login"
                  ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)]"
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
              className={`min-h-[42px] flex-1 rounded-xl transition ${
                mode === "register"
                  ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              邀请码注册
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === "register" && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    邀请码
                  </label>
                  <input
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="输入管理员发放的邀请码"
                    className="h-12 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    昵称
                  </label>
                  <input
                    required
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="星夜听众"
                    className="h-12 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                  />
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                邮箱账号
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="h-12 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                密码
              </label>
              <div className="relative">
                <input
                  type={showPwd ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="请输入密码"
                  className="h-12 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] pl-4 pr-12 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-secondary)]"
                  aria-label="切换显示密码"
                >
                  {showPwd ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-2xl bg-[#d64545]/10 px-3.5 py-2.5 text-xs text-[var(--status-danger)]">
                <p>{errorMsg}</p>
                {isNetworkErr && !escapeOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftUrl(serverUrl);
                      setEscapeOpen(true);
                    }}
                    className="mt-1.5 underline opacity-85"
                  >
                    连接异常？应急调整服务器地址
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 flex h-12 w-full items-center justify-center rounded-2xl bg-[var(--accent-honey)] text-sm font-semibold text-white shadow-md active:scale-[0.99] disabled:opacity-50"
            >
              {submitting ? "请稍候..." : mode === "login" ? "进入音乐馆" : "注册并登录"}
            </button>
          </form>

          {escapeOpen && (
            <div className="mt-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
              <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                <span className="flex items-center gap-1">
                  <Wifi size={13} /> 开发者应急服务器地址
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetServerUrl();
                    setEscapeOpen(false);
                    notify("已恢复默认服务地址", "info");
                  }}
                  className="inline-flex items-center gap-1 text-[var(--accent-honey)]"
                >
                  <RefreshCw size={12} /> 恢复默认
                </button>
              </div>
              <input
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="http://host:8000"
                className="h-11 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] px-3 text-xs text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                disabled={testingUrl}
                onClick={() => void handleApplyEscapeUrl()}
                className="h-10 w-full rounded-xl bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--text-primary)]"
              >
                {testingUrl ? "正在测试连通..." : "测试并应用"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
