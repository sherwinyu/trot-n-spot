import { supabase } from '@/lib/supabase';
import { operationLog } from '@/lib/telemetry';

type PackRequest =
  | ['create_pack', { p_name: string }]
  | ['join_pack', { p_code: string }]
  | ['leave_pack', { p_pack_id: string }];

export async function packRpc(...[operation, params]: PackRequest) {
  const log = operationLog(operation);
  try {
    const result = await supabase.rpc(operation, params);
    log(result.error ? 'failed' : result.data?.error ? 'rejected' : 'succeeded', result.error);
    return result;
  } catch (error) {
    log('failed', error);
    throw error;
  }
}
