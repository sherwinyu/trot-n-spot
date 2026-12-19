import { ScrollView, StyleSheet, Switch, TouchableOpacity, Image } from 'react-native';
import { useRouter } from 'expo-router';
import { Text, View } from '@/components/Themed';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useAuth } from '@/hooks/useAuth';
import { useJourney } from '@/hooks/useJourney';
import { confirm } from '@/lib/notify';
import { formatTimer } from '@/lib/format';
import { diagnosticsAvailable } from '@/lib/telemetry';

export default function ProfileScreen() {
  const { profile, packs, signOut, sharing, setSharing } = useAuth();
  const { activeJourney, startJourney, endJourney, journeyDuration } = useJourney();
  const router = useRouter();
  const c = Colors[useColorScheme() ?? 'light'];

  const handleSignOut = () => {
    confirm('Sign Out', 'Are you sure?', signOut, 'Sign Out');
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
        {activeJourney ? (
          <>
            <Text style={styles.timer}>{formatTimer(journeyDuration)}</Text>
            <TouchableOpacity style={styles.endButton} onPress={endJourney}>
              <Text style={styles.endButtonText}>End Walk</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity style={styles.startButton} onPress={startJourney}>
            <Text style={styles.startButtonText}>Start Walk</Text>
          </TouchableOpacity>
        )}
      </View>

      {diagnosticsAvailable && (
        <View style={[styles.diagnostics, { backgroundColor: c.card }]}>
          <View style={styles.heading}>
            <Text style={styles.label}>Share diagnostics</Text>
            <Switch accessibilityLabel="Share diagnostics" value={sharing} onValueChange={setSharing} />
          </View>
          <Text style={styles.description}>
            Share actions, timings and errors with PostHog through our server for this visit.
            No photos, location, account ID or device IP go to PostHog. Turn off anytime.
          </Text>
        </View>
      )}
      <TouchableOpacity style={styles.signOutButton} onPress={handleSignOut}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    padding: 24,
  },
  diagnostics: { borderRadius: 16, padding: 16, marginBottom: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'transparent' },
  label: { flex: 1, fontWeight: '600', fontSize: 16 },
  description: { fontSize: 14, lineHeight: 20, marginTop: 8 },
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
