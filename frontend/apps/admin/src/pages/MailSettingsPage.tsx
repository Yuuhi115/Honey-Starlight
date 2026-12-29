import React, { useEffect, useState } from "react";
import {
  HoneyStarLoader,
  type SmtpConfigResponse,
  type SmtpSecurityMode,
  type SmtpTestResponse,
} from "@honey-starlight/shared";
import {
  CheckCircle2,
  KeyRound,
  Mail,
  Save,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

interface SmtpPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  security: SmtpSecurityMode;
  hint: string;
}

const SMTP_PRESETS: SmtpPreset[] = [
  {
    id: "163",
    label: "163 邮箱（推荐 SSL 465）",
    host: "smtp.163.com",
    port: 465,
    security: "ssl",
    hint: "请在 163 网页版邮箱「设置 → POP3/SMTP/IMAP」开启 SMTP 服务并粘贴客户端授权码（非邮箱登录密码）。",
  },
  {
    id: "qq",
    label: "QQ 邮箱（SSL 465）",
    host: "smtp.qq.com",
    port: 465,
    security: "ssl",
    hint: "请在 QQ 邮箱「设置 → 账户」开启 POP3/SMTP 服务并粘贴 16 位授权码。",
  },
  {
    id: "custom",
    label: "自定义 SMTP",
    host: "",
    port: 465,
    security: "ssl",
    hint: "阿里云 ECS 默认封禁 25 端口，请优先使用 465（SSL）或 587（STARTTLS）加密端口。",
  },
];

