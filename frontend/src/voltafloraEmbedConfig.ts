import type {
  EditableParamsSpec,
  ParamRangeClamp,
  RackExerciseEditable,
  RackExercisePolicy,
} from "voltaflora/embed";

export type VoltafloraEmbedConfig = {
  seedbank: string;
  sha256?: string;
  policy: RackExercisePolicy;
  height?: number;
  title?: string;
  caption?: string;
};

const SEEDBANK_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,118}[a-z0-9])?$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

const TOP_KEYS = new Set([
  "seedbank",
  "sha256",
  "modules",
  "editable",
  "inspect",
  "style",
  "height",
  "title",
  "caption",
]);

const EDITABLE_KEYS = new Set(["params", "wires", "mods", "analog", "bypass"]);
const ALLOWED_STYLES = new Set([
  "Keys",
  "Bass",
  "Arp",
  "Pads",
  "Chord",
  "Sequence",
  "Hit",
  "Rack",
  "Evolving",
  "Textures",
]);

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isTokenArray(val: unknown, maxLen: number, allowEmpty = false): val is string[] {
  if (!Array.isArray(val)) return false;
  if (!allowEmpty && val.length === 0) return false;
  if (val.length > maxLen) return false;
  return val.every(
    (item) => typeof item === "string" && item.trim().length > 0 && item.length <= 80
  );
}

function isParamClampValue(val: unknown): val is boolean | ParamRangeClamp {
  if (typeof val === "boolean") return true;
  if (!Array.isArray(val) || val.length !== 2) return false;
  const [lo, hi] = val;
  return (
    typeof lo === "number" &&
    typeof hi === "number" &&
    Number.isFinite(lo) &&
    Number.isFinite(hi) &&
    lo >= 0 &&
    hi <= 1 &&
    lo <= hi
  );
}

function parseParamsSpec(val: unknown): EditableParamsSpec | "invalid" | undefined {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) {
    return isTokenArray(val, 64, true) ? val : "invalid";
  }
  if (!isRecord(val)) return "invalid";
  const entries = Object.entries(val);
  const ok = entries.every(([k, v]) => k.trim().length > 0 && isParamClampValue(v));
  return ok ? (val as Readonly<Record<string, boolean | ParamRangeClamp>>) : "invalid";
}

function parseBoolOrTokens(val: unknown): boolean | readonly string[] | "invalid" | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === "boolean") return val;
  return isTokenArray(val, 64, true) ? val : "invalid";
}

type EditableSwitches = Pick<RackExerciseEditable, "wires" | "mods" | "analog" | "bypass">;

function parseEditableSwitches(val: Record<string, unknown>): EditableSwitches | "invalid" {
  const wires = parseBoolOrTokens(val.wires);
  const mods = parseBoolOrTokens(val.mods);
  const analog = parseBoolOrTokens(val.analog);
  const bypass = parseBoolOrTokens(val.bypass);
  if (wires === "invalid" || mods === "invalid" || analog === "invalid" || bypass === "invalid") {
    return "invalid";
  }
  return { wires, mods, analog, bypass };
}

function parseEditable(val: unknown): RackExerciseEditable | { error: string } | undefined {
  if (val === undefined || val === null) return undefined;
  if (!isRecord(val)) {
    return { error: "Voltaflora embed 'editable' must be an object." };
  }
  const unknown = Object.keys(val).find((k) => !EDITABLE_KEYS.has(k));
  if (unknown) {
    return { error: `Unknown key '${unknown}' in voltaflora 'editable'.` };
  }
  const params = parseParamsSpec(val.params);
  if (params === "invalid") {
    return {
      error:
        "Voltaflora 'editable.params' must be an array of 'node.Param' strings or an object of booleans / [min, max] ranges.",
    };
  }
  const switches = parseEditableSwitches(val);
  if (switches === "invalid") {
    return {
      error:
        "Voltaflora 'editable' switches (wires, mods, analog, bypass) must be booleans or string arrays.",
    };
  }
  return { params, ...switches };
}

function parseOptionalHeight(val: unknown): number | "invalid" | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val === "number" && Number.isFinite(val) && val >= 240 && val <= 1600) {
    return Math.round(val);
  }
  return "invalid";
}

function validateIdentityFields(
  obj: Record<string, unknown>
): { seedbank: string; sha256?: string } | { error: string } {
  const rawSlug = typeof obj.seedbank === "string" ? obj.seedbank.trim() : "";
  if (!SEEDBANK_SLUG_RE.test(rawSlug)) {
    return { error: "Voltaflora embed requires a valid lowercase 'seedbank' slug." };
  }
  if (obj.sha256 === undefined || obj.sha256 === null) {
    return { seedbank: rawSlug };
  }
  if (typeof obj.sha256 !== "string" || !SHA256_RE.test(obj.sha256)) {
    return { error: "Voltaflora embed 'sha256' must be a 64-character lowercase hex digest." };
  }
  return { seedbank: rawSlug, sha256: obj.sha256 };
}

function validateDisplayFields(obj: Record<string, unknown>): string | null {
  if (obj.modules != null && !isTokenArray(obj.modules, 32)) {
    return "Voltaflora embed 'modules' must be a non-empty array of module IDs.";
  }
  if (obj.inspect != null && !isTokenArray(obj.inspect, 6)) {
    return "Voltaflora embed 'inspect' must be a non-empty array of up to 6 targets.";
  }
  if (obj.style != null && (typeof obj.style !== "string" || !ALLOWED_STYLES.has(obj.style))) {
    return "Voltaflora embed 'style' is not a recognized audition style.";
  }
  return null;
}

function optionalStr(val: unknown): string | undefined {
  return typeof val === "string" ? val : undefined;
}

function buildVoltafloraPolicy(
  obj: Record<string, unknown>,
  editable: RackExerciseEditable | undefined
): RackExercisePolicy {
  return {
    modules: Array.isArray(obj.modules) ? (obj.modules as string[]) : undefined,
    editable,
    inspect: Array.isArray(obj.inspect) ? (obj.inspect as string[]) : undefined,
    style: optionalStr(obj.style),
  };
}

function parseVoltafloraObject(
  obj: Record<string, unknown>
): VoltafloraEmbedConfig | { error: string } {
  const unknown = Object.keys(obj).find((k) => !TOP_KEYS.has(k));
  if (unknown) {
    return { error: `Unknown field '${unknown}' in voltaflora embed block.` };
  }
  const identity = validateIdentityFields(obj);
  if ("error" in identity) return identity;

  const displayErr = validateDisplayFields(obj);
  if (displayErr) return { error: displayErr };

  const editable = parseEditable(obj.editable);
  if (editable && "error" in editable) return editable;

  const height = parseOptionalHeight(obj.height);
  if (height === "invalid") {
    return { error: "Voltaflora embed 'height' must be between 240 and 1600." };
  }

  return {
    ...identity,
    policy: buildVoltafloraPolicy(obj, editable),
    height,
    title: optionalStr(obj.title),
    caption: optionalStr(obj.caption),
  };
}

export function parseVoltafloraEmbed(raw: string): VoltafloraEmbedConfig | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: "Empty voltaflora synthesizer exercise block." };
  }
  if (!trimmed.startsWith("{")) {
    return SEEDBANK_SLUG_RE.test(trimmed)
      ? { seedbank: trimmed, policy: {} }
      : { error: `Invalid Voltaflora Seedbank slug '${trimmed}'.` };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isRecord(parsed)) {
      return { error: "Voltaflora embed JSON must be an object." };
    }
    return parseVoltafloraObject(parsed);
  } catch {
    return { error: "Invalid JSON in voltaflora embed block." };
  }
}
