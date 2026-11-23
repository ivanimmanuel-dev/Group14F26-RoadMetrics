import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useDriverProfileActions, useSelectedDriverProfile } from './driver-profile-context';
import { ScreenSafeArea } from './screen-safe-area';
import StaffActivityEntry from './staff-activity-entry';
import { FadePressable } from './trips/fade-pressable';
import { LoadingMessage } from './trips/state-message';
import { cloudDriverProfiles } from '@/storage/cloud-driver-profiles';
import { signOut, type DriverProfile } from '@/lib/auth';
import { Palette, Radius } from '@/constants/palette';
import { panelStyles as ui } from '@/components/panel-styles';

type IconKind = 'sharing' | 'staff' | 'logout' | 'plus';
function Icon({ kind, color = Palette.teal }: { kind: IconKind; color?: string }) {
  const paths: Record<IconKind, string> = {
    sharing:
      'M8 12l8-5M8 12l8 5M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM22 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM22 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    staff: 'M4 20h16M7 16v-5M12 16V4M17 16V8',
    logout: 'M10 4H5v16h5M9 12h12m-4-4 4 4-4 4',
    plus: 'M12 5v14M5 12h14',
  };
  return (
    <Svg aria-hidden width={21} height={21} viewBox="0 0 24 24" fill="none">
      <Path
        d={paths[kind]}
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
function Chevron({ open = false }: { open?: boolean }) {
  return (
    <Svg aria-hidden width={19} height={19} viewBox="0 0 24 24" fill="none">
      <Path
        d={open ? 'm6 9 6 6 6-6' : 'm9 5 7 7-7 7'}
        stroke={Palette.textSecondary}
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
function AccountRow({
  title,
  detail,
  icon,
  disabled,
  onPress,
}: {
  title: string;
  detail: string;
  icon: IconKind;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <FadePressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.accountRow, disabled && ui.disabled]}
    >
      <View style={styles.accountIcon}>
        <Icon kind={icon} />
      </View>
      <View style={styles.identityText}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.subtitle}>{detail}</Text>
      </View>
      <Chevron />
    </FadePressable>
  );
}

export default function DriverProfileManager() {
  const selected = useSelectedDriverProfile();
  // Account changes discard forms and messages from the previous account.
  return <ProfileContent key={selected.account_id} selected={selected} />;
}
function ProfileContent({ selected }: { selected: DriverProfile }) {
  const select = useDriverProfileActions();
  const [profiles, setProfiles] = useState<DriverProfile[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<DriverProfile | null>(null);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);
  const working = useRef(false);
  useEffect(() => {
    mounted.current = true;
    cloudDriverProfiles
      .list()
      .then((rows) => {
        if (mounted.current) setProfiles(rows);
      })
      .catch((error) => {
        if (mounted.current) {
          setFailed(true);
          setMessage(error instanceof Error ? error.message : 'Could not load profiles.');
        }
      })
      .finally(() => {
        if (mounted.current) setLoading(false);
      });
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run(action: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage('');
    setFailed(false);
    try {
      await action();
    } catch (error) {
      if (mounted.current) {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : String(error));
      }
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function save() {
    const result = editing
      ? await cloudDriverProfiles.rename(editing.id, name)
      : await cloudDriverProfiles.create(name);
    if (!mounted.current) return;
    setProfiles((rows) =>
      editing ? rows.map((row) => (row.id === result.id ? result : row)) : [...rows, result],
    );
    if (result.id === selected.id) await select?.(result);
    if (mounted.current) {
      setName('');
      setEditing(null);
      setCreating(false);
      setExpanded(null);
      setMessage('Driver profile saved.');
    }
  }
  function closeForm() {
    setCreating(false);
    setEditing(null);
    setName('');
    setMessage('');
  }
  const form = (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={ui.section}>
        {editing ? 'Rename driver' : 'Create driver profile'}
      </Text>
      <TextInput
        accessibilityLabel="Driver name"
        value={name}
        onChangeText={setName}
        editable={!busy}
        placeholder="Driver name"
        placeholderTextColor={Palette.textSecondary}
        style={ui.input}
        autoCapitalize="words"
        returnKeyType="done"
        onSubmitEditing={() => {
          if (!busy) void run(save);
        }}
      />
      <FadePressable
        accessibilityRole="button"
        disabled={busy || loading}
        style={[ui.primary, (busy || loading) && ui.disabled]}
        onPress={() => void run(save)}
      >
        <Text style={ui.primaryText}>
          {busy ? 'Saving...' : editing ? 'Save' : 'Create profile'}
        </Text>
      </FadePressable>
      <FadePressable
        accessibilityRole="button"
        disabled={busy}
        onPress={closeForm}
        style={styles.cancel}
      >
        <Text style={ui.secondaryText}>Cancel</Text>
      </FadePressable>
    </View>
  );

  return (
    <ScreenSafeArea edges={['top', 'left', 'right']} style={[ui.screen, ui.tabBackground]}>
      <ScrollView
        contentContainerStyle={ui.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={Palette.teal}
            onRefresh={() => {
              if (busy) return;
              setRefreshing(true);
              void run(async () => {
                const rows = await cloudDriverProfiles.list();
                if (mounted.current) setProfiles(rows);
              }).finally(() => {
                if (mounted.current) setRefreshing(false);
              });
            }}
          />
        }
      >
        <View style={ui.header}>
          <Text accessibilityRole="header" style={ui.title}>
            My Profile
          </Text>
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={ui.section}>
            Drivers
          </Text>
          {loading && <LoadingMessage label="Loading profiles" />}
          {!loading && !profiles.length && !failed && (
            <Text style={ui.body}>Create a driver profile to get started.</Text>
          )}
          {profiles.map((profile) => {
            const isSelected = profile.id === selected.id;
            const open = expanded === profile.id;
            const initials = profile.display_name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part.charAt(0))
              .join('')
              .toUpperCase();
            return (
              <View key={profile.id} style={[styles.driverCard, isSelected && styles.selectedCard]}>
                <FadePressable
                  accessibilityRole="button"
                  accessibilityLabel={`Manage ${profile.display_name}`}
                  accessibilityState={{ expanded: open, selected: isSelected, disabled: busy }}
                  disabled={busy}
                  style={styles.driverRow}
                  onPress={() => {
                    closeForm();
                    setConfirmDelete(null);
                    setExpanded(open ? null : profile.id);
                  }}
                >
                  <View style={[styles.avatar, isSelected && styles.selectedAvatar]}>
                    <Text style={[styles.initials, isSelected && styles.selectedText]}>
                      {initials || '?'}
                    </Text>
                  </View>
                  <View style={styles.identityText}>
                    <View style={styles.driverNameRow}>
                      <Text style={styles.rowTitle}>{profile.display_name}</Text>
                      {isSelected && (
                        <View style={styles.selectedBadge}>
                          <Svg aria-hidden width={12} height={12} viewBox="0 0 24 24" fill="none">
                            <Path
                              d="m5 12 4 4L19 6"
                              stroke={Palette.teal}
                              strokeWidth={2.5}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </Svg>
                          <Text style={styles.selectedBadgeText}>Selected</Text>
                        </View>
                      )}
                    </View>
                  </View>
                  <Chevron open={open} />
                </FadePressable>
                {open && (
                  <View style={styles.expanded}>
                    {confirmDelete === profile.id ? (
                      <View style={styles.confirmation}>
                        <Text style={styles.confirmTitle}>Delete this driver?</Text>
                        <Text style={styles.confirmBody}>
                          This permanently removes their profile and sharing access.
                        </Text>
                        {!!message && failed && (
                          <Text accessibilityRole="alert" style={[styles.notice, styles.error]}>
                            {message.replace(
                              /\s+Check your connection and retry/gi,
                              '\nCheck your connection and retry',
                            )}
                          </Text>
                        )}
                        <View style={styles.actions}>
                          <FadePressable
                            accessibilityRole="button"
                            disabled={busy}
                            style={[ui.secondary, styles.action]}
                            onPress={() => setConfirmDelete(null)}
                          >
                            <Text style={styles.neutralLabel}>Cancel</Text>
                          </FadePressable>
                          <FadePressable
                            accessibilityRole="button"
                            disabled={busy}
                            style={[
                              ui.primary,
                              styles.action,
                              styles.dangerButton,
                              busy && ui.disabled,
                            ]}
                            onPress={() =>
                              void run(async () => {
                                await cloudDriverProfiles.delete(profile.id);
                                if (mounted.current) {
                                  setProfiles((rows) =>
                                    rows.filter((row) => row.id !== profile.id),
                                  );
                                  setConfirmDelete(null);
                                  setExpanded(null);
                                  setMessage('Driver deleted.');
                                }
                              })
                            }
                          >
                            <Text style={ui.primaryText}>{busy ? 'Deleting...' : 'Delete'}</Text>
                          </FadePressable>
                        </View>
                      </View>
                    ) : editing?.id === profile.id ? (
                      form
                    ) : (
                      <View style={styles.actions}>
                        {!isSelected && (
                          <FadePressable
                            accessibilityRole="button"
                            disabled={busy || !select}
                            style={[ui.primary, styles.action, (busy || !select) && ui.disabled]}
                            onPress={() =>
                              void run(async () => {
                                await select?.(profile);
                                if (mounted.current) setExpanded(null);
                              })
                            }
                          >
                            <Text style={ui.primaryText}>Select</Text>
                          </FadePressable>
                        )}
                        <FadePressable
                          accessibilityRole="button"
                          disabled={busy}
                          style={[ui.secondary, styles.action]}
                          onPress={() => {
                            setEditing(profile);
                            setCreating(false);
                            setName(profile.display_name);
                            setMessage('');
                          }}
                        >
                          <Text style={styles.neutralLabel}>Rename</Text>
                        </FadePressable>
                        <FadePressable
                          accessibilityRole="button"
                          disabled={busy || isSelected}
                          style={[ui.secondary, styles.action, (busy || isSelected) && ui.disabled]}
                          onPress={() => {
                            setMessage('');
                            setConfirmDelete(profile.id);
                          }}
                        >
                          <Text style={styles.dangerLabel}>Delete</Text>
                        </FadePressable>
                        {isSelected && (
                          <Text style={styles.deleteHint}>
                            Select another driver before deleting this profile.
                          </Text>
                        )}
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })}
          {creating ? (
            <View style={styles.createForm}>{form}</View>
          ) : (
            <FadePressable
              accessibilityRole="button"
              disabled={busy || loading}
              onPress={() => {
                closeForm();
                setExpanded(null);
                setCreating(true);
              }}
              style={[styles.createButton, (busy || loading) && ui.disabled]}
            >
              <Icon kind="plus" color={Palette.text} />
              <Text style={styles.rowTitle}>Create driver profile</Text>
            </FadePressable>
          )}
          {!!message && !confirmSignOut && !confirmDelete && (
            <Text
              accessibilityRole={failed ? 'alert' : undefined}
              accessibilityLiveRegion="polite"
              style={[styles.notice, failed ? styles.error : styles.success]}
            >
              {message.replace(
                /\s+Check your connection and retry/gi,
                '\nCheck your connection and retry',
              )}
            </Text>
          )}
        </View>
        <View style={styles.section}>
          <Text accessibilityRole="header" style={ui.section}>
            Account
          </Text>
          <AccountRow
            title="Manage sharing"
            detail="Choose who can see driving results"
            icon="sharing"
            disabled={busy}
            onPress={() => router.push('/profile/sharing')}
          />
          <StaffActivityEntry>
            <AccountRow
              title="Staff activity"
              detail="Trip counts and analysis reports"
              icon="staff"
              disabled={busy}
              onPress={() => router.push('/profile/staff')}
            />
          </StaffActivityEntry>
          {confirmSignOut ? (
            <View style={styles.signOutConfirm}>
              <Text style={styles.confirmTitle}>Sign out?</Text>
              <Text style={styles.confirmBody}>You can sign back in to access your trips.</Text>
              {!!message && failed && (
                <Text accessibilityRole="alert" style={[styles.notice, styles.error]}>
                  {message.replace(
                    /\s+Check your connection and retry/gi,
                    '\nCheck your connection and retry',
                  )}
                </Text>
              )}
              <View style={styles.actions}>
                <FadePressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[ui.secondary, styles.action]}
                  onPress={() => setConfirmSignOut(false)}
                >
                  <Text style={styles.neutralLabel}>Cancel</Text>
                </FadePressable>
                <FadePressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[ui.primary, styles.action, busy && ui.disabled]}
                  onPress={() => void run(signOut)}
                >
                  <Text style={ui.primaryText}>{busy ? 'Signing out...' : 'Sign out'}</Text>
                </FadePressable>
              </View>
            </View>
          ) : (
            <AccountRow
              title="Sign out"
              detail="End this session on this device"
              icon="logout"
              disabled={busy}
              onPress={() => setConfirmSignOut(true)}
            />
          )}
        </View>
        {failed && !profiles.length && !loading && (
          <FadePressable
            accessibilityRole="button"
            style={ui.secondary}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const rows = await cloudDriverProfiles.list();
                if (mounted.current) setProfiles(rows);
              })
            }
          >
            <Text style={styles.neutralLabel}>Retry loading drivers</Text>
          </FadePressable>
        )}
      </ScrollView>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
  },
  refresh: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
  },
  driverCard: {
    backgroundColor: Palette.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Palette.border,
    overflow: 'hidden',
  },
  selectedCard: { borderColor: '#BED9D1', backgroundColor: '#F6FAF9' },
  driverRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 84, padding: 14 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#E9EDF2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedAvatar: { backgroundColor: Palette.tealSoft },
  initials: { fontSize: 16, fontWeight: '800', color: Palette.textSecondary },
  identityText: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { color: Palette.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  subtitle: { color: Palette.textSecondary, fontSize: 12, lineHeight: 18 },
  selectedText: { color: Palette.teal },
  driverNameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  selectedBadge: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    backgroundColor: Palette.tealSoft,
  },
  selectedBadgeText: { color: Palette.teal, fontSize: 11, fontWeight: '700' },
  expanded: {
    marginHorizontal: 14,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderColor: Palette.border,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { flexGrow: 1, flexBasis: 120 },
  form: { gap: 12 },
  neutralLabel: { color: Palette.text, fontWeight: '700', textAlign: 'center', fontSize: 14 },
  dangerLabel: { color: Palette.danger, fontWeight: '700', textAlign: 'center', fontSize: 14 },
  dangerButton: { backgroundColor: Palette.danger },
  confirmation: { gap: 12, padding: 4 },
  signOutConfirm: {
    gap: 12,
    padding: 18,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
  },
  confirmTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', color: Palette.text },
  confirmBody: { fontSize: 14, lineHeight: 20, textAlign: 'center', color: Palette.textSecondary },
  deleteHint: {
    width: '100%',
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    color: Palette.textSecondary,
  },
  createForm: { borderWidth: 1, borderColor: Palette.border, borderRadius: 18, padding: 16 },
  createButton: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    padding: 12,
  },
  cancel: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  accountRow: {
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 18,
    padding: 14,
    minHeight: 82,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    overflow: 'hidden',
  },
  accountIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: Palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: { fontSize: 14, lineHeight: 20, padding: 12, borderRadius: 14, textAlign: 'center' },
  error: { color: Palette.amber, backgroundColor: Palette.amberSoft },
  success: { color: Palette.teal, backgroundColor: Palette.tealSoft },
});
