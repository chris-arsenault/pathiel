import { createContext, useContext } from "react";
import type { ActorRole } from "./types";
import type { AuthState } from "./useAuth";

export type SessionContextValue = {
  status: AuthState["status"];
  username: string;
  error: string | null;
  isAnonymous: boolean;
  isAuthenticated: boolean;
  role: ActorRole;
  canAuthor: boolean;
  signIn: () => void;
  signOut: () => void;
};

const NOOP = () => undefined;

export const DEFAULT_SESSION: SessionContextValue = {
  status: "local",
  username: "Local workspace",
  error: null,
  isAnonymous: false,
  isAuthenticated: true,
  role: "author",
  canAuthor: true,
  signIn: NOOP,
  signOut: NOOP,
};

export const SessionContext = createContext<SessionContextValue>(DEFAULT_SESSION);

export function useSession(): SessionContextValue {
  return useContext(SessionContext);
}
