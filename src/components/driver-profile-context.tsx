import { createContext, useContext } from 'react';

import type { DriverProfile } from '@/lib/auth';

const DriverProfileContext = createContext<DriverProfile | null>(null);

export const DriverProfileProvider = DriverProfileContext.Provider;

export function useSelectedDriverProfile(): DriverProfile {
  const profile = useContext(DriverProfileContext);
  if (!profile) throw new Error('No driver profile has been selected.');
  return profile;
}
