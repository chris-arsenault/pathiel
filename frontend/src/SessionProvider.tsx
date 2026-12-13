import { useEffect, useMemo, useState, type ReactNode } from "react";
import { operation } from "./api";
import { SessionContext, type SessionContextValue } from "./sessionContext";
import type { ActorInfo, OrientData } from "./types";
import type { AuthState } from "./useAuth";

const ANONYMOUS_ACTOR: ActorInfo = {
  authenticated: false,
  role: "anonymous",
  can_author: false,
};

function useResolvedActor(status: AuthState["status"]): ActorInfo {
  const [resolved, setResolved] = useState<{ status: string; actor: ActorInfo } | null>(null);

  useEffect(() => {
    if (status !== "signedIn" && status !== "local") {
      return;
    }
    let active = true;
    operation<OrientData>("orient")
      .then((data) => {
        if (!active) {
          return;
        }
        const actor = data.actor ?? {
          authenticated: true,
          role: status === "local" ? "author" : "learner",
          can_author: status === "local",
        };
        setResolved({ status, actor });
      })
      .catch(() => {
        if (active) {
          setResolved({
            status,
            actor: { authenticated: true, role: "learner", can_author: false },
          });
        }
      });
    return () => {
      active = false;
    };
  }, [status]);

  if (status === "signedOut" || status === "loading") {
    return ANONYMOUS_ACTOR;
  }
  if (resolved?.status === status) {
    return resolved.actor;
  }
  return { authenticated: true, role: "learner", can_author: false };
}

const NOOP = () => undefined;
const SIGNED_OUT_AUTH: AuthState = { status: "signedOut", username: "", error: null };

function buildSessionValue(
  actor: ActorInfo,
  auth: AuthState,
  signIn: () => void,
  signOut: () => void
): SessionContextValue {
  const isAnonymous = auth.status === "signedOut" || !actor.authenticated;
  const isAuthenticated = !isAnonymous && auth.status !== "loading";
  return {
    status: auth.status,
    username: auth.username,
    error: auth.error,
    isAnonymous,
    isAuthenticated,
    role: isAnonymous ? "anonymous" : actor.role,
    canAuthor: isAuthenticated && actor.can_author,
    signIn,
    signOut,
  };
}

export function SessionProvider({
  auth = SIGNED_OUT_AUTH,
  signIn = NOOP,
  signOut = NOOP,
  override,
  children,
}: {
  auth?: AuthState;
  signIn?: () => void;
  signOut?: () => void;
  override?: SessionContextValue;
  children: ReactNode;
}) {
  const actor = useResolvedActor(override ? "loading" : auth.status);
  const value = useMemo<SessionContextValue>(
    () => override ?? buildSessionValue(actor, auth, signIn, signOut),
    [actor, auth, override, signIn, signOut]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
