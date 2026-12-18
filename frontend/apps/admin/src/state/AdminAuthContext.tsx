import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import {
  ApiClient,
  ApiClientError,
  normalizeBaseUrl,
  type AuthResponse,
  type RefreshResponse,
  type UserProfile,
} from "@honey-starlight/shared";

const STORAGE_KEY = "hs_admin_auth_v1";
const SERVER_URL_KEY = "hs_admin_server_url_v1";

interface PersistedAdminAuth {
  user: UserProfile | null;
  accessToken: string | null;
  refreshToken: string | null;
  mediaTicket: string | null;
}

interface AdminAuthContextValue {
  api: ApiClient;
  serverUrl: string;
  setServerUrl: (url: string) => void;
  user: UserProfile | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

function loadPersisted(): PersistedAdminAuth {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { user: null, accessToken: null, refreshToken: null, mediaTicket: null };
    return JSON.parse(raw) as PersistedAdminAuth;
  } catch {
    return { user: null, accessToken: null, refreshToken: null, mediaTicket: null };
  }
}

export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [serverUrl, setServerUrlState] = useState<string>(
    () => localStorage.getItem(SERVER_URL_KEY) || "http://127.0.0.1:8000"
  );
  const initial = useMemo(() => loadPersisted(), []);
  const [user, setUser] = useState<UserProfile | null>(
    initial.user?.role === "admin" ? initial.user : null
  );
  const [tokens, setTokens] = useState({
    accessToken: initial.user?.role === "admin" ? initial.accessToken : null,
    refreshToken: initial.user?.role === "admin" ? initial.refreshToken : null,
    mediaTicket: initial.user?.role === "admin" ? initial.mediaTicket : null,
  });

  const serverUrlRef = useRef(serverUrl);
  serverUrlRef.current = serverUrl;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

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
    setServerUrlState(normalized);
    localStorage.setItem(SERVER_URL_KEY, normalized);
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
          persist(user, next);
        },
        onAuthFailure: clearSession,
      }),
    [clearSession, persist, user]
  );

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<AuthResponse>("/api/v1/auth/login", { email, password }, true);
      if (res.user.role !== "admin") {
        throw new ApiClientError(403, "ADMIN_REQUIRED", "该账号非管理员，禁止登录 Studio 管理端");
      }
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
    [api, persist]
  );

  const logout = useCallback(async () => {
    try {
      if (tokensRef.current.refreshToken) {
        await api.post("/api/v1/auth/logout", { refresh_token: tokensRef.current.refreshToken });
      }
    } catch {
      // ignore
    } finally {
      clearSession();
    }
  }, [api, clearSession]);

  return (
    <AdminAuthContext.Provider
      value={{
        api,
        serverUrl,
        setServerUrl,
        user,
        isAuthenticated: Boolean(user?.role === "admin" && tokens.accessToken),
        login,
        logout,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
};

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error("useAdminAuth must be used within AdminAuthProvider");
  return ctx;
}
