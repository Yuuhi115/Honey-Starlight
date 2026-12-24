import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { CachePolicy, MotionLevel, ThemeMode } from "@honey-starlight/shared";

export type LyricFontSize = "sm" | "md" | "lg";

export interface MobileSettings {
  theme: ThemeMode;
  motion: MotionLevel;
  cachePolicy: CachePolicy;
  cacheLimitGb: number;
  showTranslation: boolean;
  showRomaji: boolean;
  lyricFontSize: LyricFontSize;
}

const SETTINGS_KEY = "hs_mobile_settings_v1";

// Mobile defaults to Light (HACHI Honey Cream gradient) per user specification
const DEFAULT_SETTINGS: MobileSettings = {
  theme: "light",
  motion: "standard",
  cachePolicy: "auto",
  cacheLimitGb: 3,
  showTranslation: true,
  showRomaji: false,
  lyricFontSize: "md",
};

interface SettingsContextValue {
  settings: MobileSettings;
  updateSettings: (patch: Partial<MobileSettings>) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadSettings(): MobileSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<MobileSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<MobileSettings>(loadSettings);

  const updateSettings = useCallback((patch: Partial<MobileSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const resolved =
        settings.theme === "system"
          ? window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light"
          : settings.theme;
      root.setAttribute("data-theme", resolved);
      root.setAttribute("data-motion", settings.motion);
    };
    apply();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.theme, settings.motion]);

  return (
    <SettingsContext.Provider value={{ settings, updateSettings }}>
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}
