import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { ErrorBoundary as RouterErrorBoundary, ErrorBoundaryProps, Slot, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { LogBox } from 'react-native';

import { useColorScheme } from '@/components/useColorScheme';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { SyncProvider } from '@/providers/SyncProvider';
import { NotificationProvider } from '@/providers/NotificationProvider';
import { JourneyProvider } from '@/providers/JourneyProvider';
import { reportFailure, resetVisit, track, trackScreen } from '@/lib/telemetry';

export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => reportFailure('render', props.error), [props.error]);
  return <RouterErrorBoundary {...props} />;
}

// expo-router's initial deep-link resolver can call setState on a component
// that unmounted during the first navigation, emitting a benign dev-only
// warning. Suppress just that message so it doesn't clutter the LogBox or
// intercept taps during on-device UI automation.
LogBox.ignoreLogs([
  "Can't perform a React state update on a component that hasn't mounted yet",
]);

SplashScreen.preventAutoHideAsync();

function AuthGate() {
  const { session, loading, packs, packsReady } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const userId = session?.user.id;
  const previousUser = useRef<string | undefined>(undefined);
  const route = segments.join('/');
  const lastScreen = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (loading || previousUser.current === userId) return;
    if (previousUser.current) {
      resetVisit();
      lastScreen.current = undefined;
    }
    previousUser.current = userId;
    if (userId) track('session_ready');
  }, [loading, userId]);

  useEffect(() => {
    if (loading) return;

    const firstSegment = segments[0];
    const secondSegment = (segments as string[])[1] as string | undefined;
    const inAuthGroup = firstSegment === '(auth)';
    // Let the callback exchange its code before any auth redirect, including cold starts.
    if ((firstSegment as string) === 'auth' && secondSegment === 'callback') return;

    if (!session) {
      if (!inAuthGroup) return router.replace('/(auth)/login');
    } else if (!packsReady) {
      // Hold position until the packs fetch answers — routing on the
      // empty initial state would flash the onboarding screen.
      return;
    } else if (packs.length === 0) {
      if (secondSegment !== 'packs') return router.replace('/(auth)/packs');
    } else {
      // The packs screen stays reachable (create/join/manage) even
      // once you have packs; everything else in (auth) bounces home.
      if (inAuthGroup && secondSegment !== 'packs') return router.replace('/(tabs)');
    }
    if (lastScreen.current !== route) {
      lastScreen.current = route;
      trackScreen(route);
    }
  }, [session, loading, packs, packsReady, segments, route]);

  return <Slot />;
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });
  const colorScheme = useColorScheme();

  useEffect(() => track('app_opened'), []);

  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);

  if (!loaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AuthProvider>
          <SyncProvider>
            <JourneyProvider>
              <NotificationProvider>
                <AuthGate />
              </NotificationProvider>
            </JourneyProvider>
          </SyncProvider>
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
