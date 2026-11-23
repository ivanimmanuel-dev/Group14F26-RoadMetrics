/**
 * Interface colours: navy for primary actions and key figures, teal for active and positive
 * states, amber for notices that need attention, red for errors.
 */
export const Palette = {
  navy: '#0E1A2B',
  navyText: '#FFFFFF',
  teal: '#0B7F6E',
  tealSoft: '#E6F4F0',
  background: '#FFFFFF',
  canvas: '#F7F8FA',
  surface: '#F3F5F8',
  border: '#E1E5EB',
  text: '#0E1A2B',
  textSecondary: '#566172',
  amber: '#8A5200',
  amberSoft: '#FDF3E0',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
} as const;

export const Radius = { card: 14, control: 12, pill: 999 } as const;

/** Minimum touch target recommended for mobile controls. */
export const MinTouchTarget = 48;
