import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import { createAnalysisAttemptReports } from '@/lib/analysis-attempts';

async function currentOwner() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.user.id ?? '';
}
export const analysisAttemptReports = createAnalysisAttemptReports({
  storage: AsyncStorage,
  currentOwner,
  uuid: randomUUID,
  async report(owner, attempt) {
    if ((await currentOwner()) !== owner) throw Error('The account changed.');
    const { data, error } = await supabase.rpc('report_analysis_attempt', { payload: attempt });
    if (error) throw new Error(error.message);
    return data === true;
  },
});
export async function retryAnalysisAttemptReports() {
  const owner = await currentOwner();
  if (owner) await analysisAttemptReports.flush(owner);
}
