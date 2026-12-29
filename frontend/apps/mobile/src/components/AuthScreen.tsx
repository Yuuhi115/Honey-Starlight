import React, { useEffect, useState } from "react";
import { ApiClientError, type EmailCodePurpose } from "@honey-starlight/shared";
import { ArrowLeft, Eye, EyeOff, RefreshCw, Sparkles, Wifi } from "lucide-react";
import { useAuth } from "../state/AuthContext";
import { useToast } from "../state/ToastContext";

type AuthMode = "login" | "register" | "reset";
type LoginMethod = "password" | "code";

export const AuthScreen: React.FC = () => {
  const {
    api,
    serverUrl,
    setServerUrl,
    resetServerUrl,
    emailVerificationEnabled,
    login,
    loginWithCode,
    sendEmailCode,
    resetPassword,
    register,
  } = useAuth();
  const { notify } = useToast();

  const [mode, setMode] = useState<AuthMode>("login");
  const [loginMethod, setLoginMethod] = useState<LoginMethod>("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [showPwd, setShowPwd] = useState(false);

  const [cooldowns, setCooldowns] = useState<Record<EmailCodePurpose, number>>({
    register: 0,
    login: 0,
    reset_password: 0,
  });
  const [sendingCode, setSendingCode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isNetworkErr, setIsNetworkErr] = useState(false);

  // Hidden developer escape hatch (7 taps on logo or network failure recovery)
  const [logoTapCount, setLogoTapCount] = useState(0);
  const [escapeOpen, setEscapeOpen] = useState(false);
  const [draftUrl, setDraftUrl] = useState(serverUrl);
  const [testingUrl, setTestingUrl] = useState(false);

  useEffect(() => {
    const hasActive =
      cooldowns.register > 0 || cooldowns.login > 0 || cooldowns.reset_password > 0;
    if (!hasActive) return;
    const timer = window.setInterval(() => {
      setCooldowns((prev) => ({
        register: Math.max(0, prev.register - 1),
        login: Math.max(0, prev.login - 1),
        reset_password: Math.max(0, prev.reset_password - 1),
      }));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldowns.register > 0, cooldowns.login > 0, cooldowns.reset_password > 0]);

  const currentPurpose: EmailCodePurpose =
    mode === "register" ? "register" : mode === "reset" ? "reset_password" : "login";
  const currentCooldown = cooldowns[currentPurpose];
  const emailCodeRequiredOnRegister = emailVerificationEnabled !== false;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setErrorMsg(null);
    setVerificationCode("");
    setConfirmPassword("");
  };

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

  const handleSendCode = async (purpose: EmailCodePurpose) => {
    setErrorMsg(null);
    setIsNetworkErr(false);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorMsg("请先输入有效的邮箱地址");
      return;
    }
    if (purpose === "register" && !inviteCode.trim()) {
      setErrorMsg("请先输入邀请码后再获取注册验证码");
      return;
    }
    setSendingCode(true);
    try {
      const res = await sendEmailCode({
        email: cleanEmail,
        purpose,
        invite_code: purpose === "register" ? inviteCode.trim() : undefined,
      });
      setCooldowns((prev) => ({ ...prev, [purpose]: res.cooldown_sec || 60 }));
      notify("验证码已发送至邮箱（10 分钟内有效，未收到请检查垃圾箱）", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "发送验证码失败";
      setErrorMsg(msg);
      if (err instanceof ApiClientError && err.status === 0) {
        setIsNetworkErr(true);
      }
      notify(msg, "error");
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsNetworkErr(false);

    if (mode === "reset") {
      if (password !== confirmPassword) {
        setErrorMsg("两次输入的新密码不一致");
        return;
      }
      if (verificationCode.trim().length !== 6) {
        setErrorMsg("请输入 6 位邮箱验证码");
        return;
      }
    } else if (mode === "login" && loginMethod === "code") {
      if (verificationCode.trim().length !== 6) {
        setErrorMsg("请输入 6 位邮箱验证码");
        return;
      }
    } else if (mode === "register" && emailCodeRequiredOnRegister) {
      if (verificationCode.trim().length !== 6) {
        setErrorMsg("请输入 6 位邮箱验证码");
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === "login") {
        if (loginMethod === "password") {
          await login(email.trim(), password);
        } else {
          await loginWithCode(email.trim(), verificationCode.trim());
        }
        notify("欢迎回来 ♪", "success");
      } else if (mode === "register") {
        await register({
          invite_code: inviteCode.trim(),
          email: email.trim(),
          password,
          nickname: nickname.trim(),
          verification_code: verificationCode.trim() || undefined,
        });
        notify("注册成功，欢迎来到 Honey & Starlight ♪", "success");
      } else {
        await resetPassword({
          email: email.trim(),
          verification_code: verificationCode.trim(),
          new_password: password,
        });
        notify("密码重置成功，请使用新密码登录", "success");
        setPassword("");
        setConfirmPassword("");
        setVerificationCode("");
        setMode("login");
        setLoginMethod("password");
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

  const renderCodeField = (purpose: EmailCodePurpose, required: boolean) => (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
        <label>邮箱验证码</label>
        {!required && <span className="text-[11px] opacity-80">可选</span>}
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={6}
          required={required}
          value={verificationCode}
          onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6 位数字验证码"
          className="h-12 min-w-0 flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 text-sm tracking-widest text-[var(--text-primary)] outline-none placeholder:tracking-normal focus:border-[var(--accent-honey)]"
        />
        <button
          type="button"
          disabled={sendingCode || currentCooldown > 0}
          onClick={() => void handleSendCode(purpose)}
          className="h-12 shrink-0 rounded-2xl border border-[var(--accent-honey)]/50 bg-[var(--accent-honey-soft)] px-3.5 text-xs font-semibold text-[var(--accent-honey)] active:scale-[0.98] disabled:opacity-50"
        >
          {sendingCode ? "发送中..." : currentCooldown > 0 ? `${currentCooldown}s` : "获取验证码"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="hs-mobile-canvas-light safe-pt safe-pb flex min-h-full w-full flex-col justify-center overflow-y-auto px-5 py-8">
      <div className="mx-auto w-full max-w-sm space-y-6">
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

        <div className="hs-glass rounded-[28px] p-5 shadow-xl">
          {mode === "reset" ? (
            <div className="mb-4 flex items-center justify-between">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="inline-flex min-h-[36px] items-center gap-1 text-xs font-medium text-[var(--text-secondary)] active:opacity-70"
              >
                <ArrowLeft size={15} /> 返回登录
              </button>
              <span className="text-sm font-semibold text-[var(--text-primary)]">忘记密码</span>
            </div>
          ) : (
            <div className="mb-4 flex rounded-2xl bg-[var(--bg-elevated)] p-1 text-sm font-medium">
              <button
                type="button"
                onClick={() => switchMode("login")}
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
                onClick={() => switchMode("register")}
                className={`min-h-[42px] flex-1 rounded-xl transition ${
                  mode === "register"
                    ? "bg-[var(--bg-surface-solid)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                邀请码注册
              </button>
            </div>
          )}

          {mode === "login" && (
            <div className="mb-4 flex items-center justify-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setLoginMethod("password");
                  setErrorMsg(null);
                }}
                className={`min-h-[34px] rounded-xl px-3.5 font-medium transition ${
                  loginMethod === "password"
                    ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                密码登录
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoginMethod("code");
                  setErrorMsg(null);
                }}
                className={`min-h-[34px] rounded-xl px-3.5 font-medium transition ${
                  loginMethod === "code"
                    ? "bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                验证码登录
              </button>
            </div>
          )}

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

            {mode === "login" && loginMethod === "code" && renderCodeField("login", true)}
            {mode === "register" && renderCodeField("register", emailCodeRequiredOnRegister)}
            {mode === "reset" && renderCodeField("reset_password", true)}

            {(mode === "register" ||
              mode === "reset" ||
              (mode === "login" && loginMethod === "password")) && (
              <div>
                <div className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <label>{mode === "reset" ? "新密码" : "密码"}</label>
                  {mode === "login" && loginMethod === "password" && (
                    <button
                      type="button"
                      onClick={() => switchMode("reset")}
                      className="text-xs font-medium text-[var(--accent-honey)] active:opacity-70"
                    >
                      忘记密码？
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPwd ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="至少 6 位密码"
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
            )}

            {mode === "reset" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  确认新密码
                </label>
                <input
                  type={showPwd ? "text" : "password"}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次输入新密码"
                  className="h-12 w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-solid)] px-4 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
                />
              </div>
            )}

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
              {submitting
                ? "请稍候..."
                : mode === "login"
                  ? loginMethod === "code"
                    ? "验证码登录"
                    : "进入音乐馆"
                  : mode === "register"
                    ? "验证并注册"
                    : "确认重置密码"}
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
