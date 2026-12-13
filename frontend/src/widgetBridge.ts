import { useEffect, type RefObject } from "react";
import {
  WIDGET_CHANNEL,
  parseSandboxMessage,
  type HostToSandboxMessage,
  type SandboxToHostMessage,
} from "./widgetRuntime/protocol";
import type { WidgetBuild } from "./types";

export type WidgetRuntimeError = {
  kind: "runtime" | "budget" | "load" | "hang";
  message: string;
  stack?: string;
};

export type FrameStatus = "loading" | "running" | "error" | "hung";

let tokenCounter = 0;

export function createSandboxToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint32Array(4);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16)).join("-");
  }
  tokenCounter += 1;
  return `pw-${Date.now()}-${tokenCounter}`;
}

type HeartbeatController = {
  start: () => void;
  ack: () => void;
  stop: () => void;
};

function createHeartbeat(
  post: (msg: HostToSandboxMessage) => void,
  token: string,
  heartbeatMs: number,
  hangTimeoutMs: number,
  onHang: () => void
): HeartbeatController {
  let seq = 0;
  let pingTimer: number | null = null;
  let hangTimer: number | null = null;

  const clearHang = () => {
    if (hangTimer !== null) {
      window.clearTimeout(hangTimer);
      hangTimer = null;
    }
  };
  const stop = () => {
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    clearHang();
  };
  const tick = () => {
    if (hangTimer !== null) {
      return;
    }
    seq += 1;
    post({ channel: WIDGET_CHANNEL, token, type: "ping", seq });
    hangTimer = window.setTimeout(() => {
      stop();
      onHang();
    }, hangTimeoutMs);
  };
  const start = () => {
    stop();
    pingTimer = window.setInterval(tick, heartbeatMs);
  };
  return { start, ack: clearHang, stop };
}

type BridgeHandlers = {
  post: (msg: HostToSandboxMessage) => void;
  heartbeat: HeartbeatController;
  token: string;
  build: WidgetBuild;
  mergedProps: Record<string, unknown>;
  resetKey: number;
  onStatus: (status: FrameStatus) => void;
  onHeight: (height: number) => void;
  onError: (err: WidgetRuntimeError | null) => void;
};

function dispatchSandboxMessage(msg: SandboxToHostMessage, h: BridgeHandlers): void {
  if (msg.type === "ready") {
    h.post({
      channel: WIDGET_CHANNEL,
      token: h.token,
      type: "mount",
      code: h.build.bundle_js,
      props: h.mergedProps,
      resetKey: h.resetKey,
    });
    return;
  }
  if (msg.type === "mounted") {
    h.onStatus("running");
    h.onError(null);
    h.heartbeat.start();
    return;
  }
  if (msg.type === "resize") {
    h.onHeight(msg.height);
    return;
  }
  if (msg.type === "pong") {
    h.heartbeat.ack();
    return;
  }
  h.heartbeat.stop();
  h.onStatus("error");
  h.onError({ kind: msg.kind, message: msg.message, stack: msg.stack });
}

export type BridgeConfig = {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  token: string;
  build: WidgetBuild | null;
  mergedProps: Record<string, unknown>;
  resetKey: number;
  heartbeatMs: number;
  hangTimeoutMs: number;
  onStatus: (status: FrameStatus) => void;
  onHeight: (height: number) => void;
  onError: (err: WidgetRuntimeError | null) => void;
};

export function useWidgetBridge(cfg: BridgeConfig): void {
  const {
    iframeRef,
    token,
    build,
    mergedProps,
    resetKey,
    heartbeatMs,
    hangTimeoutMs,
    onStatus,
    onHeight,
    onError,
  } = cfg;
  useEffect(() => {
    if (!build) {
      return;
    }
    const post = (msg: HostToSandboxMessage) => {
      iframeRef.current?.contentWindow?.postMessage(msg, "*");
    };
    const onHang = () => {
      onStatus("hung");
      onError({ kind: "hang", message: "No heartbeat reply from the sandbox iframe." });
    };
    const heartbeat = createHeartbeat(post, token, heartbeatMs, hangTimeoutMs, onHang);
    const handlers: BridgeHandlers = {
      post,
      heartbeat,
      token,
      build,
      mergedProps,
      resetKey,
      onStatus,
      onHeight,
      onError,
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) {
        return;
      }
      const msg = parseSandboxMessage(event.data, token);
      if (msg) {
        dispatchSandboxMessage(msg, handlers);
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      heartbeat.stop();
      window.removeEventListener("message", onMessage);
    };
  }, [
    build,
    hangTimeoutMs,
    heartbeatMs,
    iframeRef,
    mergedProps,
    onError,
    onHeight,
    onStatus,
    resetKey,
    token,
  ]);
}
