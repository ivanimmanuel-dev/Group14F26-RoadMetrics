const mockDisk = new Map<string, string>();
let mockStarted = false;
let mockOwner = 'owner';
let mockWriteFailures = 0;
let mockReadFailures = 0;
const mockNotificationPermission = jest.fn(async () => 'granted');
let mockTask: (body: unknown) => Promise<void>;
const mockStart = jest.fn(async () => {
  mockStarted = true;
});
const mockStop = jest.fn(async () => {
  mockStarted = false;
});
const mockPermission = jest.fn(async () => ({ granted: true }));
jest.mock('expo', () => ({ isRunningInExpoGo: () => false }));
jest.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 35 },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
    RESULTS: { GRANTED: 'granted' },
    check: async () => false,
    request: () => mockNotificationPermission(),
  },
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'trip-id' }));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: () => mockPermission(),
  hasStartedLocationUpdatesAsync: async () => mockStarted,
  startLocationUpdatesAsync: (...a: unknown[]) => mockStart(...(a as [])),
  stopLocationUpdatesAsync: (...a: unknown[]) => mockStop(...(a as [])),
}));
jest.mock('expo-task-manager', () => ({
  isAvailableAsync: async () => true,
  isTaskDefined: () => false,
  defineTask: (_name: string, task: typeof mockTask) => {
    mockTask = task;
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => {
      if (mockReadFailures > 0) { mockReadFailures--; throw new Error('disk unavailable'); }
      return mockDisk.get(k) ?? null;
    },
    setItem: async (k: string, v: string) => {
      if (mockWriteFailures > 0) { mockWriteFailures--; throw new Error('disk full'); }
      mockDisk.set(k, v);
    },
    removeItem: async (k: string) => {
      mockDisk.delete(k);
    },
  },
}));
jest.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: mockOwner ? { user: { id: mockOwner } } : null },
        error: null,
      }),
    },
  },
}));
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
function load() {
  return require('../../src/lib/background-recording') as typeof import('../../src/lib/background-recording');
}
function controller() {
  const save = jest.fn(async () => undefined);
  const recorder = load().createBackgroundRecorder({
    profile: async () => ({ id: 'driver', account_id: mockOwner, display_name: 'Driver' }),
    save,
  });
  return { save, recorder };
}
async function deliver() {
  await mockTask({
    data: {
      locations: [
        { timestamp: Date.now() + 1, coords: { latitude: 43, longitude: -80, speed: 2 } },
      ],
    },
    error: null,
  });
  await tick();
}
beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockDisk.clear();
  mockStarted = false;
  mockWriteFailures = 0;
  mockReadFailures = 0;
  mockOwner = 'owner';
  mockPermission.mockResolvedValue({ granted: true });
  mockNotificationPermission.mockResolvedValue('granted');
  mockStop.mockImplementation(async () => {
    mockStarted = false;
  });
});
test('uses one foreground service, durable task deliveries and one save after repeated End', async () => {
  const { save, recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(mockStart.mock.calls[0]).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        foregroundService: expect.objectContaining({
          notificationTitle: 'RoadMetrics is recording',
          notificationBody: 'Open RoadMetrics to view your trip',
          killServiceOnDestroy: true,
        }),
      }),
    ]),
  );
  await deliver();
  const one = recorder.end();
  const two = recorder.end();
  expect(two).toBe(one);
  await one;
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(save).toHaveBeenCalledTimes(1);
  expect(recorder.getSnapshot().phase).toBe('saved');
  expect(recorder.getSnapshot().trip?.samples).toHaveLength(1);
});
test('leaving Home does not stop collection and returning adopts the same recording', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  const original = recorder.getSnapshot().trip;
  recorder.dispose();
  await deliver();
  expect(mockStop).not.toHaveBeenCalled();
  const next = controller().recorder;
  await next.initialize();
  expect(next.getSnapshot().phase).toBe('recording');
  expect(next.getSnapshot().trip?.id).toBe(original?.id);
  expect(next.getSnapshot().trip?.samples).toHaveLength(1);
  await next.end();
});
test('permission denial permits retry and never starts a service', async () => {
  mockPermission.mockResolvedValueOnce({ granted: false });
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  expect(recorder.getSnapshot().phase).toBe('idle');
  expect(mockStart).not.toHaveBeenCalled();
  await recorder.start();
  expect(mockStart).toHaveBeenCalledTimes(1);
  await recorder.end();
});
test('failed save retains the same trip and retry does not collect extra readings', async () => {
  const { recorder, save } = controller();
  save.mockRejectedValueOnce(new Error('offline') as never);
  await recorder.initialize();
  await recorder.start();
  await deliver();
  await recorder.end();
  const first = recorder.getSnapshot().trip;
  expect(recorder.getSnapshot().phase).toBe('save-failed');
  await deliver();
  await recorder.end();
  expect(save).toHaveBeenCalledTimes(2);
  expect(recorder.getSnapshot().trip?.endedAt).toBe(first?.endedAt);
  expect(recorder.getSnapshot().trip?.samples).toHaveLength(1);
});
test('service-stop failure prevents cloud save until native cleanup succeeds', async () => {
  const { recorder, save } = controller();
  await recorder.initialize();
  await recorder.start();
  mockStop.mockRejectedValueOnce(new Error('stop failed') as never);
  await recorder.end();
  expect(save).not.toHaveBeenCalled();
  expect(recorder.getSnapshot().phase).toBe('save-failed');
  await recorder.end();
  expect(save).toHaveBeenCalledTimes(1);
});
test('sign-out stops the service and preserves a recoverable checkpoint', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  await load().stopBackgroundRecording();
  mockOwner = '';
  await deliver();
  expect(mockStarted).toBe(false);
  expect(JSON.parse(mockDisk.get('roadmetrics:active:v1:owner:driver')!).status).toBe(
    'interrupted',
  );
});
test('a new JS process treats stale native registration as interrupted and retains readings', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  recorder.dispose();
  jest.resetModules();
  const recovered = controller().recorder;
  await recovered.initialize();
  expect(recovered.getSnapshot().phase).toBe('interrupted');
  expect(recovered.getSnapshot().trip?.samples).toHaveLength(1);
  expect(
    recovered.getSnapshot().trip?.interruptions?.filter((m) => m.endedAt === null),
  ).toHaveLength(1);
  expect(mockStarted).toBe(false);
});

