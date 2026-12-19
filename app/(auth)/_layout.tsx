import { Stack } from 'expo-router';

export { ErrorBoundary } from '@/components/RouteErrorBoundary';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} />
  );
}
