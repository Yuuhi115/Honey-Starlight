import React, { useEffect, useState } from "react";
import type { AssetUploadKind, AssetUploadResponse, ClientThemeConfig } from "@honey-starlight/shared";
import { ImagePlus, Moon, Palette, RotateCcw, Save, Sun, Trash2 } from "lucide-react";
import { useAdminAuth } from "../state/AdminAuthContext";
import { useToast } from "../state/ToastContext";

const DEFAULT_CONFIG: ClientThemeConfig = {
  app_name: "Honey & Starlight",
  hero_title: "Midnight Singing Stream",
  hero_subtitle: "在深夜星光与蜂蜜旋律里慢慢听歌",
  hero_image_url: null,
  hero_overlay_color: "dark",
  hero_overlay_opacity: 0.45,
  backdrop_image_dark_url: null,
  backdrop_image_light_url: null,
  backdrop_blur_px: 18,
  backdrop_opacity: 0.35,
  accent_honey_dark: "#F5B041",
  accent_honey_light: "#D48817",
  updated_at: null,
};

export const ThemeConfigPage: React.FC = () => {
  const { api } = useAdminAuth();
  const { notify } = useToast();
  const [cfg, setCfg] = useState<ClientThemeConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"dark" | "light">("dark");

  useEffect(() => {
    void (async () => {
      try {
        const data = await api.get<ClientThemeConfig>("/api/v1/config/client-theme");
        setCfg(data);
      } catch (err) {
        notify(err instanceof Error ? err.message : "加载外观配置失败", "error");
      } finally {
        setLoading(false);
      }
    })();
  }, [api, notify]);

  const handleUpload = async (
    kind: Extract<AssetUploadKind, "hero" | "backdrop_dark" | "backdrop_light">,
    file: File | undefined
  ) => {
    if (!file) return;
    setUploading(kind);
    try {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      const res = await api.post<AssetUploadResponse>("/api/v1/admin/assets/upload", fd);
      setCfg((prev) => ({
        ...prev,
        hero_image_url: kind === "hero" ? res.asset_url : prev.hero_image_url,
        backdrop_image_dark_url: kind === "backdrop_dark" ? res.asset_url : prev.backdrop_image_dark_url,
        backdrop_image_light_url: kind === "backdrop_light" ? res.asset_url : prev.backdrop_image_light_url,
      }));
      notify("图片上传并优化为 WebP 完成，点击「发布生效」同步至用户端", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "图片上传失败", "error");
    } finally {
      setUploading(null);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await api.put<ClientThemeConfig>("/api/v1/admin/config/client-theme", {
        app_name: cfg.app_name.trim() || "Honey & Starlight",
        hero_title: cfg.hero_title.trim(),
        hero_subtitle: cfg.hero_subtitle.trim(),
        hero_image_url: cfg.hero_image_url,
        hero_overlay_color: cfg.hero_overlay_color,
        hero_overlay_opacity: cfg.hero_overlay_opacity,
        backdrop_image_dark_url: cfg.backdrop_image_dark_url,
        backdrop_image_light_url: cfg.backdrop_image_light_url,
        backdrop_blur_px: cfg.backdrop_blur_px,
        backdrop_opacity: cfg.backdrop_opacity,
        accent_honey_dark: cfg.accent_honey_dark,
        accent_honey_light: cfg.accent_honey_light,
      });
      setCfg(saved);
      notify("客户端外观配置已发布，用户端刷新或重启后生效", "success");
    } catch (err) {
      notify(err instanceof Error ? err.message : "保存外观配置失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const activeBackdrop =
    previewMode === "dark"
      ? api.resolveAssetUrl(cfg.backdrop_image_dark_url)
      : api.resolveAssetUrl(cfg.backdrop_image_light_url);
  const heroResolved = api.resolveAssetUrl(cfg.hero_image_url);
  const previewAccent = previewMode === "dark" ? cfg.accent_honey_dark : cfg.accent_honey_light;

  if (loading) {
    return <div className="py-12 text-center text-sm text-[var(--text-secondary)]">正在读取外观配置...</div>;
  }

  const ImageSlot = ({
    label,
    hint,
    url,
    kind,
    onClear,
  }: {
    label: string;
    hint: string;
    url: string | null;
    kind: "hero" | "backdrop_dark" | "backdrop_light";
    onClear: () => void;
  }) => {
    const resolved = api.resolveAssetUrl(url);
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-[var(--text-primary)]">{label}</p>
            <p className="text-[10px] text-[var(--text-secondary)]">{hint}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <label className="flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--accent-honey)] px-2.5 py-1 text-[11px] font-semibold text-[#120d05]">
              <ImagePlus size={12} /> {uploading === kind ? "上传中..." : "上传"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                disabled={uploading !== null}
                onChange={(e) => {
                  void handleUpload(kind, e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {url && (
              <button type="button" onClick={onClear} className="rounded-lg border border-[var(--status-danger)]/40 p-1 text-[var(--status-danger)]" title="清空恢复默认">
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
        <div className="h-24 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[#0b1020]">
          {resolved ? (
            <img src={resolved} alt={label} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-[11px] text-[var(--text-secondary)]">
              当前使用默认渐变背景
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-bold text-[var(--text-primary)]">
            <Palette size={18} className="text-[var(--accent-honey)]" /> 客户端外观配置
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            支持分别上传深色 / 浅色全局背景图、首页 Hero 主视觉与主题强调色，远程推送到所有用户端
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setCfg(DEFAULT_CONFIG)} className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <RotateCcw size={13} /> 还原默认表单
          </button>
          <button type="button" disabled={saving} onClick={() => void handleSave()} className="flex items-center gap-1.5 rounded-xl bg-[var(--accent-honey)] px-4 py-2 text-xs font-semibold text-[#120d05] disabled:opacity-50">
            <Save size={14} /> {saving ? "发布中..." : "发布生效"}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <div className="hs-glass space-y-4 rounded-2xl p-5 xl:col-span-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">应用名称</label>
              <input value={cfg.app_name} onChange={(e) => setCfg({ ...cfg, app_name: e.target.value })} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">首页 Hero 主标题</label>
              <input value={cfg.hero_title} onChange={(e) => setCfg({ ...cfg, hero_title: e.target.value })} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">首页 Hero 副标题</label>
            <input value={cfg.hero_subtitle} onChange={(e) => setCfg({ ...cfg, hero_subtitle: e.target.value })} className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-honey)]" />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <ImageSlot label="深色模式全局背景" hint="建议 1920×1080 暗调图" url={cfg.backdrop_image_dark_url} kind="backdrop_dark" onClear={() => setCfg({ ...cfg, backdrop_image_dark_url: null })} />
            <ImageSlot label="浅色模式全局背景" hint="建议 1920×1080 柔和亮调图" url={cfg.backdrop_image_light_url} kind="backdrop_light" onClear={() => setCfg({ ...cfg, backdrop_image_light_url: null })} />
            <ImageSlot label="首页 Hero 主视觉图" hint="建议横幅比例 16:7" url={cfg.hero_image_url} kind="hero" onClear={() => setCfg({ ...cfg, hero_image_url: null })} />
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3.5 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-xs text-[var(--text-secondary)]">Hero 遮罩色调</span>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setCfg({ ...cfg, hero_overlay_color: "dark" })}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition ${
                    cfg.hero_overlay_color === "dark"
                      ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border border-white/30 bg-[#0B1020]" />
                  深黑遮罩
                </button>
                <button
                  type="button"
                  onClick={() => setCfg({ ...cfg, hero_overlay_color: "cream" })}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition ${
                    cfg.hero_overlay_color === "cream"
                      ? "border-[var(--accent-honey)] bg-[var(--accent-honey-soft)] text-[var(--accent-honey)]"
                      : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                  }`}
                >
                  <span className="h-3 w-3 rounded-full border border-black/20 bg-[#FAF6EF]" />
                  米白遮罩
                </button>
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                <span>Hero 遮罩透明度（0% 为原图）</span>
                <span className="font-mono text-[var(--accent-honey)]">
                  {Math.round((cfg.hero_overlay_opacity ?? 0.45) * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={cfg.hero_overlay_opacity ?? 0.45}
                onChange={(e) => setCfg({ ...cfg, hero_overlay_opacity: Number(e.target.value) })}
                className="w-full accent-[var(--accent-honey)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                <span>全局背景模糊度</span>
                <span className="font-mono text-[var(--accent-honey)]">{cfg.backdrop_blur_px} px</span>
              </div>
              <input type="range" min={0} max={40} step={1} value={cfg.backdrop_blur_px} onChange={(e) => setCfg({ ...cfg, backdrop_blur_px: Number(e.target.value) })} className="w-full accent-[var(--accent-honey)]" />
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-[var(--text-secondary)]">
                <span>全局背景可见不透明度</span>
                <span className="font-mono text-[var(--accent-honey)]">{Math.round(cfg.backdrop_opacity * 100)}%</span>
              </div>
              <input type="range" min={0} max={0.9} step={0.05} value={cfg.backdrop_opacity} onChange={(e) => setCfg({ ...cfg, backdrop_opacity: Number(e.target.value) })} className="w-full accent-[var(--accent-honey)]" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">深色模式蜂蜜金强调色</span>
              <span className="flex items-center gap-2 font-mono text-[var(--text-primary)]">
                {cfg.accent_honey_dark}
                <input type="color" value={cfg.accent_honey_dark} onChange={(e) => setCfg({ ...cfg, accent_honey_dark: e.target.value })} className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent" />
              </span>
            </label>
            <label className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-xs">
              <span className="text-[var(--text-secondary)]">浅色模式蜂蜜金强调色</span>
              <span className="flex items-center gap-2 font-mono text-[var(--text-primary)]">
                {cfg.accent_honey_light}
                <input type="color" value={cfg.accent_honey_light} onChange={(e) => setCfg({ ...cfg, accent_honey_light: e.target.value })} className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent" />
              </span>
            </label>
          </div>
        </div>

        <div className="hs-glass flex flex-col rounded-2xl p-5 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-primary)]">用户端实时预览</span>
            <div className="flex rounded-lg border border-[var(--border-subtle)] p-0.5 text-[11px]">
              <button type="button" onClick={() => setPreviewMode("dark")} className={`flex items-center gap-1 rounded px-2 py-1 ${previewMode === "dark" ? "bg-[var(--accent-honey)] text-[#120d05]" : "text-[var(--text-secondary)]"}`}>
                <Moon size={11} /> 深色
              </button>
              <button type="button" onClick={() => setPreviewMode("light")} className={`flex items-center gap-1 rounded px-2 py-1 ${previewMode === "light" ? "bg-[var(--accent-honey)] text-[#120d05]" : "text-[var(--text-secondary)]"}`}>
                <Sun size={11} /> 浅色
              </button>
            </div>
          </div>

          <div
            className="relative flex-1 overflow-hidden rounded-xl border p-4"
            style={{
              minHeight: 320,
              backgroundColor: previewMode === "dark" ? "#0B1020" : "#FAF6EF",
              color: previewMode === "dark" ? "#F3F5FA" : "#1E2235",
              borderColor: previewMode === "dark" ? "rgba(255,255,255,0.1)" : "rgba(30,34,53,0.12)",
            }}
          >
            {activeBackdrop && (
              <div
                className="pointer-events-none absolute inset-0 bg-cover bg-center"
                style={{
                  backgroundImage: `url(${activeBackdrop})`,
                  opacity: cfg.backdrop_opacity,
                  filter: `blur(${cfg.backdrop_blur_px}px)`,
                  transform: "scale(1.08)",
                }}
              />
            )}
            <div className="relative z-10 space-y-3">
              <p className="text-xs font-bold" style={{ color: previewAccent }}>{cfg.app_name}</p>
              {(() => {
                const ovOpacity = Math.max(0, Math.min(0.9, cfg.hero_overlay_opacity ?? 0.45));
                const isCream = Boolean(heroResolved) && cfg.hero_overlay_color === "cream";
                const darkText = isCream && ovOpacity >= 0.35;
                const rgb = isCream ? "250, 246, 239" : "11, 16, 32";
                const ovGrad = `linear-gradient(90deg, rgba(${rgb}, ${ovOpacity}) 0%, rgba(${rgb}, ${(ovOpacity * 0.72).toFixed(3)}) 52%, rgba(${rgb}, ${(ovOpacity * 0.28).toFixed(3)}) 100%)`;
                return (
                  <div
                    className="relative overflow-hidden rounded-xl p-4"
                    style={{
                      minHeight: 150,
                      backgroundColor: previewMode === "dark" ? "rgba(18,26,47,0.72)" : "rgba(255,255,255,0.76)",
                      border: `1px solid ${previewMode === "dark" ? "rgba(255,255,255,0.08)" : "rgba(30,34,53,0.08)"}`,
                    }}
                  >
                    {heroResolved && (
                      <>
                        <img src={heroResolved} alt="Hero" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
                        {ovOpacity > 0 && (
                          <div className="pointer-events-none absolute inset-0" style={{ background: ovGrad }} />
                        )}
                      </>
                    )}
                    <div className="relative z-10" style={{ color: heroResolved ? (darkText ? "#1E2235" : "#F4F6FB") : undefined }}>
                      <p className="text-base font-bold">{cfg.hero_title}</p>
                      <p className="mt-1 text-xs opacity-85">{cfg.hero_subtitle}</p>
                      <span className="mt-3 inline-block rounded-full px-3 py-1 text-[10px] font-semibold" style={{ backgroundColor: previewAccent, color: "#120d05" }}>
                        随机播放全部
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
