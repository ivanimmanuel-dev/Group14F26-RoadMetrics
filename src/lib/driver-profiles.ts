import type { DriverProfile } from './auth';

export interface DriverProfileRepository {
  list(ownerId: string): Promise<DriverProfile[]>;
  create(ownerId: string, displayName: string): Promise<DriverProfile>;
  rename(ownerId: string, profileId: string, displayName: string): Promise<DriverProfile | null>;
}

export function validateDriverDisplayName(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error('Enter a driver name.');
  return value.trim();
}

export function createDriverProfileService(
  repository: DriverProfileRepository,
  currentOwner: () => Promise<string>,
) {
  async function owner() {
    const id = await currentOwner();
    if (!id) throw new Error('Please sign in first.');
    return id;
  }
  async function sameAccount(id: string) {
    if ((await currentOwner()) !== id)
      throw new Error('The signed-in account changed. Reload your profiles.');
  }
  function owned(profile: DriverProfile, id: string) {
    if (
      !profile ||
      typeof profile.id !== 'string' ||
      !profile.id ||
      profile.account_id !== id ||
      typeof profile.display_name !== 'string'
    ) {
      throw new Error('The driver profile is not available for this account.');
    }
    return profile;
  }
  return {
    async list(): Promise<DriverProfile[]> {
      const id = await owner();
      const profiles = await repository.list(id);
      await sameAccount(id);
      return profiles.map((profile) => owned(profile, id));
    },
    async create(displayName: string): Promise<DriverProfile> {
      const name = validateDriverDisplayName(displayName);
      const id = await owner();
      const profile = await repository.create(id, name);
      await sameAccount(id);
      return owned(profile, id);
    },
    async rename(profileId: string, displayName: string): Promise<DriverProfile> {
      const name = validateDriverDisplayName(displayName);
      if (!profileId.trim()) throw new Error('Choose a driver profile.');
      const id = await owner();
      const profile = await repository.rename(id, profileId, name);
      await sameAccount(id);
      if (!profile || profile.id !== profileId)
        throw new Error('The driver profile is not available for this account.');
      return owned(profile, id);
    },
  };
}
