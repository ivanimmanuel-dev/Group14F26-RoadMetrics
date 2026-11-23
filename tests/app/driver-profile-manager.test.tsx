import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import DriverProfileManager from '@/components/driver-profile-manager';
import {
  DriverProfileActionsProvider,
  DriverProfileProvider,
  useSelectedDriverProfile,
} from '@/components/driver-profile-context';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';
import { signOut, type DriverProfile } from '@/lib/auth';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('@/components/trips/fade-pressable', () => ({
  FadePressable: require('react-native').Pressable,
}));
jest.mock('@/components/staff-activity-entry', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/lib/auth', () => ({ signOut: jest.fn() }));
jest.mock('@/components/screen-safe-area', () => ({
  ScreenSafeArea: require('react-native').View,
}));
jest.mock('@/storage/cloud-driver-profiles', () => ({
  cloudDriverProfiles: { list: jest.fn(), create: jest.fn(), rename: jest.fn(), delete: jest.fn() },
}));
const first = { id: 'first', account_id: 'owner', display_name: 'First' };
const second = { id: 'second', account_id: 'owner', display_name: 'Second' };
const change = jest.fn(async (_profile: DriverProfile) => {});
function Selected() {
  return <Text>History profile: {useSelectedDriverProfile().id}</Text>;
}
function Harness() {
  const [profile, setProfile] = useState(first);
  return (
    <DriverProfileActionsProvider
      value={async (next) => {
        await change(next);
        setProfile(next);
      }}
    >
      <DriverProfileProvider value={profile}>
        <Selected />
        <DriverProfileManager />
      </DriverProfileProvider>
    </DriverProfileActionsProvider>
  );
}
jest.setTimeout(120_000);
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(cloudDriverProfiles.list).mockResolvedValue([first, second]);
  change.mockResolvedValue(undefined);
});
afterEach(async () => {
  await cleanup();
});

test('selecting another profile updates the shared history context', async () => {
  await render(<Harness />);
  await fireEvent.press(await screen.findByLabelText('Manage Second'));
  await fireEvent.press(screen.getByText('Select'));
  expect(await screen.findByText('History profile: second')).toBeTruthy();
  expect(change).toHaveBeenCalledWith(second);
});
test('a recording lock leaves the selected profile unchanged and shows the reason', async () => {
  change.mockRejectedValue(Error('End and save the current trip before switching drivers.'));
  await render(<Harness />);
  await fireEvent.press(await screen.findByLabelText('Manage Second'));
  await fireEvent.press(screen.getByText('Select'));
  expect(
    await screen.findByText('End and save the current trip before switching drivers.'),
  ).toBeTruthy();
  expect(screen.getByText('History profile: first')).toBeTruthy();
});
test('create adds the server profile without changing the selected driver', async () => {
  jest
    .mocked(cloudDriverProfiles.create)
    .mockResolvedValue({ ...second, id: 'third', display_name: 'Third' });
  await render(<Harness />);
  await screen.findByLabelText('Manage Second');
  await fireEvent.press(screen.getByText('Create driver profile'));
  await fireEvent.changeText(screen.getByLabelText('Driver name'), 'Third');
  await fireEvent.press(screen.getByText('Create profile'));
  expect(await screen.findByText('Third')).toBeTruthy();
  expect(screen.getByText('History profile: first')).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
});
test('renaming the selected driver updates context without changing identity', async () => {
  jest.mocked(cloudDriverProfiles.rename).mockResolvedValue({ ...first, display_name: 'Renamed' });
  await render(<Harness />);
  await fireEvent.press(await screen.findByLabelText('Manage First'));
  await fireEvent.press(screen.getByText('Rename'));
  await fireEvent.changeText(screen.getByLabelText('Driver name'), 'Renamed');
  await fireEvent.press(screen.getByText('Save'));
  await screen.findByText('Driver profile saved.');
  expect(change).toHaveBeenCalledWith({ ...first, display_name: 'Renamed' });
  expect(screen.getByText('History profile: first')).toBeTruthy();
});
test('failed writes retain the entered name and show the service error', async () => {
  jest.mocked(cloudDriverProfiles.create).mockRejectedValue(Error('Enter a driver name.'));
  await render(<Harness />);
  await screen.findByLabelText('Manage Second');
  await fireEvent.press(screen.getByText('Create driver profile'));
  await fireEvent.changeText(screen.getByLabelText('Driver name'), '   ');
  await fireEvent.press(screen.getByText('Create profile'));
  expect(await screen.findByText('Enter a driver name.')).toBeTruthy();
  expect(screen.getByLabelText('Driver name').props.value).toBe('   ');
});
test('failed initial listing can be retried', async () => {
  jest
    .mocked(cloudDriverProfiles.list)
    .mockRejectedValueOnce(Error('Offline'))
    .mockResolvedValueOnce([first, second]);
  await render(<Harness />);
  await screen.findByText('Offline');
  await fireEvent.press(screen.getByText('Retry loading drivers'));
  expect(await screen.findByLabelText('Manage Second')).toBeTruthy();
});

test('profile controls are collapsed until requested and account actions remain available', async () => {
  await render(<Harness />);
  await screen.findByLabelText('Manage First');
  expect(screen.queryByText('Rename')).toBeNull();
  expect(screen.queryByLabelText('Driver name')).toBeNull();
  expect(screen.getByText('Manage sharing')).toBeTruthy();
  expect(screen.getByText('Staff activity')).toBeTruthy();
  await fireEvent.press(screen.getByText('Sign out'));
  expect(signOut).not.toHaveBeenCalled();
  expect(screen.getByText('Sign out?')).toBeTruthy();
  await fireEvent.press(screen.getByText('Sign out'));
  expect(signOut).toHaveBeenCalledTimes(1);
});

test('driver deletion requires confirmation and preserves the selected profile', async () => {
  jest.mocked(cloudDriverProfiles.delete).mockResolvedValue(undefined);
  await render(<Harness />);
  await fireEvent.press(await screen.findByLabelText('Manage Second'));
  await fireEvent.press(screen.getByText('Delete'));
  expect(cloudDriverProfiles.delete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Cancel'));
  expect(cloudDriverProfiles.delete).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Delete'));
  await fireEvent.press(screen.getByText('Delete'));
  expect(cloudDriverProfiles.delete).toHaveBeenCalledWith('second');
  expect(await screen.findByText('Driver deleted.')).toBeTruthy();
  expect(screen.getByText('History profile: first')).toBeTruthy();
});
