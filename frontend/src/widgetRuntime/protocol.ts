export const WIDGET_CHANNEL = "pathiel-widget-v1";
export const MIN_WIDGET_HEIGHT = 120;
export const MAX_WIDGET_HEIGHT = 2400;

export type HostToSandboxMessage =
  | {
      channel: typeof WIDGET_CHANNEL;
      token: string;
      type: "mount";
      code: string;
      props: Record<string, unknown>;
      resetKey: number;
    }
  | {
      channel: typeof WIDGET_CHANNEL;
      token: string;
      type: "ping";
      seq: number;
    };

export type SandboxToHostMessage =
  | { channel: typeof WIDGET_CHANNEL; token: string; type: "ready" }
  | { channel: typeof WIDGET_CHANNEL; token: string; type: "mounted" }
  | { channel: typeof WIDGET_CHANNEL; token: string; type: "resize"; height: number }
  | { channel: typeof WIDGET_CHANNEL; token: string; type: "pong"; seq: number }
  | {
      channel: typeof WIDGET_CHANNEL;
      token: string;
      type: "error";
      kind: "runtime" | "budget" | "load";
      message: string;
      stack?: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clampWidgetHeight(height: number): number {
  if (!Number.isFinite(height)) {
    return MIN_WIDGET_HEIGHT;
  }
  return Math.min(MAX_WIDGET_HEIGHT, Math.max(MIN_WIDGET_HEIGHT, Math.round(height)));
}

export function parseHostMessage(
  data: unknown,
  expectedToken: string
): HostToSandboxMessage | null {
  if (!isRecord(data) || data.channel !== WIDGET_CHANNEL || data.token !== expectedToken) {
    return null;
  }
  if (
    data.type === "mount" &&
    typeof data.code === "string" &&
    isRecord(data.props) &&
    typeof data.resetKey === "number"
  ) {
    return {
      channel: WIDGET_CHANNEL,
      token: expectedToken,
      type: "mount",
      code: data.code,
      props: data.props,
      resetKey: data.resetKey,
    };
  }
  if (data.type === "ping" && typeof data.seq === "number") {
    return { channel: WIDGET_CHANNEL, token: expectedToken, type: "ping", seq: data.seq };
  }
  return null;
}

function parseErrorKind(value: unknown): "runtime" | "budget" | "load" {
  if (value === "budget" || value === "load") {
    return value;
  }
  return "runtime";
}

function parseErrorMessage(
  data: Record<string, unknown>,
  token: string
): SandboxToHostMessage | null {
  if (typeof data.message !== "string") {
    return null;
  }
  return {
    channel: WIDGET_CHANNEL,
    token,
    type: "error",
    kind: parseErrorKind(data.kind),
    message: data.message,
    stack: typeof data.stack === "string" ? data.stack : undefined,
  };
}

function parseNumericSandboxMessage(
  data: Record<string, unknown>,
  token: string
): SandboxToHostMessage | null {
  if (data.type === "resize" && typeof data.height === "number") {
    return {
      channel: WIDGET_CHANNEL,
      token,
      type: "resize",
      height: clampWidgetHeight(data.height),
    };
  }
  if (data.type === "pong" && typeof data.seq === "number") {
    return { channel: WIDGET_CHANNEL, token, type: "pong", seq: data.seq };
  }
  return null;
}

export function parseSandboxMessage(
  data: unknown,
  expectedToken: string
): SandboxToHostMessage | null {
  if (!isRecord(data) || data.channel !== WIDGET_CHANNEL || data.token !== expectedToken) {
    return null;
  }
  if (data.type === "ready" || data.type === "mounted") {
    return { channel: WIDGET_CHANNEL, token: expectedToken, type: data.type };
  }
  if (data.type === "error") {
    return parseErrorMessage(data, expectedToken);
  }
  return parseNumericSandboxMessage(data, expectedToken);
}
