import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot, type Root } from "react-dom/client";
import "./runtime.css";
import * as sdk from "./sdk";
import { WidgetBudgetError, resetTickBudget } from "./math";
import {
  WIDGET_CHANNEL,
  clampWidgetHeight,
  parseHostMessage,
  type SandboxToHostMessage,
} from "./protocol";
import {
  createRuntimeShimUrls,
  loadWidgetComponent,
  type RuntimeShimUrls,
  type WidgetComponent,
} from "./loader";

declare global {
  interface Window {
    __PATHIEL_V1__?: Readonly<{
      react: Record<string, unknown>;
      jsxRuntime: Record<string, unknown>;
      widget: Record<string, unknown>;
    }>;
  }
}

type BoundaryProps = {
  onError: (error: Error) => void;
  children: React.ReactNode;
};

type BoundaryState = {
  error: Error | null;
};

class WidgetErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    this.props.onError(error);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="pw-error" role="alert">
          <div className="pw-error-title">Widget runtime error</div>
          <pre className="pw-error-msg">{this.state.error.message}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function readToken(): string {
  const meta = document.querySelector('meta[name="pathiel-widget-token"]');
  return meta?.getAttribute("content") ?? "";
}

function postToHost(message: SandboxToHostMessage): void {
  window.parent.postMessage(message, "*");
}

function errorKind(err: unknown): "runtime" | "budget" {
  return err instanceof WidgetBudgetError ||
    (err instanceof Error && err.name === "WidgetBudgetError")
    ? "budget"
    : "runtime";
}

function reportError(token: string, err: unknown, kindOverride?: "runtime" | "budget" | "load") {
  const error = err instanceof Error ? err : new Error(String(err));
  postToHost({
    channel: WIDGET_CHANNEL,
    token,
    type: "error",
    kind: kindOverride ?? errorKind(error),
    message: error.message,
    stack: error.stack,
  });
}

function observeHeight(el: HTMLElement, token: string): () => void {
  let last = 0;
  const emit = () => {
    const height = clampWidgetHeight(Math.ceil(el.scrollHeight));
    if (height !== last) {
      last = height;
      postToHost({ channel: WIDGET_CHANNEL, token, type: "resize", height });
    }
  };
  emit();
  if (typeof ResizeObserver === "undefined") {
    return () => undefined;
  }
  const observer = new ResizeObserver(emit);
  observer.observe(el);
  return () => observer.disconnect();
}

function boot(): void {
  const token = readToken();
  const rootEl = document.getElementById("widget-root");
  if (!token || !rootEl) {
    return;
  }

  const registry = Object.freeze({
    react: React as unknown as Record<string, unknown>,
    jsxRuntime: jsxRuntime as unknown as Record<string, unknown>,
    widget: sdk as unknown as Record<string, unknown>,
  });
  Object.defineProperty(window, "__PATHIEL_V1__", {
    value: registry,
    writable: false,
    configurable: false,
    enumerable: false,
  });

  const shims: RuntimeShimUrls = createRuntimeShimUrls(registry);
  const handleBoundaryError = (err: Error) => reportError(token, err);
  let root: Root | null = null;
  let stopObserve: (() => void) | null = null;

  const mountComponent = (
    Widget: WidgetComponent,
    props: Record<string, unknown>,
    resetKey: number
  ) => {
    resetTickBudget();
    root ??= createRoot(rootEl);
    root.render(
      <WidgetErrorBoundary key={resetKey} onError={handleBoundaryError}>
        <Widget props={props} resetKey={resetKey} />
      </WidgetErrorBoundary>
    );
    stopObserve?.();
    stopObserve = observeHeight(rootEl, token);
    postToHost({ channel: WIDGET_CHANNEL, token, type: "mounted" });
  };

  window.addEventListener("error", (event) => {
    reportError(token, event.error ?? event.message);
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportError(token, event.reason);
  });

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) {
      return;
    }
    const msg = parseHostMessage(event.data, token);
    if (!msg) {
      return;
    }
    if (msg.type === "ping") {
      postToHost({ channel: WIDGET_CHANNEL, token, type: "pong", seq: msg.seq });
      return;
    }
    loadWidgetComponent(msg.code, shims)
      .then((Widget) => mountComponent(Widget, msg.props, msg.resetKey))
      .catch((err: unknown) => reportError(token, err, "load"));
  });

  window.addEventListener("beforeunload", () => {
    stopObserve?.();
    shims.revokeAll();
  });

  postToHost({ channel: WIDGET_CHANNEL, token, type: "ready" });
}

boot();
