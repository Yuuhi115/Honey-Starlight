import type {
  ApiErrorBody,
  ClientBootstrapConfig,
  HealthResponse,
  RefreshResponse,
} from "../types/api";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SessionTokens {
  accessToken: string | null;
  refreshToken: string | null;
  mediaTicket: string | null;
}

export interface ApiClientHooks {
  getBaseUrl: () => string;
  getTokens: () => SessionTokens;
  onTokensRefreshed: (tokens: RefreshResponse) => void;
  onAuthFailure: () => void;
  /** Optional custom fetch implementation (e.g. Android native activeNetwork HTTP bridge) */
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

export function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "http://127.0.0.1:8000";
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return withProto.replace(/\/+$/, "");
}

function decodeJwtExp(token: string | null): number | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length < 2) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp : null;
  } catch {
    return null;
  }
}

export class ApiClient {
  private hooks: ApiClientHooks;
  private refreshPromise: Promise<RefreshResponse | null> | null = null;

  constructor(hooks: ApiClientHooks) {
    this.hooks = hooks;
  }

  get baseUrl(): string {
    return normalizeBaseUrl(this.hooks.getBaseUrl());
  }

  resolveAssetUrl(relativeOrAbsUrl: string | null | undefined): string | null {
    if (!relativeOrAbsUrl) return null;
    if (/^(https?:|blob:|data:|asset:)/i.test(relativeOrAbsUrl)) {
      return relativeOrAbsUrl;
    }
    const base = this.baseUrl;
    const path = relativeOrAbsUrl.startsWith("/") ? relativeOrAbsUrl : `/${relativeOrAbsUrl}`;
    const { mediaTicket } = this.hooks.getTokens();
    if (!mediaTicket || path.includes("ticket=")) {
      return `${base}${path}`;
    }
    const sep = path.includes("?") ? "&" : "?";
    return `${base}${path}${sep}ticket=${encodeURIComponent(mediaTicket)}`;
  }

