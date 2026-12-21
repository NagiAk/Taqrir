"use client";

import { clearOutbox } from "./answer-outbox";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ACCESS_ERRORS,
  ApiError,
  apiFetch,
  isChallenge,
  type MfaChallenge,
  type Organization,
  type Profession,
  type OrgKind,
  type Session,
  type User,
} from "./api";

export type RegisterInput = {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  phone: string;
  profession: Profession;
  organization: { name: string; kind: OrgKind; city?: string };
};

type AuthState =
  | { status: "loading"; user: null }
  | { status: "anonymous"; user: null }
  | { status: "authenticated"; user: User };

type AuthContextValue = AuthState & {
  login: (email: string, password: string) => Promise<MfaChallenge | null>;
  completeMfa: (mfaToken: string, code: string) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  startDemo: () => Promise<void>;
  logout: () => Promise<void>;
  authFetch: <T>(
    path: string,
    init?: Parameters<typeof apiFetch>[1],
  ) => Promise<T>;
  getToken: () => Promise<string | null>;
  reloadUser: () => Promise<void>;
  org: Organization | null;
  switchOrg: (organizationId: string) => void;
  startSession: (session: Session) => void;
  impersonation: Impersonation | null;
  startImpersonation: (userId: string, reason: string) => Promise<void>;
  stopImpersonation: () => Promise<void>;
};

export type Impersonation = {
  id: string;
  reason: string;
  expiresAt: string;
  startedAt: string;
  admin: { firstName: string; lastName: string };
};

/** The support access token, kept per tab: other tabs stay in the admin's own account. */
const IMPERSONATION_KEY = "taqrir.impersonation";
const storedImpersonation = (): string | null => {
  if (typeof window === "undefined") return null;
  const token = window.sessionStorage.getItem(IMPERSONATION_KEY);
  if (token && tokenExpiresAt(token) > Date.now()) return token;
  window.sessionStorage.removeItem(IMPERSONATION_KEY);
  return null;
};

const ORG_KEY = "taqrir.organizationId";

function pickOrg(user: User | null): string | null {
  if (!user?.organizations.length) return null;
  const stored =
    typeof window === "undefined" ? null : window.localStorage.getItem(ORG_KEY);
  return (
    user.organizations.find((o) => o.id === stored)?.id ??
    user.organizations[0].id
  );
}

const AuthContext = createContext<AuthContextValue | null>(null);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One refresh at a time per tab. React's dev double-mount and parallel 401s share it;
// sending the same refresh token twice would be treated as a replay by the API.
let refreshInFlight: Promise<Session | null> | null = null;

