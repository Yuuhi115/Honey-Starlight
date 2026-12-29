import React, { useEffect, useRef, useState } from "react";
import { ApiClientError, HoneyStarLoader, type EmailCodePurpose } from "@honey-starlight/shared";
import {
  ArrowLeft,
  CheckCircle2,
  Globe,
  KeyRound,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react";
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
    syncBootstrapServerUrl,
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
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [showAdvancedServer, setShowAdvancedServer] = useState(false);
  const [isNetworkFailure, setIsNetworkFailure] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [verificationCode, setVerificationCode] = useState("");

  const [cooldowns, setCooldowns] = useState<Record<EmailCodePurpose, number>>({
    register: 0,
    login: 0,
    reset_password: 0,
  });
  const [sendingCode, setSendingCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);
  const [healthText, setHealthText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const logoTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });

  useEffect(() => {
    setUrlInput(serverUrl);
  }, [serverUrl]);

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
    const now = Date.now();
    if (now - logoTapRef.current.lastMs > 2500) {
      logoTapRef.current = { count: 1, lastMs: now };
    } else {
      logoTapRef.current = { count: logoTapRef.current.count + 1, lastMs: now };
    }
    if (logoTapRef.current.count >= 5) {
      logoTapRef.current = { count: 0, lastMs: 0 };
      setShowAdvancedServer((prev) => {
        const next = !prev;
        notify(next ? "已展开高级连接设置（应急入口）" : "已收起高级连接设置", "info");
        return next;
      });
    }
  };

  const handleCheckServer = async () => {
    setChecking(true);
    setHealthText(null);
    setErrorMsg(null);
    try {
      setServerUrl(urlInput);
      const { health, latencyMs } = await api.checkHealth(urlInput);
      setIsNetworkFailure(false);
      setHealthText(`已连接 ${health.app} v${health.version}（延迟 ${latencyMs} ms）`);
      notify("服务器连通性检测成功", "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "连接服务器失败";
      setErrorMsg(msg);
      setIsNetworkFailure(true);
      notify(msg, "error");
    } finally {
      setChecking(false);
    }
  };

  const handleSyncBootstrap = async () => {
    setChecking(true);
    setHealthText(null);
    try {
      const res = await syncBootstrapServerUrl();
      setUrlInput(res.serverUrl);
      setHealthText(res.message);
      notify(res.message, res.migrated ? "success" : "info");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "拉取管理端下发地址失败";
      setErrorMsg(msg);
      notify(msg, "error");
    } finally {
      setChecking(false);
    }
  };

  const handleSendCode = async (purpose: EmailCodePurpose) => {
    setErrorMsg(null);
    setIsNetworkFailure(false);
    if (showAdvancedServer && urlInput.trim()) {
      setServerUrl(urlInput);
    }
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
      notify("验证码已发送至邮箱（10 分钟内有效，未收到请查看垃圾箱）", "success");
    } catch (err) {
      const isNet = err instanceof ApiClientError && (err.status === 0 || err.code === "NETWORK_ERROR");
      setIsNetworkFailure(isNet);
      const msg = err instanceof ApiClientError ? err.message : "发送验证码失败，请重试";
      setErrorMsg(msg);
      notify(msg, "error");
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsNetworkFailure(false);
    if (showAdvancedServer && urlInput.trim()) {
      setServerUrl(urlInput);
    }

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

    setLoading(true);
    try {
      if (mode === "login") {
        if (loginMethod === "password") {
          await login(email.trim(), password);
        } else {
          await loginWithCode(email.trim(), verificationCode.trim());
        }
        notify("欢迎回到 Honey & Starlight", "success");
      } else if (mode === "register") {
        await register({
          invite_code: inviteCode.trim(),
          email: email.trim(),
          password,
          nickname: nickname.trim(),
          verification_code: verificationCode.trim() || undefined,
        });
        notify("注册成功，已自动登录", "success");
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
      const isNet = err instanceof ApiClientError && (err.status === 0 || err.code === "NETWORK_ERROR");
      setIsNetworkFailure(isNet);
      const msg = err instanceof ApiClientError ? err.message : "操作失败，请重试";
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  const renderCodeInput = (purpose: EmailCodePurpose, required: boolean) => (
    <label className="block">
      <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-secondary)]">
        <span>邮箱验证码</span>
        {!required && (
          <span className="text-[11px] text-[var(--text-secondary)]/80">暂未强制开启（可选）</span>
        )}
      </div>
      <div className="flex gap-2">
        <div className="flex flex-1 items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
          <ShieldCheck size={15} className="text-[var(--accent-honey)]" />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            required={required}
            value={verificationCode}
            onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="6 位数字验证码"
            className="w-full bg-transparent text-sm tracking-widest text-[var(--text-primary)] outline-none placeholder:tracking-normal placeholder:text-[var(--text-secondary)]/60"
          />
        </div>
        <button
          type="button"
          disabled={sendingCode || currentCooldown > 0}
          onClick={() => void handleSendCode(purpose)}
          className="shrink-0 rounded-xl border border-[var(--accent-honey)]/50 bg-[var(--accent-honey-soft)] px-3 py-2 text-xs font-medium text-[var(--accent-honey)] transition hover:bg-[var(--accent-honey)] hover:text-[#0b1020] disabled:opacity-50"
        >
          {sendingCode ? "发送中..." : currentCooldown > 0 ? `${currentCooldown}s 后重发` : "获取验证码"}
        </button>
      </div>
    </label>
  );

  return (
    <div className="hs-ambient-canvas relative flex h-full w-full items-center justify-center overflow-auto p-6">
      <div className="hs-grain-overlay" />
      <div className="hs-glass relative z-10 w-full max-w-md rounded-3xl p-8 shadow-[var(--shadow-glass)]">
        <div className="mb-5 flex flex-col items-center text-center">
          <button
            type="button"
            onClick={handleLogoTap}
            className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-honey-soft)] text-[var(--accent-honey)] transition active:scale-95"
            aria-label="Honey & Starlight"
          >
            <Sparkles size={24} />
          </button>
          <h1 className="text-xl font-semibold tracking-wide text-[var(--text-primary)]">
            Honey &amp; Starlight
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            HACHI 专属深夜唱片馆 · 私有学习向播放器
          </p>
        </div>

        {mode === "reset" ? (
          <div className="mb-5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
            >
              <ArrowLeft size={14} /> 返回登录
            </button>
            <span className="text-xs font-semibold text-[var(--text-primary)]">重置密码</span>
          </div>
        ) : (
          <div className="mb-5 grid grid-cols-2 rounded-xl bg-[var(--bg-elevated)] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => switchMode("login")}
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
              onClick={() => switchMode("register")}
              className={`rounded-lg py-2 transition ${
                mode === "register"
                  ? "bg-[var(--accent-honey)] text-[#0b1020] shadow"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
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
              className={`rounded-lg px-3 py-1 transition ${
                loginMethod === "password"
                  ? "bg-[var(--accent-honey-soft)] font-semibold text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              密码登录
            </button>
            <span className="text-[var(--border-strong)]">|</span>
            <button
              type="button"
              onClick={() => {
                setLoginMethod("code");
                setErrorMsg(null);
              }}
              className={`rounded-lg px-3 py-1 transition ${
                loginMethod === "code"
                  ? "bg-[var(--accent-honey-soft)] font-semibold text-[var(--accent-honey)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              邮箱验证码登录
            </button>
          </div>
        )}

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

          {mode === "login" && loginMethod === "code" && renderCodeInput("login", true)}
          {mode === "register" && renderCodeInput("register", emailCodeRequiredOnRegister)}
          {mode === "reset" && renderCodeInput("reset_password", true)}

          {(mode === "register" || mode === "reset" || (mode === "login" && loginMethod === "password")) && (
            <label className="block">
              <div className="mb-1 flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>{mode === "reset" ? "新密码" : "密码"}</span>
                {mode === "login" && loginMethod === "password" && (
                  <button
                    type="button"
                    onClick={() => switchMode("reset")}
                    className="text-[11px] text-[var(--accent-star)] hover:underline"
                  >
                    忘记密码？
                  </button>
                )}
              </div>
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
          )}

          {mode === "reset" && (
            <label className="block">
              <span className="mb-1 block text-xs text-[var(--text-secondary)]">确认新密码</span>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="再次输入新密码"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/60 focus:border-[var(--accent-honey)]"
              />
            </label>
          )}

          {errorMsg && (
            <div className="space-y-1.5 rounded-xl border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 px-3 py-2 text-xs text-[var(--status-danger)]">
              <p>{errorMsg}</p>
              {isNetworkFailure && !showAdvancedServer && (
                <button
                  type="button"
                  onClick={() => setShowAdvancedServer(true)}
                  className="underline decoration-dotted underline-offset-2 opacity-90 hover:opacity-100"
                >
                  连接异常？展开手动修改服务器地址
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent-honey)] py-2.5 text-sm font-semibold text-[#0b1020] transition hover:bg-[var(--accent-honey-hover)] disabled:opacity-60"
          >
            {loading ? (
              <HoneyStarLoader size={20} />
            ) : mode === "login" ? (
              loginMethod === "code" ? (
                "验证码登录"
              ) : (
                "进入唱片馆"
              )
            ) : mode === "register" ? (
              "验证并完成注册"
            ) : (
              "确认重置密码"
            )}
          </button>
        </form>

        {showAdvancedServer && (
          <div className="mt-6 border-t border-[var(--border-subtle)] pt-4">
            <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <Globe size={13} /> 高级连接设置（应急修改服务器地址）
              </span>
              <button
                type="button"
                onClick={() => setShowAdvancedServer(false)}
                className="text-[11px] hover:text-[var(--text-primary)]"
              >
                收起
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="http://<公网IP>:8000"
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
            <div className="mt-2 flex items-center gap-2 text-[11px]">
              <button
                type="button"
                disabled={checking}
                onClick={() => void handleSyncBootstrap()}
                className="inline-flex items-center gap-1 text-[var(--accent-star)] hover:underline disabled:opacity-50"
              >
                <RefreshCw size={11} /> 拉取管理端下发地址
              </button>
              <span className="text-[var(--border-strong)]">·</span>
              <button
                type="button"
                onClick={() => {
                  resetServerUrl();
                  setHealthText(null);
                  notify("已恢复默认引导服务器地址", "info");
                }}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--accent-honey)]"
              >
                <RotateCcw size={11} /> 恢复默认
              </button>
            </div>
            {healthText && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[var(--status-success)]">
                <CheckCircle2 size={13} /> {healthText}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
