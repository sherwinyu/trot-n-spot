import { supabase } from '@/lib/supabase';
import { withOperationLog } from '@/lib/telemetry';

export { signInWithGoogle } from '@/lib/googleAuth';

export function signInWithEmail(email: string, password: string) {
  return withOperationLog('email_sign_in', async () => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  });
}

export function signUpWithEmail(email: string, password: string) {
  return withOperationLog('email_sign_up', async () => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
  });
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