test('notification denial does not start invisible background collection', async () => {
  mockNotificationPermission.mockResolvedValueOnce('denied');
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  expect(mockStart).not.toHaveBeenCalled();
  expect(recorder.getSnapshot().message).toMatch(/notifications/);
});
test('the account lifecycle stops a delivered task before adding readings', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  mockOwner = 'other-owner';
  await require('../../src/lib/recording-lifecycle').stopActiveRecording();
  await deliver();
  expect(mockStarted).toBe(false);
  const checkpoint = JSON.parse(mockDisk.get('roadmetrics:active:v1:owner:driver')!);
  expect(checkpoint.samples).toHaveLength(0);
  expect(checkpoint.status).toBe('interrupted');
});

test('leaving before a permission response never starts a service', async () => {
  let grant!: (v: { granted: boolean }) => void;
  mockPermission.mockReturnValueOnce(
    new Promise((resolve) => {
      grant = resolve;
    }),
  );
  const { recorder } = controller();
  await recorder.initialize();
  const starting = recorder.start();
  await tick();
  recorder.dispose();
  grant({ granted: true });
  await starting;
  expect(mockStart).not.toHaveBeenCalled();
  expect(require('../../src/lib/trip-recorder').isProfileRecording('owner', 'driver')).toBe(false);
});


test('End waits for an in-flight recovery check instead of losing the tap', async () => {
  const { recorder, save } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  const recovery = recorder.initialize();
  const ending = recorder.end();
  await Promise.all([recovery, ending]);
  expect(recorder.getSnapshot().phase).toBe('saved');
  expect(save).toHaveBeenCalledTimes(1);
  expect(mockStarted).toBe(false);
});

test('failed end checkpoint stops GPS and retains readings for a subsequent End', async () => {
  const { recorder, save } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  mockWriteFailures = 1;
  await recorder.end();
  expect(mockStarted).toBe(false);
  expect(save).not.toHaveBeenCalled();
  expect(recorder.getSnapshot().phase).toBe('interrupted');
  expect(recorder.getSnapshot().trip?.samples).toHaveLength(1);
  await recorder.end();
  expect(save).toHaveBeenCalledTimes(1);
  expect(recorder.getSnapshot().phase).toBe('saved');
});

test('a failed pause checkpoint still shuts down the service and blocks sign-out', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  mockWriteFailures = 1;
  await expect(load().stopBackgroundRecording()).rejects.toThrow('disk full');
  expect(mockStarted).toBe(false);
  expect(JSON.parse(mockDisk.get('roadmetrics:active:v1:owner:driver')!).samples).toHaveLength(1);
});

test('sign-out during a permission prompt cancels a pending recording start', async () => {
  let grant!: (v: { granted: boolean }) => void;
  mockPermission.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
  const { recorder } = controller();
  await recorder.initialize();
  const starting = recorder.start();
  await tick();
  await load().stopBackgroundRecording();
  grant({ granted: true });
  await starting;
  expect(mockStart).not.toHaveBeenCalled();
});

test('a disposed recovery check cannot stop a new screen recording', async () => {
  let resolveProfile!: (v: { id: string; account_id: string; display_name: string }) => void;
  const old = load().createBackgroundRecorder({
    profile: () => new Promise((resolve) => { resolveProfile = resolve; }),
    save: async () => undefined,
  });
  const recovering = old.initialize();
  old.dispose();
  const next = controller().recorder;
  await next.initialize();
  await next.start();
  resolveProfile({ id: 'driver', account_id: 'owner', display_name: 'Driver' });
  await recovering;
  expect(mockStarted).toBe(true);
  expect(next.getSnapshot().phase).toBe('recording');
  await next.end();
});


test('an unreadable recording identity still stops GPS without deleting the checkpoint', async () => {
  const { recorder } = controller();
  await recorder.initialize();
  await recorder.start();
  await deliver();
  mockReadFailures = 1;
  await expect(load().stopBackgroundRecording()).rejects.toThrow('disk unavailable');
  expect(mockStarted).toBe(false);
  expect(JSON.parse(mockDisk.get('roadmetrics:active:v1:owner:driver')!).samples).toHaveLength(1);
});
