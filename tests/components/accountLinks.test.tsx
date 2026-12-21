import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Linking, Platform } from 'react-native';
import LoginScreen from '@/app/(auth)/login';
import PacksScreen from '@/app/(auth)/packs';
import ProfileScreen from '@/app/(tabs)/profile';
import { notify } from '@/lib/notify';

jest.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ packs: [] }) }));
jest.mock('@/hooks/useJourney', () => ({ useJourney: () => ({}) }));
jest.mock('expo-router', () => ({ useRouter: () => ({}) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/dudley/WalkDudley', () => ({ WalkDudley: () => null }));
jest.mock('@/components/WalkReminderSettings', () => ({ WalkReminderSettings: () => null }));
jest.mock('@/providers/NotificationProvider', () => ({ useNotifications: () => ({}) }));
jest.mock('@/lib/auth', () => ({}));
jest.mock('@/lib/notify', () => ({ notify: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

const privacy = 'https://policy.example/privacy';
const deletion = 'https://policy.example/delete';
const originalEnv = { ...process.env };

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  Object.assign(process.env, {
    EXPO_PUBLIC_PRIVACY_POLICY_URL: privacy,
    EXPO_PUBLIC_ACCOUNT_DELETION_URL: deletion,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  delete process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL;
  delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL;
  Object.assign(process.env, originalEnv);
});

it.each([LoginScreen, PacksScreen, ProfileScreen])('opens both pages from %p', Screen => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  render(<Screen />);
  fireEvent.press(screen.getByRole('link', { name: 'Privacy policy' }));
  fireEvent.press(screen.getByRole('link', { name: 'Request account deletion' }));
  expect(open.mock.calls).toEqual([[privacy], [deletion]]);
});

it('shows the request URL if Android cannot open the browser', async () => {
  jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No handler'));
  render(<LoginScreen />);
  fireEvent.press(screen.getByText('Request account deletion'));
  await waitFor(() => expect(notify).toHaveBeenCalledWith('Could not open link', deletion));
});

it.each(['', 'invalid', 'http://policy.example', 'javascript:alert(1)'])(
  'omits unavailable or unsafe links (%s)', value => {
    process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL = value;
    delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL;
    render(<LoginScreen />);
    expect(screen.queryByRole('link')).toBeNull();
  },
);
