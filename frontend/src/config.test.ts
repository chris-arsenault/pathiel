import { afterEach, describe, expect, it } from "vitest";
import { getConfig, hasAuthConfig } from "./config";

describe("runtime config", () => {
  afterEach(() => {
    window.__APP_CONFIG__ = undefined;
  });

  it("returns empty values and disables auth when unconfigured", () => {
    window.__APP_CONFIG__ = {};
    expect(getConfig().apiBaseUrl).toBe("");
    expect(hasAuthConfig()).toBe(false);
  });

  it("reads trimmed runtime auth values from window.__APP_CONFIG__", () => {
    window.__APP_CONFIG__ = {
      apiBaseUrl: " https://api.pathiel.ahara.io ",
      authIssuer: "https://cognito-idp.us-east-1.amazonaws.com/pool",
      authDomain: "auth.services.ahara.io",
      cognitoClientId: "client-abc",
    };
    const cfg = getConfig();
    expect(cfg.apiBaseUrl).toBe("https://api.pathiel.ahara.io");
    expect(hasAuthConfig()).toBe(true);
  });
});
