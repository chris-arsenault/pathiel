import { getConfig } from "./config";
import type { ContentPackage, DraftPublishResult, PackageEntry, PackageSummary } from "./types";

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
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
  if (accessToken) {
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
  return request<T>(`/api/operations/${encodeURIComponent(name)}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
}

export const contentApi = {
  packages: () => request<PackageSummary[]>("/api/packages"),
  export: (id: string) => request<ContentPackage>(`/api/packages/${encodeURIComponent(id)}`),
  import: (pkg: ContentPackage) =>
    request<{ changed: number; unchanged: number; package_id: string }>("/api/packages/import", {
      method: "POST",
      body: JSON.stringify(pkg),
    }),
  publishDraft: (id: string, body: { entries?: PackageEntry[]; rationale?: string } = {}) =>
    request<DraftPublishResult>(`/api/drafts/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

export const itemHref = (id: string) => `/knowledge/${encodeURIComponent(id)}`;
export const pathHref = (id: string) => `/paths/${encodeURIComponent(id)}`;
export const attemptHref = (id: string) => `/assessments/attempt/${encodeURIComponent(id)}`;
export const displayKind = (s: string) =>
  s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
