import { getConfig } from "./config";
import type { ContentPackage, PackageSummary } from "./types";

export type ApiAuthMode = "authenticated" | "local" | "anonymous";

let accessToken: string | null = null;
let authMode: ApiAuthMode = "local";

export function setAccessToken(token: string | null): void {
  accessToken = token;
  if (token) {
    authMode = "authenticated";
  }
}

export function setApiAuthMode(mode: ApiAuthMode): void {
  authMode = mode;
  if (mode !== "authenticated") {
    accessToken = null;
  }
}

export function getApiAuthMode(): ApiAuthMode {
  return authMode;
}

export function apiUrl(path: string): string {
  let base = getConfig().apiBaseUrl;
  while (base.endsWith("/")) {
    base = base.slice(0, -1);
  }
  return `${base}${path}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (authMode === "authenticated" && accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const response = await fetch(apiUrl(path), {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
    };
    throw new Error(error.error || error.message || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export function operation<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const prefix = authMode === "anonymous" ? "/api/public/operations" : "/api/operations";
  return request<T>(`${prefix}/${encodeURIComponent(name)}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
}

export const contentApi = {
  packages: () =>
    request<PackageSummary[]>(authMode === "anonymous" ? "/api/public/packages" : "/api/packages"),
  export: (id: string) => request<ContentPackage>(`/api/packages/${encodeURIComponent(id)}`),
  import: (pkg: ContentPackage) =>
    request<{ changed: number; unchanged: number; package_id: string }>("/api/packages/import", {
      method: "POST",
      body: JSON.stringify(pkg),
    }),
};

export async function fetchMediaBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { method: "GET", signal });
  if (!response.ok) {
    throw new Error(`Could not load diagram file (${response.status}).`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

export const itemHref = (id: string) => `/knowledge/${encodeURIComponent(id)}`;
export const pathHref = (id: string) => `/paths/${encodeURIComponent(id)}`;
export const attemptHref = (id: string) => `/assessments/attempt/${encodeURIComponent(id)}`;
export const displayKind = (s: string) =>
  s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
