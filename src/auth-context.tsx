/**
 * Signed-in state for the app.
 *
 * Modelled as a state machine because "signed in" is not one state: a new
 * account exists in Neon Auth before it has a profile row, and a user with no
 * username cannot own climbs (every table keys off profiles.user_id). Routing
 * needs to tell those apart, so they are named rather than inferred from a
 * scattering of null checks.
 */
import React, {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createAuth, AuthError, type AuthUser, type Storage } from './auth.ts';
import { createApi, ApiError, type Api } from './api.ts';

export type Profile = {
  user_id: string;
  username: string;
  display_name: string | null;
};

export type AuthStatus =
  | 'loading'        // still working out who, if anyone, is signed in
  | 'signed-out'
  | 'needs-username' // authenticated, but no profile row yet
  | 'ready';

type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  profile: Profile | null;
  api: Api;
  /** Reads public data as a stranger would. See `publicApi` below. */
  publicApi: Api;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signOut: () => Promise<void>;
  claimUsername: (username: string) => Promise<void>;
  changeUsername: (username: string) => Promise<void>;
  usernameTaken: (username: string) => Promise<boolean>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const asyncStorage: Storage = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
  removeItem: (k) => AsyncStorage.removeItem(k),
};

/** The database enforces this too; checking here buys a decent message. */
export const USERNAME_RULE = /^[a-z0-9_]{3,30}$/;

export function describeUsernameProblem(input: string): string | null {
  const v = input.trim();
  if (v.length === 0) return 'Pick a username.';
  if (v.length < 3) return 'At least 3 characters.';
  if (v.length > 30) return 'At most 30 characters.';
  if (v !== v.toLowerCase()) return 'Lower case only.';
  if (!USERNAME_RULE.test(v)) return 'Letters, numbers and underscores only.';
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);

  const auth = useMemo(() => createAuth({
    baseUrl: process.env.EXPO_PUBLIC_NEON_AUTH_BASE_URL ?? '',
    storage: asyncStorage,
  }), []);

  const api = useMemo(() => createApi({
    baseUrl: process.env.EXPO_PUBLIC_NEON_DATA_API_URL ?? '',
    getToken: () => auth.getToken(),
  }), [auth]);

  // Always the guest token, even when signed in. A public profile should
  // show what a stranger sees, so looking at your own is a true preview
  // rather than a view through your own permissions.
  const publicApi = useMemo(() => createApi({
    baseUrl: process.env.EXPO_PUBLIC_NEON_DATA_API_URL ?? '',
    getToken: () => auth.getGuestToken(),
  }), [auth]);

  // Guards against a slow request from a previous identity landing after a
  // newer one and resurrecting the wrong user.
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    const current = await auth.currentUser();
    if (mine !== generation.current) return;

    if (!current) {
      setUser(null);
      setProfile(null);
      setStatus('signed-out');
      return;
    }
    setUser(current);

    try {
      const row = await api.selectOne<Profile>('profiles', {
        select: 'user_id,username,display_name',
        where: { user_id: `eq.${current.id}` },
      });
      if (mine !== generation.current) return;
      setProfile(row);
      setStatus(row ? 'ready' : 'needs-username');
    } catch (err) {
      if (mine !== generation.current) return;
      // A profile we cannot read is not the same as one that is absent.
      // Sending the user to "pick a username" here would make them collide
      // with their own existing row, so treat it as signed out instead.
      if (err instanceof ApiError && err.isPermission) {
        setUser(null);
        setProfile(null);
        setStatus('signed-out');
      } else {
        setProfile(null);
        setStatus('needs-username');
      }
    }
  }, [auth, api]);

  useEffect(() => { void load(); }, [load]);

  const signIn = useCallback(async (email: string, password: string) => {
    await auth.signIn(email.trim(), password);
    await load();
  }, [auth, load]);

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    await auth.signUp(email.trim(), password, name.trim());
    await load();
  }, [auth, load]);

  const signOut = useCallback(async () => {
    generation.current++;
    await auth.signOut();
    setUser(null);
    setProfile(null);
    setStatus('signed-out');
  }, [auth]);

  const claimUsername = useCallback(async (username: string) => {
    const current = user ?? (await auth.currentUser());
    if (!current) throw new Error('Not signed in.');
    const value = username.trim().toLowerCase();
    const problem = describeUsernameProblem(value);
    if (problem) throw new Error(problem);

    try {
      const [row] = await api.insert<Profile>('profiles', {
        user_id: current.id,
        username: value,
      });
      setProfile(row);
      setStatus('ready');
    } catch (err) {
      // 409 is the unique index doing its job; say so in plain words rather
      // than surfacing a Postgres conflict.
      if (err instanceof ApiError && err.status === 409) {
        throw new Error(`"${value}" is taken. Try another.`);
      }
      throw err;
    }
  }, [api, auth, user]);

  /**
   * Is this handle already somebody's? Profiles are readable by anyone,
   * which is what makes a username page shareable and what makes this
   * check possible from the client. It is advice, not a guarantee: the
   * unique index is the thing that actually decides, and between this
   * answer and the write somebody else can take it.
   */
  const usernameTaken = useCallback(async (username: string) => {
    const value = username.trim().toLowerCase();
    if (!value) return false;
    // public_profiles, not profiles. Since 006 the base table returns only
    // your own row, so asking it whether a name is taken would answer "no"
    // for every name but your own — and the claim would then fail on the
    // unique index with a far worse message. The view lists every username
    // and is readable without an account, which is also what claiming one
    // during sign-up needs.
    const row = await api.selectOne<{ user_id: string }>('public_profiles', {
      select: 'user_id',
      where: { username: `eq.${value}` },
    });
    return row !== null && row.user_id !== user?.id;
  }, [api, user]);

  /**
   * Change the handle on an existing profile.
   *
   * The old one is released, not reserved: anyone can take it afterwards,
   * and a link to it will then point at a stranger. The screen says so.
   */
  const changeUsername = useCallback(async (username: string) => {
    const current = user ?? (await auth.currentUser());
    if (!current) throw new Error('Not signed in.');
    const value = username.trim().toLowerCase();
    const problem = describeUsernameProblem(value);
    if (problem) throw new Error(problem);
    if (profile && value === profile.username.toLowerCase()) return;

    try {
      const rows = await api.update<Profile>(
        'profiles',
        { user_id: `eq.${current.id}` },
        { username: value, updated_at: new Date().toISOString() },
      );
      // RLS makes a forbidden update a no-op rather than an error.
      if (rows.length === 0) throw new Error('That profile is not yours to change.');
      setProfile(p => (p ? { ...p, username: value } : p));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        throw new Error(`"${value}" is taken. Try another.`);
      }
      throw err;
    }
  }, [api, auth, user, profile]);

  const value = useMemo<AuthContextValue>(() => ({
    status, user, profile, api, publicApi, signIn, signUp, signOut, claimUsername,
    changeUsername, usernameTaken, refresh: load,
  }), [status, user, profile, api, publicApi, signIn, signUp, signOut, claimUsername,
      changeUsername, usernameTaken, load]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider');
  return ctx;
}

/** Turns an error from any of the above into something worth showing. */
export function authMessage(err: unknown): string {
  if (err instanceof AuthError) {
    if (err.status === 401) return 'That email and password do not match.';
    if (err.code === 'USER_ALREADY_EXISTS') return 'That email already has an account. Sign in instead.';
    if (err.code === 'PASSWORD_TOO_SHORT') return 'Passwords need at least 8 characters.';
    return err.message;
  }
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong.';
}
