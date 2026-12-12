import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";
import { getConfig } from "./config";

let manager: UserManager | undefined;

const siteRoot = () => `${window.location.origin}/`;

function userManager(): UserManager {
  const cfg = getConfig();
  if (!cfg.authIssuer || !cfg.authDomain || !cfg.cognitoClientId) {
    throw new Error("Missing Ahara sign-in configuration");
  }
  manager ??= new UserManager({
    authority: cfg.authIssuer,
    client_id: cfg.cognitoClientId,
    redirect_uri: siteRoot(),
    response_type: "code",
    scope: "openid email profile",
    userStore: new WebStorageStateStore({ store: window.localStorage }),
    automaticSilentRenew: true,
  });
  return manager;
}

export function resetAuthManager(): void {
  manager = undefined;
}

function isSignInCallback(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.has("code") && params.has("state");
}

export async function loadUser(): Promise<User | null> {
  const users = userManager();
  if (isSignInCallback()) {
    const user = await users.signinRedirectCallback();
    const returnTo =
      typeof user.state === "string" && user.state.startsWith("/") ? user.state : "/";
    window.history.replaceState(null, "", returnTo);
    return user;
  }
  const user = await users.getUser();
  if (!user || !user.expired) {
    return user;
  }
  return users.signinSilent().catch(() => null);
}

export function signIn(): Promise<void> {
  return userManager().signinRedirect({
    state: `${window.location.pathname}${window.location.search}`,
  });
}

export async function signOut(): Promise<void> {
  const cfg = getConfig();
  await userManager().removeUser();
  const logout = new URL(`https://${cfg.authDomain}/logout`);
  logout.searchParams.set("client_id", cfg.cognitoClientId);
  logout.searchParams.set("logout_uri", siteRoot());
  window.location.assign(logout.toString());
}

export function onUserChanged(listener: (user: User | null) => void): () => void {
  const users = userManager();
  const loaded = (user: User) => listener(user);
  const removed = () => listener(null);
  users.events.addUserLoaded(loaded);
  users.events.addUserUnloaded(removed);
  users.events.addSilentRenewError(removed);
  return () => {
    users.events.removeUserLoaded(loaded);
    users.events.removeUserUnloaded(removed);
    users.events.removeSilentRenewError(removed);
  };
}
