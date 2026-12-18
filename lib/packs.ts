import { supabase } from '@/lib/supabase';
import { currentVisit } from '@/lib/telemetry';

type PackRequest =
  | ['create_pack', { p_name: string }]
  | ['join_pack', { p_code: string }]
  | ['leave_pack', { p_pack_id: string }];

export async function packRpc(...[operation, params]: PackRequest) {
  const { log, logFailure, reportFailure, track } = currentVisit();
  try {
    const result = await supabase.rpc(operation, params);
    if (result.error) {
      if (operation === 'leave_pack') logFailure(operation, result.error);
      else reportFailure(operation, result.error);
    } else if (result.data?.error) {
      log(operation, 'rejected');
    } else {
      log(operation);
      if (operation !== 'leave_pack') track(operation === 'create_pack' ? 'pack_created' : 'pack_joined');
    }
    return result;
  } catch (err) {
    logFailure(operation, err);
    throw err;
  }
}
