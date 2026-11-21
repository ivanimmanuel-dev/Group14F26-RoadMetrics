import { useCallback, useState } from 'react';
import { Link, useFocusEffect } from 'expo-router';
import { useOptionalDriverProfile } from './driver-profile-context';
import { checkStaffAccess } from '@/storage/cloud-staff-activity';
import { Palette } from '@/constants/palette';

export default function StaffActivityEntry() {
  const profile = useOptionalDriverProfile();
  return profile ? <StaffEntry key={profile.account_id} owner={profile.account_id} /> : null;
}
function StaffEntry({ owner }: { owner: string }) {
  const [allowed, setAllowed] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    setAllowed(false);
    checkStaffAccess(owner).then(value => { if (active) setAllowed(value); }).catch(() => { if (active) setAllowed(false); });
    return () => { active = false; setAllowed(false); };
  }, [owner]));
  return allowed ? <Link href="/trips/staff" style={{ padding: 16, color: Palette.teal, fontWeight: '600' }}>Staff activity</Link> : null;
}
