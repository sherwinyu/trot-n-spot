import { useState } from 'react';
import { WalkDudley } from '@/components/dudley/WalkDudley';
import { StyleSheet, TouchableOpacity, Image, ScrollView, Switch, Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, View } from '@/components/Themed';
import { AccountLinks } from '@/components/AccountLinks';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useAuth } from '@/hooks/useAuth';
import { useJourney } from '@/hooks/useJourney';
import { confirm, notify } from '@/lib/notify';
import { formatTimer } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useNotifications } from '@/providers/NotificationProvider';
import { WalkReminderSettings } from '@/components/WalkReminderSettings';
import { WalkStartOffset } from '@/lib/journeys';
import { diagnosticsAvailable } from '@/lib/telemetry';

export default function ProfileScreen() {
  const { profile, packs, signOut, refreshProfile, sharing, setSharing } = useAuth();
  const { permission, requestPermission, openSystemSettings } = useNotifications();
  const [pushBusy, setPushBusy] = useState(false);
  const pushEnabled = profile?.push_enabled ?? true;
  const setPushEnabled = async (enabled: boolean) => {
    if (!profile || pushBusy) return;
    setPushBusy(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ push_enabled: enabled })
        .eq('id', profile.id);
      if (error) throw error;
      await refreshProfile();
    } catch (err: any) {
      notify('Error', err.message ?? 'Could not update notifications');
    } finally {
      setPushBusy(false);
    }
  };
  const { activeJourney, startJourney, endJourney, journeyDuration, loading: journeyLoading, isBusy, error: journeyError, refreshJourney } = useJourney();
  const [walkBusy, setWalkBusy] = useState(false);
  const changeWalk = async (minutesAgo: WalkStartOffset = 0) => {
    if (walkBusy || isBusy) return;
    setWalkBusy(true);
    try {
      if (activeJourney) await endJourney();
      else await startJourney(minutesAgo);
    } catch (err: any) {
      notify('Could not save your walk', err.message ?? 'Check your connection and try again.');
    } finally { setWalkBusy(false); }
  };
  const router = useRouter();
  const c = Colors[useColorScheme() ?? 'light'];

  const handleSignOut = () => {
    confirm('Sign Out', 'Are you sure?', async () => {
      try { await signOut(); }
      catch { notify('Could not sign out', 'Check your connection and try again.'); }
    }, 'Sign Out');
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.profileSection}>
        {profile?.avatar_url && (
          <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
        )}
        <Text style={styles.name}>{profile?.display_name ?? 'User'}</Text>
        {packs.map((pack) => (
          <Text key={pack.id} style={styles.partnerText}>
            {pack.name} · {pack.members.length} {pack.members.length === 1 ? 'member' : 'members'}
          </Text>
        ))}
        <TouchableOpacity onPress={() => router.push('/(auth)/packs')}>
          <Text style={styles.managePacksText}>Manage Packs</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.journeySection, { backgroundColor: c.card }]}>
        <Text style={styles.sectionTitle}>Walk</Text>
        {journeyError && (
          <TouchableOpacity accessibilityRole="button" onPress={refreshJourney}>
            <Text style={styles.errorText}>{journeyError} Tap to retry.</Text>
          </TouchableOpacity>
        )}
        <WalkDudley journeyId={activeJourney?.id ?? null} loading={journeyLoading} />
        {activeJourney ? (
          <>
            <Text style={styles.timer}>{formatTimer(journeyDuration)}</Text>
            <TouchableOpacity style={styles.endButton} accessibilityRole="button" disabled={walkBusy || isBusy || journeyLoading} onPress={() => changeWalk()}>
              <Text style={styles.endButtonText}>{walkBusy || isBusy ? 'Saving…' : 'End Walk'}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <TouchableOpacity style={styles.startButton} accessibilityRole="button" disabled={walkBusy || isBusy || journeyLoading} onPress={() => changeWalk()}>
              <Text style={styles.startButtonText}>{walkBusy || isBusy ? 'Saving…' : 'Start Walk'}</Text>
            </TouchableOpacity>
            <Text style={styles.lateLabel}>Already walking? I started…</Text>
            <View style={styles.lateRow}>
              {([10, 20, 30] as const).map((minutes) => (
                <TouchableOpacity key={minutes} accessibilityRole="button" accessibilityLabel={`Start walk ${minutes} minutes ago`}
                  disabled={walkBusy || isBusy || journeyLoading} style={[styles.lateButton, { borderColor: c.border }]}
                  onPress={() => changeWalk(minutes)}>
                  <Text>{minutes} min ago</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}
      </View>

      <WalkReminderSettings />

      {Platform.OS !== 'web' && (
        <View style={[styles.journeySection, { backgroundColor: c.card }]}>
          <Text style={styles.sectionTitle}>Notifications</Text>
          {permission === 'granted' ? (
            <View style={styles.toggleRow}>
              <Text style={styles.toggleLabel}>Pack activity pings</Text>
              <Switch value={pushEnabled} disabled={pushBusy} onValueChange={setPushEnabled} />
            </View>
          ) : permission === 'denied' ? (
            <>
              <Text style={styles.helpText}>Notifications are off in system settings.</Text>
              <TouchableOpacity style={styles.startButton} accessibilityRole="button" onPress={openSystemSettings}>
                <Text style={styles.startButtonText}>Open Settings</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.helpText}>Get a ping when a packmate spots something or finds your quest.</Text>
              <TouchableOpacity style={styles.startButton} accessibilityRole="button" onPress={() => requestPermission()}>
                <Text style={styles.startButtonText}>Enable Notifications</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}

      {diagnosticsAvailable && (
        <View style={[styles.journeySection, { backgroundColor: c.card }]}>
          <View style={styles.toggleRow}>
            <Text style={styles.toggleLabel}>Share diagnostics</Text>
            <Switch accessibilityLabel="Share diagnostics" value={sharing} onValueChange={setSharing} />
          </View>
          <Text style={styles.helpText}>
            Send action names, timings and error categories directly to PostHog for this visit.
            PostHog can see your IP address. We don’t send photos, GPS coordinates or account IDs.
            Turn off anytime.
          </Text>
        </View>
      )}

      <AccountLinks />
      <TouchableOpacity style={styles.signOutButton} onPress={handleSignOut}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  errorText: { color: '#EA4335', textAlign: 'center', marginBottom: 12 },
  lateLabel: { fontSize: 14, color: '#777', marginTop: 20, marginBottom: 10 },
  lateRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, backgroundColor: 'transparent' },
  lateButton: { borderWidth: 1, borderRadius: 8, padding: 10 },
  container: {
    flexGrow: 1,
    padding: 24,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: 32,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    marginBottom: 12,
  },
  name: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  partnerText: {
    fontSize: 14,
    color: '#999',
    marginTop: 4,
  },
  managePacksText: {
    color: '#4285F4',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 10,
  },
  journeySection: {
    alignItems: 'center',
    marginBottom: 32,
    padding: 24,
    backgroundColor: '#f5f5f5',
    borderRadius: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    backgroundColor: 'transparent',
  },
  toggleLabel: {
    fontSize: 16,
  },
  helpText: {
    fontSize: 14,
    color: '#999',
    textAlign: 'center',
    marginBottom: 12,
  },
  timer: {
    fontSize: 48,
    fontWeight: 'bold',
    fontFamily: 'SpaceMono',
    marginBottom: 16,
  },
  startButton: {
    backgroundColor: '#34A853',
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 8,
  },
  startButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  endButton: {
    backgroundColor: '#EA4335',
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 8,
  },
  endButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  signOutButton: {
    padding: 16,
    alignItems: 'center',
    marginTop: 'auto',
  },
  signOutText: {
    color: '#EA4335',
    fontSize: 16,
  },
});
