import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { signInWithGoogle, signOut as authSignOut } from '@/lib/auth';
import { Profile, PackWithMembers } from '@/types/database';
import { clearSignedPhotoUrlCache, hydrateSignedPhotoUrlCache } from '@/lib/signedUrls';
import { cacheClearAll, cacheGet, cacheSet } from '@/lib/offline';
import { resetPrefetchMemory } from '@/lib/prefetch';
import { removePushToken } from '@/lib/notifications';
import { setWalkReminderAccount } from '@/lib/walkReminders';
import { currentVisit, resetVisit, shareDiagnostics, track } from '@/lib/telemetry';

type CachedAccount = {
  profile: Profile;
  packs: PackWithMembers[];
};

type AuthContextType = {
  sharing: boolean;
  setSharing: (enabled: boolean) => void;
  user: User | null;
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  packs: PackWithMembers[];
  packsReady: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  sharing: false,
  setSharing: () => {},
  user: null,
  session: null,
  loading: true,
  profile: null,
  packs: [],
  packsReady: false,
  signIn: async () => {},
  signOut: async () => {},
  refreshProfile: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [packs, setPacks] = useState<PackWithMembers[]>([]);
  // Routing to pack onboarding must wait for a real answer, not an
  // empty initial state — otherwise every launch flashes the screen.
  const [packsReady, setPacksReady] = useState(false);
  const previousUser = useRef<string | undefined>(undefined);
  const [sharing, setSharingState] = useState(false);
  const setSharing = useCallback((enabled: boolean) => {
    if (!user || user.id !== previousUser.current) return;
    setSharingState(shareDiagnostics(enabled ? supabase.functions : undefined));
  }, [user]);

  // React can batch sign-out and sign-in into one render.
  const publishSession = useCallback((next: Session | null) => {
    const userId = next?.user.id;
    if (previousUser.current !== userId) {
      if (previousUser.current) resetVisit(userId ? undefined : 'session_ended');
      setSharingState(false);
      previousUser.current = userId;
      if (userId) track('session_ready');
    }
    setSession(next);
    setUser(next?.user ?? null);
  }, []);

  // Last-good profile + packs, so a cold start with no signal still lands
  // on the feed instead of onboarding or a blank screen.
  const loadCachedAccount = useCallback(async (userId: string) => {
    const cached = await cacheGet<CachedAccount>(`account:${userId}`);
    if (!cached) return;
    setProfile((prev) => prev ?? cached.profile);
    setPacks((prev) => (prev.length > 0 ? prev : cached.packs));
    setPacksReady(true);
  }, []);

  const fetchProfile = useCallback(async (userId: string) => {
    const { log, logFailure } = currentVisit();
    hydrateSignedPhotoUrlCache();
    const cachedLoad = loadCachedAccount(userId);

    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error || !data) {
      logFailure('load_account', error);
      return;
    }
    const nextProfile = data as Profile;
    setProfile(nextProfile);

    const { data: packRows, error: packError } = await supabase
      .from('packs')
      .select('*, pack_members(pack_id, user_id, role, status, joined_at, profile:profiles(*)), pack_invites(code, revoked_at)')
      .order('created_at', { ascending: true });

    if (!packError && packRows) {
      const nextPacks: PackWithMembers[] = packRows.map((row: any) => {
        const { pack_members, pack_invites, ...pack } = row;
        return {
          ...pack,
          members: (pack_members ?? []).filter((m: any) => m.status === 'active'),
          invite_code: (pack_invites ?? []).find((i: any) => !i.revoked_at)?.code ?? null,
        };
      });
      // Let the cache read settle first so it can't overwrite fresh data.
      await cachedLoad;
      setPacks(nextPacks);
      setPacksReady(true);
      cacheSet(`account:${userId}`, { profile: nextProfile, packs: nextPacks });
      log('load_account');
    } else {
      logFailure('load_account', packError);
    }
  }, [loadCachedAccount]);

  useEffect(() => {
    const { log, logFailure } = currentVisit();
    supabase.auth.getSession().then(({ data: { session: s }, error }) => {
      if (error) logFailure('load_session', error);
      else log('load_session', s ? 'succeeded' : 'empty');
      publishSession(s);
      if (s?.user) fetchProfile(s.user.id);
      setLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      publishSession(s);
      if (s?.user) {
        fetchProfile(s.user.id);
      } else {
        setProfile(null);
        setPacks([]);
        setPacksReady(false);
      }
      setLoading(false);
    });

    return () => {
      subscription.unsubscribe();
      resetVisit();
    };
  }, [fetchProfile, publishSession]);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    const { logFailure } = currentVisit();
    // Needs the outgoing session's RLS, so it runs before the sign-out.
    await removePushToken().catch(() => {});
    try {
      await authSignOut();
    } catch (err) {
      logFailure('sign_out', err);
      throw err;
    }
    await setWalkReminderAccount(null).catch((e) => console.warn('reminder cleanup failed', e));
    clearSignedPhotoUrlCache();
    resetPrefetchMemory();
    await cacheClearAll().catch(() => {});
    if (Platform.OS !== 'web') {
      await Promise.allSettled([
        ExpoImage.clearMemoryCache(),
        ExpoImage.clearDiskCache(),
      ]);
    }
    publishSession(null);
    setProfile(null);
    setPacks([]);
    setPacksReady(false);
  }, [publishSession]);

  const refreshProfile = useCallback(async () => {
    if (user) await fetchProfile(user.id);
  }, [user, fetchProfile]);

  return (
    <AuthContext.Provider value={{ user, session, loading, profile, packs, packsReady, signIn, signOut, refreshProfile, sharing, setSharing }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

// Convenience lookups over the packs list, for feed cards and quest
// detail ("For Nadia", "Found by Dave", pack name labels).
export function usePackLookups() {
  const { packs } = useAuth();
  return useMemo(() => {
    const memberNames: Record<string, string> = {};
    const packNames: Record<string, string> = {};
    for (const pack of packs) {
      packNames[pack.id] = pack.name;
      for (const member of pack.members) {
        if (member.profile) memberNames[member.user_id] = member.profile.display_name;
      }
    }
    return { memberNames, packNames };
  }, [packs]);
}
