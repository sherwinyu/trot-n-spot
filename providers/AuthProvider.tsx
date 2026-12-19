import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { signInWithGoogle, signOut as authSignOut } from '@/lib/auth';
import { Profile, PackWithMembers } from '@/types/database';
import { clearSignedPhotoUrlCache } from '@/lib/signedUrls';
import { operationLog, shareDiagnostics } from '@/lib/telemetry';

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  profile: Profile | null;
  packs: PackWithMembers[];
  packsReady: boolean;
  sharing: boolean;
  setSharing: (enabled: boolean) => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  profile: null,
  packs: [],
  packsReady: false,
  sharing: false,
  setSharing: () => {},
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
  const [sharing, setSharingState] = useState(false);
  const account = useRef<string | undefined>(undefined);
  const setSharing = useCallback((enabled: boolean) => {
    shareDiagnostics(enabled ? supabase.functions : undefined);
    setSharingState(enabled);
  }, []);
  const publishSession = useCallback((next: Session | null) => {
    if (account.current !== next?.user.id) setSharing(false);
    account.current = next?.user.id;
    setSession(next);
    setUser(next?.user ?? null);
  }, [setSharing]);

  const fetchProfile = useCallback(async (userId: string) => {
    const log = operationLog('load_account');
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();

    if (error || !data) return log('failed', error);
    setProfile(data as Profile);

    const { data: packRows, error: packError } = await supabase
      .from('packs')
      .select('*, pack_members(pack_id, user_id, role, status, joined_at, profile:profiles(*)), pack_invites(code, revoked_at)')
      .order('created_at', { ascending: true });

    if (!packError && packRows) {
      setPacks(
        packRows.map((row: any) => {
          const { pack_members, pack_invites, ...pack } = row;
          return {
            ...pack,
            members: (pack_members ?? []).filter((m: any) => m.status === 'active'),
            invite_code: (pack_invites ?? []).find((i: any) => !i.revoked_at)?.code ?? null,
          };
        })
      );
      setPacksReady(true);
      log('succeeded');
    } else {
      log('failed', packError);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: s } }) => {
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
      shareDiagnostics();
    };
  }, [fetchProfile, publishSession]);

  const signIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    const log = operationLog('sign_out');
    try {
      await authSignOut();
    } catch (error) {
      log('failed', error);
      throw error;
    }
    publishSession(null);
    clearSignedPhotoUrlCache();
    if (Platform.OS !== 'web') {
      await Promise.allSettled([
        ExpoImage.clearMemoryCache(),
        ExpoImage.clearDiskCache(),
      ]);
    }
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
