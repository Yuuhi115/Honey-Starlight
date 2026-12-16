import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { CachePolicy, MotionLevel, ThemeMode } from "@honey-starlight/shared";
import {
  clearAllCachedAudio,
  loadCachedMetaList,
  removeCachedAudio,
  syncTrayBehavior,
  type CachedAudioMeta,
} from "../lib/desktop";

const SETTINGS_KEY = "hs_player_settings_v1";

export interface PlayerSettings {
  theme: ThemeMode;
  motionLevel: MotionLevel;
  cachePolicy: CachePolicy;
  maxCacheGb: number;
  closeToTray: boolean;
  fadeInOnSwitch: boolean;
}

const DEFAULT_SETTINGS: PlayerSettings = {
  theme: "dark",
  motionLevel: "standard",
  cachePolicy: "auto",
  maxCacheGb: 5,
  closeToTray: true,
  fadeInOnSwitch: true,
};

interface SettingsContextValue {
  settings: PlayerSettings;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  cachedItems: CachedAudioMeta[];
  cachedIds: Set<string>;
  totalCacheBytes: number;
  refreshCacheList: () => void;
  removeCachedItem: (trackId: string) => Promise<void>;
  clearCache: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadSettings(): PlayerSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<PlayerSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [settings, setSettings] = useState<PlayerSettings>(loadSettings);
  const [cachedItems, setCachedItems] = useState<CachedAudioMeta[]>(loadCachedMetaList);

  const updateSettings = useCallback((patch: Partial<PlayerSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const resolved =
        settings.theme === "system"
          ? window.matchMedia("(prefers-color-scheme: dark)").matches
            ? "dark"
            : "light"
          : settings.theme;
      root.setAttribute("data-theme", resolved);
    };
    applyTheme();
    root.setAttribute("data-motion", settings.motionLevel);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [settings.theme, settings.motionLevel]);

  useEffect(() => {
    syncTrayBehavior(settings.closeToTray);
  }, [settings.closeToTray]);

  const refreshCacheList = useCallback(() => {
    setCachedItems(loadCachedMetaList());
  }, []);

  const removeCachedItem = useCallback(async (trackId: string) => {
    await removeCachedAudio(trackId, true);
    setCachedItems(loadCachedMetaList());
  }, []);

  const clearCache = useCallback(async () => {
    await clearAllCachedAudio();
    setCachedItems([]);
  }, []);

  const cachedIds = new Set(cachedItems.map((i) => i.trackId));
  const totalCacheBytes = cachedItems.reduce((sum, item) => sum + item.sizeBytes, 0);

  return (
    <SettingsContext.Provider
      value={{
        settings,
        updateSettings,
        cachedItems,
        cachedIds,
        totalCacheBytes,
        refreshCacheList,
        removeCachedItem,
        clearCache,
      }}
    >
      {children}
    </SettingsContext.Provider>
  );
};

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}
