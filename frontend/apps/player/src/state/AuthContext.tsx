import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiClient,
  normalizeBaseUrl,
  type AuthResponse,
  type RefreshResponse,
  type UserProfile,
} from "@honey-starlight/shared";

const STORAGE_KEY = "hs_player_auth_v1";
const SERVER_URL_KEY = "hs_player_server_url_v1";

interface PersistedAuth {
  user: UserProfile | null;
  accessToken: string | null;
  refreshToken: string | null;
  mediaTicket: string | null;
}

interface AuthContextValue {
  api: ApiClient;
  serverUrl: string;
  setServerUrl: (url: string) => void;
  user: UserProfile | null;
  isAuthenticated: boolean;
  isOffline: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    invite_code: string;
    email: string;
    password: string;
    nickname: string;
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
  const [serverUrl, setServerUrlState] = useState<string>(
    () => localStorage.getItem(SERVER_URL_KEY) || "http://127.0.0.1:8000"
  );
  const initial = useMemo(() => loadPersistedAuth(), []);
  const [user, setUser] = useState<UserProfile | null>(initial.user);
  const [tokens, setTokens] = useState({
    accessToken: initial.accessToken,
    refreshToken: initial.refreshToken,
    mediaTicket: initial.mediaTicket,
  });
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);

  const serverUrlRef = useRef(serverUrl);
  serverUrlRef.current = serverUrl;
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;

  const persist = useCallback((nextUser: UserProfile | null, nextTokens: typeof tokens) => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ user: nextUser, ...nextTokens })
    );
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
        onAuthFailure: () => {
          clearSession();
        },
      }),
    [clearSession, persist, user]
  );

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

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

  const register = useCallback(
    async (payload: { invite_code: string; email: string; password: string; nickname: string }) => {
      const res = await api.post<AuthResponse>("/api/v1/auth/register", payload, true);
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
      // ignore network failure on logout
    } finally {
      clearSession();
    }
  }, [api, clearSession]);

  const refreshProfile = useCallback(async () => {
    const me = await api.get<UserProfile>("/api/v1/users/me");
    setUser(me);
    persist(me, tokensRef.current);
  }, [api, persist]);

  return (
    <AuthContext.Provider
      value={{
        api,
        serverUrl,
        setServerUrl,
        user,
        isAuthenticated: Boolean(user && tokens.accessToken),
        isOffline,
        login,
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
