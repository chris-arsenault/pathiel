import type { ComponentBundle } from "voltaflora/embed";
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

type ContentReference = { source_id: string; target_id: string };

export class ContentInUseError extends Error {
  constructor(readonly references: ContentReference[]) {
    super("Other published items still reference this selection.");
  }
}

async function responseError(response: Response): Promise<Error> {
  const error = (await response.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
    code?: string;
    references?: ContentReference[];
  };
  if (error.code === "content_in_use" && error.references?.length) {
    return new ContentInUseError(error.references);
  }
  if (error.code === "revision_conflict") {
    return new Error(`${error.error}. Reload the page and review the latest revision.`);
  }
  return new Error(error.error || error.message || `Request failed (${response.status})`);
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
    throw await responseError(response);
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

function trimTrailingSlashes(raw: string): string {
  let clean = raw.trim();
  while (clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

export async function fetchVoltafloraBundle(
  seedbank: string,
  sha256?: string,
  signal?: AbortSignal
): Promise<ComponentBundle> {
  const base = trimTrailingSlashes(getConfig().voltafloraApiBaseUrl);
  const path = sha256
    ? `/api/public/components/${encodeURIComponent(sha256)}/bundle`
    : `/api/public/items/${encodeURIComponent(seedbank)}/bundle`;
  const response = await fetch(`${base}${path}`, { method: "GET", signal });
  if (!response.ok) {
    throw new Error(`Could not load Voltaflora Seedbank exercise (${response.status}).`);
  }
  return (await response.json()) as ComponentBundle;
}

export function buildVoltafloraOpenUrl(seedbank: string, sha256?: string): string {
  const base = trimTrailingSlashes(getConfig().voltafloraAppBaseUrl);
  const params = new URLSearchParams({ open: seedbank });
  if (sha256) {
    params.set("component", sha256);
  }
  return `${base}/?${params.toString()}`;
}

function appendPathQuery(base: string, pathId?: string | null): string {
  return pathId ? `${base}?path=${encodeURIComponent(pathId)}` : base;
}

export const itemHref = (id: string, pathId?: string | null) =>
  appendPathQuery(`/knowledge/${encodeURIComponent(id)}`, pathId);
export const pathHref = (id: string) => `/paths/${encodeURIComponent(id)}`;
export const attemptHref = (id: string, pathId?: string | null) =>
  appendPathQuery(`/assessments/attempt/${encodeURIComponent(id)}`, pathId);
export const displayKind = (s: string) =>
  s.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
