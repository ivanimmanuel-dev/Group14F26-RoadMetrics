import { createContext, useContext } from 'react';

import type { DriverProfile } from '@/lib/auth';

const DriverProfileContext = createContext<DriverProfile | null>(null);
const DriverProfileActions = createContext<((profile: DriverProfile) => Promise<void>) | null>(
  null,
);
export const DriverProfileActionsProvider = DriverProfileActions.Provider;
export const useDriverProfileActions = () => useContext(DriverProfileActions);
export const useOptionalDriverProfile = () => useContext(DriverProfileContext);

export const DriverProfileProvider = DriverProfileContext.Provider;

export function useSelectedDriverProfile(): DriverProfile {
  const profile = useContext(DriverProfileContext);
  if (!profile) throw new Error('No driver profile has been selected.');
  return profile;
}
