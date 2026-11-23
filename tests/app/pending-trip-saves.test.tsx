import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import PendingTripSaves from '../../src/components/pending-trip-saves';
import { listPendingTrips, retryPendingTrips } from '@/storage/cloud-trips';
import type { Trip } from '@/types/trip';

jest.mock('@/storage/cloud-trips', () => ({
  listPendingTrips: jest.fn(),
  retryPendingTrips: jest.fn(),
  subscribePending: () => () => undefined,
}));
const list = jest.mocked(listPendingTrips);
const retry = jest.mocked(retryPendingTrips);
const trip = (id: string) => ({ id }) as Trip;
beforeEach(() => {
  list.mockReset();
  retry.mockReset();
});
afterEach(async () => {
  await cleanup();
});

test('partial retry acknowledges only trips removed from the pending queue', async () => {
  list
    .mockResolvedValueOnce([trip('saved'), trip('failed')])
    .mockResolvedValueOnce([trip('saved'), trip('failed')])
    .mockResolvedValueOnce([trip('failed')]);
  retry.mockResolvedValue({ saved: 1, failed: 1 });
  const onSynced = jest.fn();
  await render(<PendingTripSaves onSynced={onSynced} />);
  await screen.findByText('2 trips waiting to save');
  await fireEvent.press(screen.getByText('Retry pending saves'));
  expect(onSynced).toHaveBeenCalledWith(['saved']);
  expect(await screen.findByText('Check your connection and retry.')).toBeTruthy();
  expect(screen.getByText('1 trip waiting to save')).toBeTruthy();
});
test('a failed retry leaves the recorder acknowledgement untouched', async () => {
  list.mockResolvedValue([trip('failed')]);
  retry.mockResolvedValue({ saved: 0, failed: 1 });
  const onSynced = jest.fn();
  await render(<PendingTripSaves onSynced={onSynced} />);
  await screen.findByText('1 trip waiting to save');
  await fireEvent.press(screen.getByText('Retry pending saves'));
  expect(onSynced).not.toHaveBeenCalled();
  expect(await screen.findByText('Check your connection and retry.')).toBeTruthy();
  expect(screen.getByText('1 trip waiting to save')).toBeTruthy();
});

test('a remotely deleted draft is removed without acknowledging it as a saved trip', async () => {
  list
    .mockResolvedValueOnce([trip('deleted')])
    .mockResolvedValueOnce([trip('deleted')])
    .mockResolvedValueOnce([]);
  retry.mockResolvedValue({ saved: 0, failed: 0, deletedIds: ['deleted'] });
  const onSynced = jest.fn();
  await render(<PendingTripSaves onSynced={onSynced} />);
  await screen.findByText('1 trip waiting to save');
  await fireEvent.press(screen.getByText('Retry pending saves'));
  expect(onSynced).not.toHaveBeenCalled();
  expect(
    await screen.findByText('Trips deleted on another device were removed from pending saves.'),
  ).toBeTruthy();
  expect(screen.queryByText('Retry pending saves')).toBeNull();
});
