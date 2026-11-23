import { useLocalSearchParams } from 'expo-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';

import SharingScreen from '@/app/profile/sharing';
import { DriverProfileProvider } from '@/components/driver-profile-context';
import { cloudViewerGrants } from '@/storage/cloud-viewer-grants';

jest.mock('expo-router', () => ({
  useLocalSearchParams: jest.fn(() => ({})),
  router: { setParams: jest.fn() },
  useFocusEffect: (callback: () => void | (() => void)) =>
    require('react').useEffect(callback, [callback]),
}));
jest.mock('@/components/trips/fade-pressable', () => ({
  FadePressable: require('react-native').Pressable,
}));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/storage/cloud-viewer-grants', () => ({
  cloudViewerGrants: {
    list: jest.fn(),
    grant: jest.fn(),
    changeScope: jest.fn(),
    revoke: jest.fn(),
  },
}));

const service = jest.mocked(cloudViewerGrants);
const profile = { id: 'driver', account_id: 'owner', display_name: 'Test driver' };
const viewer = { id: 'grant-1', viewer_email: 'viewer@example.test', scope: 'summary' as const };
const showSharing = () =>
  render(
    <DriverProfileProvider value={profile}>
      <SharingScreen />
    </DriverProfileProvider>,
  );

jest.setTimeout(120_000);
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  service.list.mockResolvedValue([]);
  service.grant.mockResolvedValue(undefined);
  service.revoke.mockResolvedValue(undefined);
});
afterEach(async () => {
  await cleanup();
});

test('rejects an invalid address and keeps the valid address after a failed grant', async () => {
  service.grant.mockRejectedValueOnce(new Error('Could not save grant.'));
  await showSharing();
  await screen.findByText('No viewers yet.');
  await fireEvent.press(screen.getByText('Grant access'));
  expect(await screen.findByText('Enter a viewer email address.')).toBeTruthy();
  expect(service.grant).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('Viewer email'), viewer.viewer_email);
  await fireEvent.press(screen.getByText('Summaries and routes'));
  await fireEvent.press(screen.getByText('Grant access'));
  expect(await screen.findByText('Could not save grant.')).toBeTruthy();
  expect(service.grant).toHaveBeenCalledWith(profile.id, viewer.viewer_email, 'summary_and_route');
  expect(screen.getByLabelText('Viewer email').props.value).toBe(viewer.viewer_email);
  expect(screen.queryByText('Viewer access saved.')).toBeNull();
});

test('reloads the current viewers after a grant is saved', async () => {
  service.list.mockResolvedValueOnce([]).mockResolvedValueOnce([viewer]);
  await showSharing();
  await screen.findByText('No viewers yet.');
  await fireEvent.changeText(screen.getByLabelText('Viewer email'), viewer.viewer_email);
  await fireEvent.press(screen.getByText('Grant access'));
  expect(await screen.findByText('Viewer access saved.')).toBeTruthy();
  expect(await screen.findByText(viewer.viewer_email)).toBeTruthy();
});

test('only removes access after confirmation', async () => {
  service.list.mockResolvedValueOnce([viewer]).mockResolvedValueOnce([]);
  await showSharing();
  await fireEvent.press(await screen.findByText('Revoke access'));
  await fireEvent.press(screen.getByText('Cancel'));
  expect(service.revoke).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Revoke access'));
  await fireEvent.press(screen.getByText('Revoke access'));
  expect(service.revoke).toHaveBeenCalledWith(profile.id, viewer.id);
  expect(await screen.findByText('No viewers yet.')).toBeTruthy();
});

test('scope changes are selected explicitly and saved once', async () => {
  service.list.mockResolvedValue([viewer]);
  await showSharing();
  await fireEvent.press(await screen.findByText('Change access'));
  const choices = screen.getAllByRole('radio');
  await fireEvent.press(choices[3]);
  await fireEvent.press(screen.getByText('Save'));
  expect(service.changeScope).toHaveBeenCalledWith(profile.id, viewer.id, 'summary_and_route');
});
