import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { NavigationContext } from 'expo-router/react-navigation';
import ScoreRing from '@/components/trips/score-ring';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('counts up to the score and keeps the completed value on an unchanged refresh', async () => {
  const screen = await render(<ScoreRing score={96} maximum={100} />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('0/100')).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(screen.getByText('96/100')).toBeTruthy();
  await screen.rerender(<ScoreRing score={96} maximum={100} />);
  expect(screen.getByText('96/100')).toBeTruthy();
  expect(screen.getByLabelText('TRIP SCORE 96 out of 100')).toBeTruthy();
});

test('reduced motion shows the final fractional average without counting up', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const screen = await render(<ScoreRing score={87.5} maximum={100} caption="AVERAGE SCORE" />);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('87.5/100')).toBeTruthy();
});

test('missing scores stay unavailable and zero remains a valid score', async () => {
  const screen = await render(<ScoreRing score={null} maximum={100} />);
  expect(screen.getByText('--')).toBeTruthy();
  expect(screen.getByLabelText('TRIP SCORE unavailable')).toBeTruthy();
  await screen.rerender(<ScoreRing score={0} maximum={100} />);
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(screen.getByText('0/100')).toBeTruthy();
});

test('leaving the screen stops the count-up and keeps its final score', async () => {
  let blur = () => {};
  const unsubscribe = jest.fn();
  const navigation = {
    addListener: jest.fn((event, listener) => {
      if (event === 'blur') blur = listener;
      return unsubscribe;
    }),
  };
  const screen = await render(
    <NavigationContext.Provider value={navigation as never}>
      <ScoreRing score={96} maximum={100} />
    </NavigationContext.Provider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('0/100')).toBeTruthy();
  await act(async () => {
    blur();
  });
  expect(screen.getByText('96/100')).toBeTruthy();
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(screen.getByText('96/100')).toBeTruthy();
  await screen.unmount();
  expect(unsubscribe).toHaveBeenCalled();
});
