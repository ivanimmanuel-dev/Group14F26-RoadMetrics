import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import DriverProfileManager from '@/components/driver-profile-manager';
import { DriverProfileActionsProvider, DriverProfileProvider, useSelectedDriverProfile } from '@/components/driver-profile-context';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';
import type { DriverProfile } from '@/lib/auth';

jest.mock('expo-router', () => ({ Link: require('react-native').Text }));
jest.mock('@/components/screen-safe-area', () => ({ ScreenSafeArea: require('react-native').View }));
jest.mock('@/storage/cloud-driver-profiles', () => ({ cloudDriverProfiles: { list: jest.fn(), create: jest.fn(), rename: jest.fn() } }));
const first = { id: 'first', account_id: 'owner', display_name: 'First' };
const second = { id: 'second', account_id: 'owner', display_name: 'Second' };
const change = jest.fn(async (_profile: DriverProfile) => {});
function Selected() { return <Text>History profile: {useSelectedDriverProfile().id}</Text>; }
function Harness() {
  const [profile, setProfile] = useState(first);
  return <DriverProfileActionsProvider value={async next => { await change(next); setProfile(next); }}>
    <DriverProfileProvider value={profile}><Selected /><DriverProfileManager /></DriverProfileProvider>
  </DriverProfileActionsProvider>;
}
jest.setTimeout(120_000);
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(cloudDriverProfiles.list).mockResolvedValue([first, second]);
  change.mockResolvedValue(undefined);
});
afterEach(async () => { await cleanup(); });

test('selecting another profile updates the shared history context', async () => {
  await render(<Harness />);
  await fireEvent.press(await screen.findByText('Select Second'));
  expect(await screen.findByText('History profile: second')).toBeTruthy();
  expect(change).toHaveBeenCalledWith(second);
});
test('a recording lock leaves the selected profile unchanged and shows the reason', async () => {
  change.mockRejectedValue(Error('End and save the current trip before switching drivers.'));
  await render(<Harness />);
  await fireEvent.press(await screen.findByText('Select Second'));
  expect(await screen.findByText('End and save the current trip before switching drivers.')).toBeTruthy();
  expect(screen.getByText('History profile: first')).toBeTruthy();
});
test('create adds the server profile without changing the selected driver', async () => {
  jest.mocked(cloudDriverProfiles.create).mockResolvedValue({ ...second, id: 'third', display_name: 'Third' });
  await render(<Harness />); await screen.findByText('Select Second');
  await fireEvent.changeText(screen.getByLabelText('Driver name'), 'Third');
  await fireEvent.press(screen.getByText('Create profile'));
  expect(await screen.findByText('Third')).toBeTruthy();
  expect(screen.getByText('History profile: first')).toBeTruthy();
  expect(change).not.toHaveBeenCalled();
});
test('renaming the selected driver updates context without changing identity', async () => {
  jest.mocked(cloudDriverProfiles.rename).mockResolvedValue({ ...first, display_name: 'Renamed' });
  await render(<Harness />);
  await fireEvent.press(await screen.findByText('Rename First'));
  await fireEvent.changeText(screen.getByLabelText('Driver name'), 'Renamed');
  await fireEvent.press(screen.getByText('Save name'));
  await screen.findByText('Driver profile saved.');
  expect(change).toHaveBeenCalledWith({ ...first, display_name: 'Renamed' });
  expect(screen.getByText('History profile: first')).toBeTruthy();
});
test('failed writes retain the entered name and show the service error', async () => {
  jest.mocked(cloudDriverProfiles.create).mockRejectedValue(Error('Enter a driver name.'));
  await render(<Harness />); await screen.findByText('Select Second');
  await fireEvent.changeText(screen.getByLabelText('Driver name'), '   ');
  await fireEvent.press(screen.getByText('Create profile'));
  expect(await screen.findByText('Enter a driver name.')).toBeTruthy();
  expect(screen.getByLabelText('Driver name').props.value).toBe('   ');
});
test('failed initial listing can be retried', async () => {
  jest.mocked(cloudDriverProfiles.list).mockRejectedValueOnce(Error('Offline')).mockResolvedValueOnce([first, second]);
  await render(<Harness />); await screen.findByText('Offline');
  await fireEvent.press(screen.getByText('Refresh profiles'));
  expect(await screen.findByText('Select Second')).toBeTruthy();
});
