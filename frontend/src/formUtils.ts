export type SaveResp = { saved: { id: string; revision: number; status: string }[] };

export function splitList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function formatSaved(res: SaveResp): string {
  const first = res.saved[0];
  return `${first.id} (${first.status}, rev ${first.revision})`;
}

export function parseObjectives(raw: string): { id: string; text: string }[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, i) => {
      const idx = line.indexOf(":");
      return idx > 0
        ? { id: line.slice(0, idx).trim(), text: line.slice(idx + 1).trim() }
        : { id: `obj-${i + 1}`, text: line };
    });
}
