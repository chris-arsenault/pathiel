import { contentApi } from "./api";
import type { Artifact, ContentPackage, DraftBundlePayload, PackageEntry } from "./types";

export function extractDraftEntries(payload: DraftBundlePayload): PackageEntry[] {
  if (Array.isArray(payload.entries) && payload.entries.length > 0) {
    return payload.entries;
  }
  return payload.entry ? [payload.entry] : [];
}

export async function buildStagedPackage(artifact: Artifact): Promise<ContentPackage> {
  const payload = (artifact.payload ?? {}) as DraftBundlePayload;
  const incoming = extractDraftEntries(payload);
  if (incoming.length === 0 || !payload.package_id) {
    throw new Error("Draft is missing its content entries.");
  }
  const pkg = await contentApi.export(payload.package_id).catch<ContentPackage>(() => ({
    schema_version: 1,
    id: payload.package_id!,
    title: payload.package_title || payload.package_id!,
    version: payload.package_version || "0.1.0",
    entries: [],
  }));
  for (const entry of incoming) {
    const idx = pkg.entries.findIndex((e) => e.document.id === entry.document.id);
    if (idx >= 0) {
      pkg.entries[idx] = entry;
    } else {
      pkg.entries.push(entry);
    }
  }
  return pkg;
}