function refreshSession(): Promise<Session | null> {
  refreshInFlight ??= (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await apiFetch<Session>("/auth/refresh", { method: "POST" });
      } catch (err) {
        // Another tab rotated the token first; its new cookie is already in the browser.
        if (err instanceof ApiError && err.code === "refresh_race") {
          await sleep(200 * (attempt + 1));
          continue;
        }
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    }
    return null;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

function tokenExpiresAt(token: string): number {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")),
    ) as { exp?: number };
    return (payload.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    status: "loading",
    user: null,
  });
  const tokenRef = useRef<string | null>(null);
  const orgRef = useRef<string | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [impersonation, setImpersonation] = useState<Impersonation | null>(
    null,
  );
  const impersonatingRef = useRef(false);

  const applySession = useCallback((session: Session | null) => {
    impersonatingRef.current = false;
    setImpersonation(null);
    window.sessionStorage.removeItem(IMPERSONATION_KEY);
    tokenRef.current = session?.accessToken ?? null;
    orgRef.current = pickOrg(session?.user ?? null);
    setOrgId(orgRef.current);
    setState(
      session
        ? { status: "authenticated", user: session.user }
        : { status: "anonymous", user: null },
    );
  }, []);

  const enterImpersonation = useCallback(async (token: string) => {
    const [me, details] = await Promise.all([
      apiFetch<User>("/auth/me", { token }),
      apiFetch<Impersonation | null>("/auth/impersonation", { token }),
    ]);
    if (!details) throw new Error("not a support access");
    window.sessionStorage.setItem(IMPERSONATION_KEY, token);
    impersonatingRef.current = true;
    tokenRef.current = token;
    orgRef.current = me.organizations[0]?.id ?? null;
    setOrgId(orgRef.current);
    setImpersonation(details);
    setState({ status: "authenticated", user: me });
  }, []);

  /** Back to the admin's own account (their refresh cookie was never touched). */
  const leaveImpersonation = useCallback(async () => {
    const session = await refreshSession().catch(() => null);
    applySession(session);
  }, [applySession]);

  useEffect(() => {
    let cancelled = false;
    const support = storedImpersonation();
    (async () => {
      if (support) {
        const ok = await enterImpersonation(support).then(
          () => true,
          () => false,
        );
        if (ok) return;
      }
      const session = await refreshSession().catch(() => null);
      if (!cancelled) applySession(session);
    })();
    return () => {
      cancelled = true;
    };
  }, [applySession, enterImpersonation]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await apiFetch<Session | MfaChallenge>("/auth/login", {
        method: "POST",
        body: { email, password },
      });
      if (isChallenge(result)) return result;
      applySession(result);
      return null;
    },
    [applySession],
  );

  const completeMfa = useCallback(
    async (mfaToken: string, code: string) => {
      applySession(
        await apiFetch<Session>("/auth/login/2fa", {
          method: "POST",
          body: { mfaToken, code },
        }),
      );
    },
    [applySession],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      applySession(
        await apiFetch<Session>("/auth/register", {
          method: "POST",
          body: input,
        }),
      );
    },
    [applySession],
  );

  const startDemo = useCallback(async () => {
    applySession(await apiFetch<Session>("/demo", { method: "POST" }));
  }, [applySession]);

  const logout = useCallback(async () => {
    // Inside a support access, "sign out" only leaves it: the refresh cookie is the admin's.
    if (impersonatingRef.current) {
      await apiFetch("/auth/impersonation/end", {
        method: "POST",
        token: tokenRef.current,
      }).catch(() => undefined);
      return leaveImpersonation();
    }
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      await clearOutbox();
      applySession(null);
    }
  }, [applySession, leaveImpersonation]);

  const authFetch = useCallback(
    async <T,>(path: string, init: Parameters<typeof apiFetch>[1] = {}) => {
      const withOrg = () => {
        const headers = new Headers(init.headers);
        if (orgRef.current) headers.set("x-organization-id", orgRef.current);
        return { ...init, headers };
      };
      try {
        return await apiFetch<T>(path, {
          ...withOrg(),
          token: tokenRef.current,
        });
      } catch (err) {
        if (
          err instanceof ApiError &&
          err.status === 403 &&
          err.code &&
          ACCESS_ERRORS.includes(err.code)
        ) {
          apiFetch<User>("/auth/me", { token: tokenRef.current })
            .then((me) => setState({ status: "authenticated", user: me }))
            .catch(() => undefined);
        }
        if (!(err instanceof ApiError) || err.status !== 401) throw err;
        if (impersonatingRef.current) {
          await leaveImpersonation();
          throw err;
        }
        const session = await refreshSession().catch(() => null);
        applySession(session);
        if (!session) throw err;
        return apiFetch<T>(path, { ...withOrg(), token: session.accessToken });
      }
    },
    [applySession, leaveImpersonation],
  );

  const getToken = useCallback(async () => {
    const token = tokenRef.current;
    if (token && tokenExpiresAt(token) - Date.now() > 60_000) return token;
    if (impersonatingRef.current) {
      if (token && tokenExpiresAt(token) > Date.now()) return token;
      await leaveImpersonation();
      return tokenRef.current;
    }
    const session = await refreshSession().catch(() => null);
    applySession(session);
    return session?.accessToken ?? null;
  }, [applySession, leaveImpersonation]);

  const reloadUser = useCallback(async () => {
    const me = await authFetch<User>("/auth/me");
    orgRef.current = me.organizations.some((o) => o.id === orgRef.current)
      ? orgRef.current
      : pickOrg(me);
    setOrgId(orgRef.current);
    setState({ status: "authenticated", user: me });
  }, [authFetch]);

  const switchOrg = useCallback((organizationId: string) => {
    if (!impersonatingRef.current)
      window.localStorage.setItem(ORG_KEY, organizationId);
    orgRef.current = organizationId;
    setOrgId(organizationId);
  }, []);

  const startImpersonation = useCallback(
    async (userId: string, reason: string) => {
      const res = await authFetch<{ accessToken: string }>(
        `/admin/accounts/${userId}/impersonate`,
        { method: "POST", body: { reason } },
      );
      await enterImpersonation(res.accessToken);
    },
    [authFetch, enterImpersonation],
  );

  const stopImpersonation = useCallback(async () => {
    if (!impersonatingRef.current) return;
    await apiFetch("/auth/impersonation/end", {
      method: "POST",
      token: tokenRef.current,
    }).catch(() => undefined);
    await leaveImpersonation();
  }, [leaveImpersonation]);

  const org = state.user?.organizations.find((o) => o.id === orgId) ?? null;

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      login,
      completeMfa,
      register,
      startDemo,
      logout,
      authFetch,
      getToken,
      reloadUser,
      org,
      switchOrg,
      startSession: applySession,
      impersonation,
      startImpersonation,
      stopImpersonation,
    }),
    [
      state,
      login,
      completeMfa,
      register,
      startDemo,
      logout,
      authFetch,
      getToken,
      reloadUser,
      org,
      switchOrg,
      applySession,
      impersonation,
      startImpersonation,
      stopImpersonation,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
