type RuntimeConfig = {
  apiBaseUrl?: string;
  authIssuer?: string;
  authDomain?: string;
  cognitoClientId?: string;
};

declare global {
  interface Window {
    __APP_CONFIG__?: RuntimeConfig;
  }
}

function readRuntime(value?: string): string | undefined {
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function pick(runtimeValue?: string, envValue?: string): string {
  return readRuntime(runtimeValue) ?? readRuntime(envValue) ?? "";
}

export function getConfig() {
  const runtime = typeof window !== "undefined" ? window.__APP_CONFIG__ : undefined;
  return {
    apiBaseUrl: pick(runtime?.apiBaseUrl, import.meta.env.VITE_API_BASE_URL),
    authIssuer: pick(runtime?.authIssuer, import.meta.env.VITE_AUTH_ISSUER),
    authDomain: pick(runtime?.authDomain, import.meta.env.VITE_AUTH_DOMAIN),
    cognitoClientId: pick(runtime?.cognitoClientId, import.meta.env.VITE_COGNITO_CLIENT_ID),
  };
}

export function hasAuthConfig(): boolean {
  const cfg = getConfig();
  return Boolean(cfg.authIssuer && cfg.authDomain && cfg.cognitoClientId);
}