  resolveStreamUrl(streamUrl: string): string {
    if (/^https?:\/\//i.test(streamUrl)) return streamUrl;
    const path = streamUrl.startsWith("/") ? streamUrl : `/${streamUrl}`;
    return `${this.baseUrl}${path}`;
  }

  private fetchUrl(input: string, init?: RequestInit): Promise<Response> {
    const impl = this.hooks.fetchImpl;
    return impl ? impl(input, init) : fetch(input, init);
  }

  async checkHealth(overrideBaseUrl?: string): Promise<{ health: HealthResponse; latencyMs: number }> {
    const target = normalizeBaseUrl(overrideBaseUrl ?? this.baseUrl);
    const start = performance.now();
    const res = await this.fetchUrl(`${target}/api/v1/health`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const latencyMs = Math.round(performance.now() - start);
    if (!res.ok) {
      throw new ApiClientError(res.status, "HEALTH_CHECK_FAILED", `服务器响应异常 (${res.status})`);
    }
    const health = (await res.json()) as HealthResponse;
    return { health, latencyMs };
  }

  async getBootstrapConfig(overrideBaseUrl?: string, timeoutMs = 6000): Promise<ClientBootstrapConfig> {
    const target = normalizeBaseUrl(overrideBaseUrl ?? this.baseUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await this.fetchUrl(`${target}/api/v1/config/bootstrap`, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new ApiClientError(res.status, "BOOTSTRAP_FAILED", `读取引导配置失败 (${res.status})`);
      }
      return (await res.json()) as ClientBootstrapConfig;
    } catch (err) {
      if (err instanceof ApiClientError) throw err;
      throw new ApiClientError(0, "NETWORK_ERROR", "无法连接服务器获取引导配置");
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureFreshToken(minRemainingSec = 300): Promise<boolean> {
    const { accessToken, refreshToken } = this.hooks.getTokens();
    if (!refreshToken) return Boolean(accessToken);
    const exp = decodeJwtExp(accessToken);
    const nowSec = Math.floor(Date.now() / 1000);
    if (exp !== null && exp - nowSec > minRemainingSec) {
      return true;
    }
    const refreshed = await this.tryRefresh();
    return Boolean(refreshed);
  }

  async request<T>(
    path: string,
    init: RequestInit & { skipAuth?: boolean; _retried?: boolean; _overrideToken?: string } = {}
  ): Promise<T> {
    const {
      skipAuth = false,
      _retried = false,
      _overrideToken,
      headers: customHeaders,
      body,
      ...rest
    } = init;
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const headers = new Headers(customHeaders);

    if (!(body instanceof FormData) && body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (!skipAuth) {
      const tokenToUse = _overrideToken ?? this.hooks.getTokens().accessToken;
      if (tokenToUse) {
        headers.set("Authorization", `Bearer ${tokenToUse}`);
      }
    }

    let res: Response;
    try {
      res = await this.fetchUrl(url, { ...rest, headers, body });
    } catch (err) {
      throw new ApiClientError(
        0,
        "NETWORK_ERROR",
        "无法连接到服务器，请检查服务器地址或网络状态",
        err instanceof Error ? err.message : String(err)
      );
    }

    if (res.status === 401 && !skipAuth && !_retried) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        return this.request<T>(path, {
          ...init,
          _retried: true,
          _overrideToken: refreshed.access_token,
        });
      }
      this.hooks.onAuthFailure();
    }

    if (res.status === 204) {
      return undefined as T;
    }

    const contentType = res.headers.get("content-type") ?? "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? await res.json().catch(() => null) : await res.text().catch(() => null);

    if (!res.ok) {
      const errBody = payload as ApiErrorBody | null;
      const code = errBody?.error?.code ?? `HTTP_${res.status}`;
      const message = errBody?.error?.message ?? `请求失败 (${res.status})`;
      throw new ApiClientError(res.status, code, message, errBody?.error?.details);
    }

    return payload as T;
  }

  get<T>(path: string, skipAuth = false): Promise<T> {
    return this.request<T>(path, { method: "GET", skipAuth });
  }

  post<T>(path: string, data?: unknown, skipAuth = false): Promise<T> {
    const body = data instanceof FormData ? data : data !== undefined ? JSON.stringify(data) : undefined;
    return this.request<T>(path, { method: "POST", body, skipAuth });
  }

  patch<T>(path: string, data?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PATCH",
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
  }

  put<T>(path: string, data?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: "PUT",
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
  }

  delete<T = void>(path: string): Promise<T> {
    return this.request<T>(path, { method: "DELETE" });
  }

  async uploadWithProgress<T>(
    path: string,
    formData: FormData,
    onProgress?: (loaded: number, total: number, percent: number) => void,
    _retried = false,
    _overrideToken?: string
  ): Promise<T> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const accessToken = _overrideToken ?? this.hooks.getTokens().accessToken;

    const result = await new Promise<{ status: number; bodyText: string; contentType: string }>(
      (resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", url, true);
        if (accessToken) {
          xhr.setRequestHeader("Authorization", `Bearer ${accessToken}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
            onProgress?.(ev.loaded, ev.total, pct);
          }
        };
        xhr.onload = () => {
          resolve({
            status: xhr.status,
            bodyText: xhr.responseText ?? "",
            contentType: xhr.getResponseHeader("content-type") ?? "",
          });
        };
        xhr.onerror = () => {
          reject(
            new ApiClientError(0, "NETWORK_ERROR", "无法连接到服务器，请检查服务器地址或网络状态")
          );
        };
        xhr.ontimeout = () => {
          reject(new ApiClientError(0, "UPLOAD_TIMEOUT", "上传超时，请检查上行网络或稍后重试"));
        };
        xhr.send(formData);
      }
    );

    if (result.status === 401 && !_retried) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        return this.uploadWithProgress<T>(
          path,
          formData,
          onProgress,
          true,
          refreshed.access_token
        );
      }
      this.hooks.onAuthFailure();
    }

    if (result.status === 204) {
      return undefined as T;
    }

    const isJson = result.contentType.includes("application/json");
    let payload: unknown = result.bodyText;
    if (isJson) {
      try {
        payload = JSON.parse(result.bodyText);
      } catch {
        payload = null;
      }
    }

    if (result.status < 200 || result.status >= 300) {
      const errBody = payload as ApiErrorBody | null;
      const code = errBody?.error?.code ?? `HTTP_${result.status}`;
      const message = errBody?.error?.message ?? `请求失败 (${result.status})`;
      throw new ApiClientError(result.status, code, message, errBody?.error?.details);
    }

    onProgress?.(1, 1, 100);
    return payload as T;
  }

  private async tryRefresh(): Promise<RefreshResponse | null> {
    const { refreshToken } = this.hooks.getTokens();
    if (!refreshToken) return null;
    if (!this.refreshPromise) {
      this.refreshPromise = (async () => {
        try {
          const res = await this.fetchUrl(`${this.baseUrl}/api/v1/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh_token: refreshToken }),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as RefreshResponse;
          this.hooks.onTokensRefreshed(data);
          return data;
        } catch {
          return null;
        } finally {
          this.refreshPromise = null;
        }
      })();
    }
    return this.refreshPromise;
  }
}
