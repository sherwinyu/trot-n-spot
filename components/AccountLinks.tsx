import { Linking, Platform, StyleSheet, TouchableOpacity } from 'react-native';
import { Text } from '@/components/Themed';
import { notify } from '@/lib/notify';

function AccountLink({ label, url }: { label: string; url?: string }) {
  if (!url) return null;
  try {
    const page = new URL(url);
    if (page.protocol !== 'https:' || page.username || page.password) return null;
    url = page.href;
  } catch {
    return null;
  }

  return (
    <TouchableOpacity
      accessibilityRole="link"
      style={styles.link}
      onPress={() => Linking.openURL(url).catch(() => notify('Could not open link', url))}
    >
      <Text style={styles.label}>{label}</Text>
    </TouchableOpacity>
  );
}

export function AccountLinks() {
  if (Platform.OS !== 'android') return null;
  return (
    <>
      <AccountLink label="Privacy policy" url={process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL} />
      <AccountLink label="Request account deletion" url={process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL} />
    </>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  label: { textDecorationLine: 'underline', fontSize: 16 },
});
