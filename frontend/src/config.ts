type RuntimeConfig = {
  apiBaseUrl?: string;
  authIssuer?: string;
  authDomain?: string;
  cognitoClientId?: string;
  voltafloraApiBaseUrl?: string;
  voltafloraAppBaseUrl?: string;
};

declare global {
  interface Window {
    __APP_CONFIG__?: RuntimeConfig;
  }
}

function readRuntime(value?: string): string | undefined {
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function pick(runtimeValue?: string, envValue?: string, fallback = ""): string {
  return readRuntime(runtimeValue) ?? readRuntime(envValue) ?? fallback;
}

export function getConfig() {
  const runtime = typeof window !== "undefined" ? window.__APP_CONFIG__ : undefined;
  return {
    apiBaseUrl: pick(runtime?.apiBaseUrl, import.meta.env.VITE_API_BASE_URL),
    authIssuer: pick(runtime?.authIssuer, import.meta.env.VITE_AUTH_ISSUER),
    authDomain: pick(runtime?.authDomain, import.meta.env.VITE_AUTH_DOMAIN),
    cognitoClientId: pick(runtime?.cognitoClientId, import.meta.env.VITE_COGNITO_CLIENT_ID),
    voltafloraApiBaseUrl: pick(
      runtime?.voltafloraApiBaseUrl,
      import.meta.env.VITE_VOLTAFLORA_API_BASE_URL,
      "https://api.voltaflora.ahara.io"
    ),
    voltafloraAppBaseUrl: pick(
      runtime?.voltafloraAppBaseUrl,
      import.meta.env.VITE_VOLTAFLORA_APP_BASE_URL,
      "https://voltaflora.ahara.io"
    ),
  };
}

export function hasAuthConfig(): boolean {
  const cfg = getConfig();
  return Boolean(cfg.authIssuer && cfg.authDomain && cfg.cognitoClientId);
}
