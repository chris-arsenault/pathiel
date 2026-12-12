import { useCallback, useEffect, useState } from "react";
import type { User } from "oidc-client-ts";
import { setAccessToken } from "./api";
import { loadUser, onUserChanged, signIn, signOut } from "./auth";
import { hasAuthConfig } from "./config";

export type AuthState = {
  status: "loading" | "local" | "signedOut" | "signedIn";
  username: string;
  error: string | null;
};

function displayName(user: User): string {
  const profile = user.profile as Record<string, unknown>;
  const candidates = [
    profile.name,
    profile.preferred_username,
    profile.email,
    profile["cognito:username"],
  ];
  const found = candidates.find((v) => typeof v === "string" && v.length > 0);
  return typeof found === "string" ? found : "Signed in";
}

function stateForUser(user: User | null): AuthState {
  if (user?.access_token) {
    setAccessToken(user.access_token);
    return { status: "signedIn", username: displayName(user), error: null };
  }
  setAccessToken(null);
  return { status: "signedOut", username: "", error: null };
}

function initialAuthState(): AuthState {
  if (hasAuthConfig()) {
    return { status: "loading", username: "", error: null };
  }
  if (import.meta.env.DEV) {
    return { status: "local", username: "Local workspace", error: null };
  }
  return {
    status: "signedOut",
    username: "",
    error: "Ahara authentication configuration is missing.",
  };
}

export function useAuth() {
  const [auth, setAuth] = useState<AuthState>(initialAuthState);

  useEffect(() => {
    if (!hasAuthConfig()) {
      return;
    }
    let active = true;
    loadUser()
      .then((user) => {
        if (active) {
          setAuth(stateForUser(user));
        }
      })
      .catch((err: unknown) => {
        if (active) {
          const message = err instanceof Error ? err.message : String(err);
          setAccessToken(null);
          setAuth({ status: "signedOut", username: "", error: message });
        }
      });
    const unsubscribe = onUserChanged((user) => {
      if (active) {
        setAuth(stateForUser(user));
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const handleSignIn = useCallback(() => {
    signIn().catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      setAuth((prev) => ({ ...prev, error: message }));
    });
  }, []);

  const handleSignOut = useCallback(() => {
    setAccessToken(null);
    setAuth({ status: "signedOut", username: "", error: null });
    signOut().catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      setAuth({ status: "signedOut", username: "", error: message });
    });
  }, []);

  return { auth, signIn: handleSignIn, signOut: handleSignOut };
}
