import { useEffect, useState } from 'react';

import { StateMessage } from '@/components/trips/state-message';
import { cloudTripAnalysis } from '@/storage/cloud-trip-analysis';
import { savedTripAnalysis } from '@/storage/cloud-trips';
import type { SavedTripAnalysisOutcome } from '@/storage/saved-trip-analysis';

type Status = 'loading' | 'missing' | 'pending' | 'complete' | 'insufficient-data' | 'failed' | 'load-failed';

const messages: Record<Status, { title: string; message: string }> = {
  loading: { title: 'Checking analysis', message: 'Looking for a saved result.' },
  missing: { title: 'No saved analysis', message: 'Analyze this trip to save its result.' },
  pending: { title: 'Analyzing trip', message: 'You can still review the trip while its analysis is saved.' },
  complete: { title: 'Analysis saved', message: 'The score and driving events are saved for this trip.' },
  'insufficient-data': { title: 'Score unavailable', message: 'The analysis was saved, but this trip did not have enough usable data for a score.' },
  failed: { title: 'Analysis could not be saved', message: 'The trip is still saved. You can retry its analysis.' },
  'load-failed': { title: 'Analysis status unavailable', message: 'The saved trip is available. Try loading its analysis status again.' },
};

export function TripAnalysisStatus({ profileId, tripId }: { profileId: string; tripId: string }) {
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);
  const [retryResult, setRetryResult] = useState<Promise<SavedTripAnalysisOutcome> | null>(null);

  useEffect(() => {
    let active = true;

    async function readStatus() {
      try {
        let pending = retryResult ?? savedTripAnalysis.getPending(profileId, tripId);
        if (!pending) {
          const result = await cloudTripAnalysis.getAnalysis(profileId, tripId);
          if (!active) return;
          pending = savedTripAnalysis.getPending(profileId, tripId);
          if (!pending) {
            setStatus(result?.status ?? 'missing');
            return;
          }
        }
        if (!active) return;
        setStatus('pending');
        const result = await pending;
        if (active) setStatus(result.status);
      } catch {
        if (active) setStatus('load-failed');
      }
    }

    void readStatus();
    return () => { active = false; };
  }, [profileId, tripId, attempt, retryResult]);

  function runAnalysis() {
    setStatus('pending');
    const result = savedTripAnalysis.getPending(profileId, tripId)
      ?? savedTripAnalysis.enqueue(profileId, tripId);
    setRetryResult(result);
  }

  function refresh() {
    setStatus('loading');
    setRetryResult(null);
    setAttempt(value => value + 1);
  }

  const actionLabel = status === 'missing' ? 'Analyze trip'
    : status === 'failed' ? 'Retry analysis'
    : status === 'load-failed' ? 'Try again' : undefined;

  return (
    <StateMessage
      {...messages[status]}
      isError={status === 'failed' || status === 'load-failed'}
      actionLabel={actionLabel}
      onAction={status === 'load-failed' ? refresh : runAnalysis}
    />
  );
}
