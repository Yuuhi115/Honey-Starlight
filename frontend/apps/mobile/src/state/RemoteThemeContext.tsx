import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { ClientThemeConfig } from "@honey-starlight/shared";
import { nativeSetStatusBarStyle } from "../lib/mobileBridge";
import { useAuth } from "./AuthContext";
import { useSettings } from "./SettingsContext";

const CACHE_KEY = "hs_mobile_remote_theme_v1";

const DEFAULT_THEME: ClientThemeConfig = {
  app_name: "Honey & Starlight",
  hero_title: "Midnight Singing Stream",
  hero_subtitle: "在晨光蜂蜜与深夜星光旋律里慢慢听歌。支持锁屏后台播放与离线缓存。",
  hero_image_url: null,
  hero_overlay_color: "cream",
  hero_overlay_opacity: 0.35,
  backdrop_image_dark_url: null,
  backdrop_image_light_url: null,
  backdrop_blur_px: 18,
  backdrop_opacity: 0.28,
  accent_honey_dark: "#F5B041",
  accent_honey_light: "#D48817",
  client_server_url: null,
  updated_at: null,
};

interface RemoteThemeContextValue {
  themeConfig: ClientThemeConfig;
  resolvedMode: "dark" | "light";
  refreshRemoteTheme: () => Promise<void>;
}

const RemoteThemeContext = createContext<RemoteThemeContextValue | null>(null);

function loadCachedTheme(): ClientThemeConfig {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return DEFAULT_THEME;
    return { ...DEFAULT_THEME, ...(JSON.parse(raw) as Partial<ClientThemeConfig>) };
  } catch {
    return DEFAULT_THEME;
  }
}

function hexToRgba(hex: string, alpha: number): string | null {
  const m = hex.trim().match(/^#([0-9a-fA-F]{6})$/);
  if (!m) return null;
  const int = parseInt(m[1], 16);
  return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${alpha})`;
}

export const RemoteThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { api, isAuthenticated } = useAuth();
  const { settings } = useSettings();
  const [themeConfig, setThemeConfig] = useState<ClientThemeConfig>(loadCachedTheme);
  const [resolvedMode, setResolvedMode] = useState<"dark" | "light">("light");

  useEffect(() => {
    const compute = () => {
      const mode: "dark" | "light" =
        settings.theme === "system"
          ? window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light"
          : settings.theme;
      setResolvedMode(mode);
      void nativeSetStatusBarStyle(mode === "light");
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        meta.setAttribute("content", mode === "light" ? "#F7F2E7" : "#0B1020");
      }
    };
    compute();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", compute);
    return () => media.removeEventListener("change", compute);
  }, [settings.theme]);

  const refreshRemoteTheme = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const data = await api.get<ClientThemeConfig>("/api/v1/config/client-theme");
      setThemeConfig(data);
      localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {
      // Keep cached theme silently
    }
  }, [api, isAuthenticated]);

  useEffect(() => {
    void refreshRemoteTheme();
  }, [refreshRemoteTheme]);

  useEffect(() => {
    const root = document.documentElement;
    const accent =
      resolvedMode === "dark" ? themeConfig.accent_honey_dark : themeConfig.accent_honey_light;
    if (/^#[0-9a-fA-F]{6}$/.test(accent)) {
      root.style.setProperty("--accent-honey", accent);
      const soft = hexToRgba(accent, resolvedMode === "dark" ? 0.18 : 0.14);
      if (soft) root.style.setProperty("--accent-honey-soft", soft);
    }
    return () => {
      root.style.removeProperty("--accent-honey");
      root.style.removeProperty("--accent-honey-soft");
    };
  }, [resolvedMode, themeConfig.accent_honey_dark, themeConfig.accent_honey_light]);

  return (
    <RemoteThemeContext.Provider value={{ themeConfig, resolvedMode, refreshRemoteTheme }}>
      {children}
    </RemoteThemeContext.Provider>
  );
};

export function useRemoteTheme(): RemoteThemeContextValue {
  const ctx = useContext(RemoteThemeContext);
  if (!ctx) throw new Error("useRemoteTheme must be used within RemoteThemeProvider");
  return ctx;
}
