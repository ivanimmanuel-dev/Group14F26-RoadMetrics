import { useEffect } from 'react';
import { AppState } from 'react-native';
import { retryAnalysisAttemptReports } from '@/storage/cloud-analysis-attempts';

/** Retry only diagnostic reports; never rerun analysis or change a saved score. */
export default function AnalysisReportSync() {
  useEffect(() => {
    let active = AppState.currentState === 'active';
    const sync = () => { if (active) void retryAnalysisAttemptReports().catch(() => undefined); };
    sync();
    const timer = setInterval(sync, 30_000);
    const subscription = AppState.addEventListener('change', status => { active = status === 'active'; sync(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);
  return null;
}