export const MailSettingsPage: React.FC = () => {
  const { api, user } = useAdminAuth();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [clearingPwd, setClearingPwd] = useState(false);

  const [config, setConfig] = useState<SmtpConfigResponse | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState("smtp.163.com");
  const [port, setPort] = useState(465);
  const [security, setSecurity] = useState<SmtpSecurityMode>("ssl");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fromName, setFromName] = useState("Honey & Starlight");
  const [fromEmail, setFromEmail] = useState("");

  const [testToEmail, setTestToEmail] = useState(user?.email ?? "");
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const hydrate = (data: SmtpConfigResponse) => {
    setConfig(data);
    setEnabled(data.enabled);
    setHost(data.host || "smtp.163.com");
    setPort(data.port || 465);
    setSecurity(data.security || "ssl");
    setUsername(data.username ?? "");
    setPassword("");
    setFromName(data.from_name || "Honey & Starlight");
    setFromEmail(data.from_email ?? "");
  };

  const loadConfig = async () => {
    setLoading(true);
    try {
      const data = await api.get<SmtpConfigResponse>("/api/v1/admin/config/smtp");
      hydrate(data);
    } catch (err) {
      notify(err instanceof Error ? err.message : "加载邮件服务配置失败", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const applyPreset = (preset: SmtpPreset) => {
    if (preset.host) setHost(preset.host);
    setPort(preset.port);
    setSecurity(preset.security);
    notify(`已应用预设：${preset.label}`, "info");
  };

  const canEnable = Boolean(
    host.trim() && port > 0 && username.trim() && (password.trim() || config?.has_password)
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enabled && !canEnable) {
      notify("请先填写完整 SMTP 服务器、发信账号和授权码后再开启服务", "error");
      return;
    }
    setSaving(true);
    setTestFeedback(null);
    try {
      const updated = await api.put<SmtpConfigResponse>("/api/v1/admin/config/smtp", {
        enabled,
        host: host.trim(),
        port: Number(port),
        security,
        username: username.trim() || null,
        password: password.trim() ? password.trim() : undefined,
        from_name: fromName.trim() || "Honey & Starlight",
        from_email: fromEmail.trim() || null,
      });
      hydrate(updated);
      notify(
        updated.enabled
          ? "SMTP 配置已保存，邮箱验证码服务已生效"
          : "SMTP 配置已保存（当前未启用验证码拦截）",
        "success"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存 SMTP 配置失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleClearPassword = async () => {
    setClearingPwd(true);
    setTestFeedback(null);
    try {
      const updated = await api.put<SmtpConfigResponse>("/api/v1/admin/config/smtp", {
        clear_password: true,
      });
      hydrate(updated);
      notify("已清空已存授权码，并自动关闭邮件验证码服务", "info");
    } catch (err) {
      notify(err instanceof Error ? err.message : "清空授权码失败", "error");
    } finally {
      setClearingPwd(false);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testToEmail.trim()) {
      notify("请输入测试收件邮箱", "error");
      return;
    }
    setTesting(true);
    setTestFeedback(null);
    try {
      const res = await api.post<SmtpTestResponse>("/api/v1/admin/config/smtp/test", {
        to_email: testToEmail.trim(),
      });
      setTestFeedback({ ok: res.ok, message: res.message });
      notify(res.message, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "测试邮件发送失败";
      setTestFeedback({ ok: false, message: msg });
      notify(msg, "error");
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16">
        <HoneyStarLoader label="正在加载发信邮箱配置..." />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--text-primary)]">邮件服务（SMTP）</h1>
          <p className="mt-1 text-[var(--text-secondary)]">
            配置发信邮箱后，PC 与 Android 用户端可开启注册邮箱验证、验证码免密登录与忘记密码重置。
          </p>
        </div>
        <div
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium ${
            config?.enabled && config?.is_ready
              ? "bg-[var(--status-success)]/15 text-[var(--status-success)]"
              : "bg-[var(--bg-elevated)] text-[var(--text-secondary)]"
          }`}
        >
          {config?.enabled && config?.is_ready ? (
            <>
              <ShieldCheck size={14} /> 邮箱验证码服务已启用
            </>
          ) : (
            <>
              <ShieldAlert size={14} /> 暂未启用（老方式注册兼容）
            </>
          )}
        </div>
      </div>

      <form onSubmit={handleSave} className="hs-glass space-y-5 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">
              启用邮箱验证码服务
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              开启后：新用户注册必须通过邮箱验证码校验，同时启用「验证码登录」与「忘记密码」；管理员登录不受影响。
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent-honey)]"
            />
            <span className="font-medium text-[var(--text-primary)]">
              {enabled ? "已开启" : "已关闭"}
            </span>
          </label>
        </div>

        <div>
          <span className="mb-2 flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
            <Sparkles size={13} className="text-[var(--accent-honey)]" /> 快捷预设
          </span>
          <div className="flex flex-wrap gap-2">
            {SMTP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)] transition hover:border-[var(--accent-honey)] hover:text-[var(--accent-honey)]"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
            提示：阿里云默认封禁 25 端口，163 邮箱请使用 <code className="text-[var(--accent-honey)]">smtp.163.com</code> + 端口 <code className="text-[var(--accent-honey)]">465</code> + <code className="text-[var(--accent-honey)]">SSL</code>，密码栏填写 163 开通 SMTP 后生成的授权码。
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className="md:col-span-1">
            <span className="mb-1 block text-[var(--text-secondary)]">SMTP 服务器（Host）</span>
            <input
              required
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="smtp.163.com"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">端口（Port）</span>
            <input
              type="number"
              required
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">加密方式</span>
            <select
              value={security}
              onChange={(e) => setSecurity(e.target.value as SmtpSecurityMode)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            >
              <option value="ssl">SSL / TLS（推荐 465）</option>
              <option value="starttls">STARTTLS（推荐 587）</option>
              <option value="none">无加密（不推荐）</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">
              发信邮箱账号（Username）
            </span>
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <Mail size={14} className="text-[var(--text-secondary)]" />
              <input
                type="email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="your_sender@163.com"
                className="w-full bg-transparent text-[var(--text-primary)] outline-none"
              />
            </div>
          </label>

          <label>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[var(--text-secondary)]">SMTP 授权码（Password）</span>
              {config?.has_password && (
                <span className="inline-flex items-center gap-1 text-[10px] text-[var(--status-success)]">
                  <CheckCircle2 size={11} /> 已加密保存
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2">
              <KeyRound size={14} className="text-[var(--accent-honey)]" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  config?.has_password
                    ? "已安全保存，留空保持不变；输入新值将覆盖"
                    : "粘贴 163 邮箱 SMTP 授权码"
                }
                className="w-full bg-transparent text-[var(--text-primary)] outline-none"
              />
            </div>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">发件人显示名</span>
            <input
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Honey & Starlight"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>
          <label>
            <span className="mb-1 block text-[var(--text-secondary)]">
              发件人邮箱（可选，留空自动使用发信账号）
            </span>
            <input
              type="email"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="163 邮箱建议留空或与发信账号保持完全一致"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center gap-3">
            {config?.has_password && (
              <button
                type="button"
                disabled={clearingPwd}
                onClick={() => void handleClearPassword()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--status-danger)]/40 px-3 py-2 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/10 disabled:opacity-50"
              >
                <Trash2 size={13} /> {clearingPwd ? "清空中..." : "清空已存授权码"}
              </button>
            )}
            {config?.updated_at && (
              <span className="text-[11px] text-[var(--text-secondary)]">
                上次更新：{new Date(config.updated_at).toLocaleString()}
              </span>
            )}
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-5 py-2 font-semibold text-[#0b1020] hover:bg-[var(--accent-honey-hover)] disabled:opacity-50"
          >
            <Save size={14} /> {saving ? "保存中..." : "保存配置"}
          </button>
        </div>
      </form>

      <section className="hs-glass space-y-3 rounded-2xl p-5">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
          <Send size={15} className="text-[var(--accent-star)]" /> 发送测试邮件
        </h2>
        <p className="text-[11px] text-[var(--text-secondary)]">
          建议先点击上方「保存配置」，再用已保存的配置向你的常用邮箱发一封测试信，确认阿里云服务器到 163 SMTP 链路畅通后再开启开关。
        </p>
        <form onSubmit={handleSendTest} className="flex flex-wrap gap-3">
          <input
            type="email"
            required
            value={testToEmail}
            onChange={(e) => setTestToEmail(e.target.value)}
            placeholder="输入接收测试邮件的邮箱地址"
            className="min-w-[260px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[var(--text-primary)] outline-none focus:border-[var(--accent-star)]"
          />
          <button
            type="submit"
            disabled={testing || !config?.is_ready}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-star)]/50 bg-[var(--accent-star)]/15 px-4 py-2 font-semibold text-[var(--accent-star)] hover:bg-[var(--accent-star)]/25 disabled:opacity-50"
          >
            <Send size={13} /> {testing ? "正在发送..." : "发送测试邮件"}
          </button>
        </form>
        {!config?.is_ready && (
          <p className="text-[11px] text-[var(--text-secondary)]">
            请先保存完整的 SMTP 服务器、发信邮箱与授权码后再执行测试发信。
          </p>
        )}
        {testFeedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              testFeedback.ok
                ? "border-[var(--status-success)]/40 bg-[var(--status-success)]/10 text-[var(--status-success)]"
                : "border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 text-[var(--status-danger)]"
            }`}
          >
            {testFeedback.message}
          </div>
        )}
      </section>
    </div>
  );
};
