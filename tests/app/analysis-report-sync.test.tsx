import { act, cleanup, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import AnalysisReportSync from '@/components/analysis-report-sync';
import { retryAnalysisAttemptReports } from '@/storage/cloud-analysis-attempts';
jest.mock('@/storage/cloud-analysis-attempts', () => ({ retryAnalysisAttemptReports: jest.fn() }));
const retry = jest.mocked(retryAnalysisAttemptReports);
let change: (state: AppStateStatus) => void;
const remove = jest.fn();
beforeEach(() => {
  jest.useFakeTimers();
  retry.mockReset().mockResolvedValue(undefined);
  remove.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    change = listener;
    return { remove };
  });
});
afterEach(async () => {
  await cleanup();
  jest.restoreAllMocks();
  jest.useRealTimers();
});
test('returning to the app retries diagnostic reports, without retrying while backgrounded or after unmount', async () => {
  await render(<AnalysisReportSync />);
  await act(async () => {
    change('active');
  });
  expect(retry).toHaveBeenCalled();
  retry.mockClear();
  await act(async () => {
    change('background');
    jest.advanceTimersByTime(60_000);
  });
  expect(retry).not.toHaveBeenCalled();
  await act(async () => {
    change('active');
  });
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => {
    jest.advanceTimersByTime(30_000);
  });
  expect(retry).toHaveBeenCalledTimes(2);
  await cleanup();
  expect(remove).toHaveBeenCalledTimes(1);
  retry.mockClear();
  await act(async () => {
    jest.advanceTimersByTime(60_000);
  });
  expect(retry).not.toHaveBeenCalled();
});
