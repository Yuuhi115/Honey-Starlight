import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiClient,
  normalizeBaseUrl,
  type AuthResponse,
  type EmailCodePurpose,
  type EmailCodeSendResponse,
  type RefreshResponse,
  type UserProfile,
} from "@honey-starlight/shared";
import { isTauriMobile, nativeHttpFetch, setNativeAuthContext } from "../lib/mobileBridge";

const STORAGE_KEY = "hs_mobile_auth_v1";
const SERVER_URL_KEY = "hs_mobile_server_url_v1";
const RAW_ENV_SERVER_URL = (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined) ?? "";
export const DEFAULT_BOOTSTRAP_SERVER_URL = normalizeBaseUrl(
  RAW_ENV_SERVER_URL.trim() || "http://127.0.0.1:8000"
);

export interface BootstrapSyncResult {
  migrated: boolean;
  serverUrl: string;
  remoteServerUrl: string | null;
  message: string;
}

interface PersistedAuth {
  user: UserProfile | null;
  accessToken: string | null;
  refreshToken: string | null;
  mediaTicket: string | null;
}

interface AuthContextValue {
  api: ApiClient;
  serverUrl: string;
  defaultServerUrl: string;
  setServerUrl: (url: string) => void;
  resetServerUrl: () => void;
  syncBootstrapServerUrl: () => Promise<BootstrapSyncResult>;
  user: UserProfile | null;
  isAuthenticated: boolean;
  isOffline: boolean;
  emailVerificationEnabled: boolean | null;
  login: (email: string, password: string) => Promise<void>;
  loginWithCode: (email: string, verificationCode: string) => Promise<void>;
  sendEmailCode: (payload: {
    email: string;
    purpose: EmailCodePurpose;
    invite_code?: string;
  }) => Promise<EmailCodeSendResponse>;
  resetPassword: (payload: {
    email: string;
    verification_code: string;
    new_password: string;
  }) => Promise<void>;
  register: (payload: {
    invite_code: string;
    email: string;
    password: string;
    nickname: string;
    verification_code?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadPersistedAuth(): PersistedAuth {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { user: null, accessToken: null, refreshToken: null, mediaTicket: null };
    return JSON.parse(raw) as PersistedAuth;
  } catch {
    return { user: null, accessToken: null, refreshToken: null, mediaTicket: null };
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [serverUrl, setServerUrlState] = useState<string>(() => {
    const saved = localStorage.getItem(SERVER_URL_KEY);
    return saved ? normalizeBaseUrl(saved) : DEFAULT_BOOTSTRAP_SERVER_URL;
  });
  const initial = useMemo(() => loadPersistedAuth(), []);
  const [user, setUser] = useState<UserProfile | null>(initial.user);
  const [tokens, setTokens] = useState({
    accessToken: initial.accessToken,
    refreshToken: initial.refreshToken,
    mediaTicket: initial.mediaTicket,
  });
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [emailVerificationEnabled, setEmailVerificationEnabled] = useState<boolean | null>(null);

  const serverUrlRef = useRef(serverUrl);
  serverUrlRef.current = serverUrl;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const userRef = useRef(user);
  userRef.current = user;

  // Keep Kotlin Media3 background service synced with latest auth credentials
  useEffect(() => {
    void setNativeAuthContext(
      serverUrl,
      tokens.accessToken ?? "",
      tokens.mediaTicket ?? ""
    );
  }, [serverUrl, tokens.accessToken, tokens.mediaTicket]);

  const persist = useCallback((nextUser: UserProfile | null, nextTokens: typeof tokens) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ user: nextUser, ...nextTokens }));
  }, []);

  const clearSession = useCallback(() => {
    const empty = { accessToken: null, refreshToken: null, mediaTicket: null };
    tokensRef.current = empty;
    setUser(null);
    setTokens(empty);
    persist(null, empty);
  }, [persist]);

  const setServerUrl = useCallback((url: string) => {
    const normalized = normalizeBaseUrl(url);
    serverUrlRef.current = normalized;
    setServerUrlState(normalized);
    localStorage.setItem(SERVER_URL_KEY, normalized);
  }, []);

  const resetServerUrl = useCallback(() => {
    serverUrlRef.current = DEFAULT_BOOTSTRAP_SERVER_URL;
    setServerUrlState(DEFAULT_BOOTSTRAP_SERVER_URL);
    localStorage.removeItem(SERVER_URL_KEY);
  }, []);

  const api = useMemo(
    () =>
      new ApiClient({
        getBaseUrl: () => serverUrlRef.current,
        getTokens: () => tokensRef.current,
        onTokensRefreshed: (res: RefreshResponse) => {
          const next = {
            accessToken: res.access_token,
            refreshToken: res.refresh_token,
            mediaTicket: res.media_ticket,
          };
          tokensRef.current = next;
          setTokens(next);
          persist(userRef.current, next);
        },
        onAuthFailure: () => {
          clearSession();
        },
        fetchImpl: isTauriMobile()
          ? (input, init) => {
              if (init?.body instanceof FormData) {
                return fetch(input, init);
              }
              return nativeHttpFetch(input, init);
            }
          : undefined,
      }),
    [clearSession, persist]
  );

  useEffect(() => {
    let timer: number | null = null;
    const probeServerReachability = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void api
          .checkHealth()
          .then(() => setIsOffline(false))
          .catch(() => {
            // Only mark offline if navigator also believes offline; transient VPN switch won't lock UI
            if (!navigator.onLine) setIsOffline(true);
          });
      }, 350);
    };

    const onOnline = () => {
      setIsOffline(false);
      probeServerReachability();
    };
    const onOffline = () => {
      // Do not permanently lock offline on VPN toggle — verify with health probe
      probeServerReachability();
    };
    const onNativeNetworkChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ online?: boolean }>).detail;
      if (detail?.online) {
        setIsOffline(false);
      }
      probeServerReachability();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        probeServerReachability();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("hs-network-changed", onNativeNetworkChanged);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("hs-network-changed", onNativeNetworkChanged);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [api]);

  const applyAuthResponse = useCallback(
    (res: AuthResponse) => {
      const nextTokens = {
        accessToken: res.access_token,
        refreshToken: res.refresh_token,
        mediaTicket: res.media_ticket,
      };
      tokensRef.current = nextTokens;
      setUser(res.user);
      setTokens(nextTokens);
      persist(res.user, nextTokens);
    },
    [persist]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<AuthResponse>("/api/v1/auth/login", { email, password }, true);
      applyAuthResponse(res);
    },
    [api, applyAuthResponse]
  );

  const loginWithCode = useCallback(
    async (email: string, verificationCode: string) => {
      const res = await api.post<AuthResponse>(
        "/api/v1/auth/login-code",
        { email, verification_code: verificationCode },
        true
      );
      applyAuthResponse(res);
    },
    [api, applyAuthResponse]
  );

  const sendEmailCode = useCallback(
    async (payload: { email: string; purpose: EmailCodePurpose; invite_code?: string }) => {
      const body: Record<string, string> = {
        email: payload.email,
        purpose: payload.purpose,
      };
      if (payload.invite_code) {
        body.invite_code = payload.invite_code;
      }
      return api.post<EmailCodeSendResponse>("/api/v1/auth/email-code/send", body, true);
    },
    [api]
  );

  const resetPassword = useCallback(
    async (payload: { email: string; verification_code: string; new_password: string }) => {
      await api.post<void>("/api/v1/auth/password/reset", payload, true);
    },
    [api]
  );

  const register = useCallback(
    async (payload: {
      invite_code: string;
      email: string;
      password: string;
      nickname: string;
      verification_code?: string;
    }) => {
      const body: Record<string, string> = {
        invite_code: payload.invite_code,
        email: payload.email,
        password: payload.password,
        nickname: payload.nickname,
      };
      if (payload.verification_code?.trim()) {
        body.verification_code = payload.verification_code.trim();
      }
      const res = await api.post<AuthResponse>("/api/v1/auth/register", body, true);
      applyAuthResponse(res);
    },
    [api, applyAuthResponse]
  );

  const logout = useCallback(async () => {
    try {
      if (tokensRef.current.refreshToken) {
        await api.post("/api/v1/auth/logout", { refresh_token: tokensRef.current.refreshToken });
      }
    } catch {
      // ignore network error on logout
    } finally {
      clearSession();
    }
  }, [api, clearSession]);

  const refreshProfile = useCallback(async () => {
    const me = await api.get<UserProfile>("/api/v1/users/me");
    setUser(me);
    persist(me, tokensRef.current);
  }, [api, persist]);

  const syncBootstrapServerUrl = useCallback(async (): Promise<BootstrapSyncResult> => {
    const current = serverUrlRef.current;
    const cfg = await api.getBootstrapConfig(current);
    if (typeof cfg.email_verification_enabled === "boolean") {
      setEmailVerificationEnabled(cfg.email_verification_enabled);
    }
    const remoteRaw = cfg.client_server_url?.trim() || null;
    if (!remoteRaw) {
      return {
        migrated: false,
        serverUrl: current,
        remoteServerUrl: null,
        message: "服务端未配置热迁移地址，继续使用当前连接",
      };
    }
    const candidate = normalizeBaseUrl(remoteRaw);
    if (candidate === current) {
      return {
        migrated: false,
        serverUrl: current,
        remoteServerUrl: candidate,
        message: "当前已是管理端下发的最新服务器地址",
      };
    }
    await api.checkHealth(candidate);
    setServerUrl(candidate);
    try {
      const nextCfg = await api.getBootstrapConfig(candidate);
      if (typeof nextCfg.email_verification_enabled === "boolean") {
        setEmailVerificationEnabled(nextCfg.email_verification_enabled);
      }
    } catch {
      // ignore secondary bootstrap probe errors
    }
    return {
      migrated: true,
      serverUrl: candidate,
      remoteServerUrl: candidate,
      message: "已自动同步管理端下发的新服务器地址",
    };
  }, [api, setServerUrl]);

  useEffect(() => {
    void syncBootstrapServerUrl().catch(() => {
      // Silent fail-safe on cold start
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <AuthContext.Provider
      value={{
        api,
        serverUrl,
        defaultServerUrl: DEFAULT_BOOTSTRAP_SERVER_URL,
        setServerUrl,
        resetServerUrl,
        syncBootstrapServerUrl,
        user,
        isAuthenticated: Boolean(user && tokens.accessToken),
        isOffline,
        emailVerificationEnabled,
        login,
        loginWithCode,
        sendEmailCode,
        resetPassword,
        register,
        logout,
        refreshProfile,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
