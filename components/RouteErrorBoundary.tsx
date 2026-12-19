import { ErrorBoundary as RouterErrorBoundary, ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { reportFailure } from '@/lib/telemetry';

// Catch screen failures below AuthProvider so the visit is still active.
export function ErrorBoundary(props: ErrorBoundaryProps) {
  useEffect(() => reportFailure('render', props.error), [props.error]);
  return <RouterErrorBoundary {...props} />;
}
