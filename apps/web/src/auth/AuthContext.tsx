import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Permissions } from '@accounting/shared';
import { api, renewSession, setAccessToken, SESSION_ENDED_EVENT, SESSION_RENEWED_EVENT, SETUP_REQUIRED_EVENT, type SessionPayload } from '@/lib/apiClient';
import { markSignedOut } from '@/lib/idleSession';

export type Role = 'firm_admin' | 'accountant' | 'staff' | 'viewer' | 'client';

/** One of the firm's own roles (docs/specs/2026-11-09-custom-roles-design.md). */
export type CustomRole = { id: string; name: string; permissions: Permissions };

export type AuthUser = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  firm_id: string;
  /** False when a firm admin has switched payroll off for this login. */
  payroll_access?: boolean;
  /**
   * Steps left before the app opens: choosing one's own password (it was made
   * by a firm admin), setting up the second step (the firm requires it).
   */
  setup_required?: Array<'password' | 'two_step'>;
  /** The browser signs out after this many minutes with nothing done (the firm's setting). */
  idle_sign_out_minutes?: number;
  /** The login's own role when it is one of the firm's; `role` is then staff. */
  custom_role?: CustomRole | null;
};
export type AuthBusiness = {
  id: string; name: string; role_override: Role | null;
  /** One of the firm's own roles for this company, in place of `role_override`. */
  custom_role?: CustomRole | null;
  /** First month of the company's fiscal year, 1 to 12. See lib/fiscalYear.ts. */
  fiscal_year_start_month?: number;
};

/** What every sign-in route answers with. */
export type SignInPayload = { access_token: string; user: AuthUser; businesses?: AuthBusiness[] };

type AuthState = {
  status: 'loading' | 'authenticated' | 'anonymous';
  user: AuthUser | null;
  businesses: AuthBusiness[];
  /** `code` is the 6-digit second step, for a login that has it on. */
  login: (email: string, password: string, code?: string) => Promise<void>;
  /** Takes a sign-in answer from another route (a code, a passkey) as the session. */
  adoptSignIn: (data: SignInPayload) => void;
  /** Sets the password on an invited login and signs it straight in. */
  acceptInvitation: (token: string, password: string, fullName?: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  /** Renews the session, so a step just done (a new password, the second step) takes effect. */
  renew: () => Promise<void>;
};

export const AuthContext = createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthState['status']>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [businesses, setBusinesses] = useState<AuthBusiness[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const me = await api.get('/me');
        setUser(me.data.user);
        setBusinesses(me.data.businesses ?? []);
        setStatus('authenticated');
      } catch { setStatus('anonymous'); }
    })();
  }, []);

  const login = useCallback(async (email: string, password: string, code?: string) => {
    const r = await api.post('/auth/login', { email, password, ...(code ? { code } : {}) });
    setAccessToken(r.data.access_token);
    setUser(r.data.user);
    setBusinesses(r.data.businesses ?? []);
    setStatus('authenticated');
  }, []);

  const adoptSignIn = useCallback((data: SignInPayload) => {
    setAccessToken(data.access_token);
    setUser(data.user);
    setBusinesses(data.businesses ?? []);
    setStatus('authenticated');
  }, []);

  const acceptInvitation = useCallback(async (token: string, password: string, fullName?: string) => {
    const r = await api.post('/auth/accept-invitation', { token, password, ...(fullName ? { full_name: fullName } : {}) });
    setAccessToken(r.data.access_token);
    setUser(r.data.user);
    setBusinesses(r.data.businesses ?? []);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } finally {
      setAccessToken(null);
      setUser(null);
      setBusinesses([]);
      setStatus('anonymous');
    }
  }, []);

  // Re-fetch the current user + business access (e.g. after adding a client).
  const refresh = useCallback(async () => {
    const me = await api.get('/me');
    setUser(me.data.user);
    setBusinesses(me.data.businesses ?? []);
  }, []);

  const renew = useCallback(async () => {
    const out = await renewSession();
    if (!out) {
      setUser(null);
      setBusinesses([]);
      setStatus('anonymous');
      return;
    }
    setUser(out.user as AuthUser);
    setBusinesses((out.businesses as AuthBusiness[] | undefined) ?? []);
  }, []);

  // Renewed in the background (a firm admin changed this login's role, say):
  // the menu follows what the session now says.
  useEffect(() => {
    const onRenewed = (event: Event) => {
      const detail = (event as CustomEvent<SessionPayload>).detail;
      if (!detail?.user) return;
      setUser(detail.user as AuthUser);
      setBusinesses((detail.businesses as AuthBusiness[] | undefined) ?? []);
    };
    window.addEventListener(SESSION_RENEWED_EVENT, onRenewed);
    return () => window.removeEventListener(SESSION_RENEWED_EVENT, onRenewed);
  }, []);

  // The API refused a call because the login has steps left: show them.
  useEffect(() => {
    const onSetup = () => { void refresh().catch(() => undefined); };
    window.addEventListener(SETUP_REQUIRED_EVENT, onSetup);
    return () => window.removeEventListener(SETUP_REQUIRED_EVENT, onSetup);
  }, [refresh]);

  // The session ended while the app was open (12 hours were up, a new password
  // elsewhere, a firm admin signed it out): to the sign-in page, saying why,
  // instead of every page failing. Not on a first visit, when there was none.
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    const onEnded = () => {
      if (statusRef.current !== 'authenticated') return;
      markSignedOut('Your session ended. Sign in again to carry on.');
      setUser(null);
      setBusinesses([]);
      setStatus('anonymous');
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  const value = useMemo<AuthState>(() => ({ status, user, businesses, login, adoptSignIn, acceptInvitation, logout, refresh, renew }),
    [status, user, businesses, login, adoptSignIn, acceptInvitation, logout, refresh, renew]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
