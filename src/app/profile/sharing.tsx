import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useSelectedDriverProfile } from '@/components/driver-profile-context';
import { ScreenSafeArea } from '@/components/screen-safe-area';
import { FadePressable } from '@/components/trips/fade-pressable';
import { LoadingMessage } from '@/components/trips/state-message';
import { Palette, Radius } from '@/constants/palette';
import { panelStyles as ui } from '@/components/panel-styles';
import {
  cloudViewerGrants,
  type ViewerGrant,
  type ViewerScope,
} from '@/storage/cloud-viewer-grants';

function scopeLabel(scope: ViewerScope) {
  return scope === 'summary' ? 'Summaries only' : 'Summaries and routes';
}

export default function SharingScreen() {
  const profile = useSelectedDriverProfile();
  return <DriverSharing key={`${profile.account_id}:${profile.id}`} profileId={profile.id} />;
}

function DriverSharing({ profileId }: { profileId: string }) {
  const [email, setEmail] = useState('');
  const [scope, setScope] = useState<ViewerScope>('summary');
  const [grants, setGrants] = useState<ViewerGrant[] | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [editingGrant, setEditingGrant] = useState<string | null>(null);
  const [editScope, setEditScope] = useState<ViewerScope>('summary');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const focused = useRef(false);
  const request = useRef(0);
  const working = useRef(false);

  const refresh = useCallback(async () => {
    const generation = ++request.current;
    setLoading(true);
    setError('');
    try {
      const rows = await cloudViewerGrants.list(profileId);
      if (request.current === generation) setGrants(rows);
    } catch (failure) {
      if (request.current === generation) {
        setGrants(null);
        setError(failure instanceof Error ? failure.message : 'Could not load viewers.');
      }
    } finally {
      if (request.current === generation) setLoading(false);
    }
  }, [profileId]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      setConfirmRevoke(null);
      setEditingGrant(null);
      void refresh();
      return () => {
        focused.current = false;
        request.current++;
      };
    }, [refresh]),
  );

  async function save(action: () => Promise<void>, success: string) {
    if (working.current) return;
    working.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await action();
      if (focused.current) {
        setMessage(success);
        await refresh();
      }
    } catch (failure) {
      if (focused.current)
        setError(failure instanceof Error ? failure.message : 'Could not update sharing.');
    } finally {
      working.current = false;
      setSaving(false);
    }
  }

  function grantAccess() {
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+$/.test(address)) {
      setMessage('');
      setError('Enter a viewer email address.');
      return;
    }
    void save(async () => {
      await cloudViewerGrants.grant(profileId, address, scope);
      setEmail('');
    }, 'Viewer access saved.');
  }

  return (
    <ScreenSafeArea edges={['left', 'right', 'bottom']} style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <View style={ui.card}>
          <Text accessibilityRole="header" style={ui.section}>
            Add a viewer
          </Text>
          <Text style={ui.label}>Email address</Text>
          <TextInput
            accessibilityLabel="Viewer email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!saving}
            placeholder="name@example.com"
            placeholderTextColor={Palette.textSecondary}
            style={ui.input}
          />
          <Text style={ui.label}>What can they see?</Text>
          <View accessibilityRole="radiogroup" style={styles.options}>
            {(['summary', 'summary_and_route'] as const).map((choice) => {
              const selected = scope === choice;
              return (
                <FadePressable
                  key={choice}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  disabled={saving}
                  style={[styles.option, selected && styles.selected, saving && ui.disabled]}
                  onPress={() => setScope(choice)}
                >
                  <View style={[styles.radio, selected && styles.radioSelected]}>
                    {selected && <View style={styles.radioDot} />}
                  </View>
                  <View style={styles.optionCopy}>
                    <Text style={ui.label}>{scopeLabel(choice)}</Text>
                    <Text style={ui.body}>
                      {choice === 'summary'
                        ? 'Trip stats and scores'
                        : 'Trip stats, scores, and route maps'}
                    </Text>
                  </View>
                </FadePressable>
              );
            })}
          </View>
          <FadePressable
            accessibilityRole="button"
            accessibilityState={{ busy: saving }}
            disabled={saving || loading}
            style={[ui.primary, (saving || loading) && ui.disabled]}
            onPress={grantAccess}
          >
            <Text style={ui.primaryText}>Grant access</Text>
          </FadePressable>
        </View>

        {!!message && (
          <Text accessibilityLiveRegion="polite" style={styles.successNotice}>
            {message}
          </Text>
        )}
        {!!error && !confirmRevoke && !editingGrant && (
          <Text accessibilityRole="alert" style={styles.errorNotice}>
            {error.replace(
              /\s+Check your connection and retry/gi,
              '\nCheck your connection and retry',
            )}
          </Text>
        )}

        <View style={styles.viewers}>
          <Text accessibilityRole="header" style={ui.section}>
            Current viewers
          </Text>
          {loading ? (
            <LoadingMessage label="Loading viewers" />
          ) : grants === null ? (
            <FadePressable
              accessibilityRole="button"
              disabled={saving}
              style={[ui.secondary, saving && ui.disabled]}
              onPress={() => void refresh()}
            >
              <Text style={ui.secondaryText}>Retry loading viewers</Text>
            </FadePressable>
          ) : grants.length === 0 ? (
            <View style={ui.card}>
              <Text style={styles.empty}>No viewers yet.</Text>
            </View>
          ) : (
            grants.map((grant) => (
              <View key={grant.id} style={styles.viewerCard}>
                <View style={styles.viewerHeading}>
                  <View style={styles.viewerAvatar}>
                    <Text style={styles.viewerInitial}>
                      {grant.viewer_email.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <Text style={styles.viewerEmail}>{grant.viewer_email}</Text>
                </View>
                <View
                  style={[
                    styles.scopePill,
                    grant.scope === 'summary_and_route' && styles.routePill,
                  ]}
                >
                  <Text
                    style={[
                      styles.scopeText,
                      grant.scope === 'summary_and_route' && styles.routeText,
                    ]}
                  >
                    {scopeLabel(grant.scope)}
                  </Text>
                </View>
                {confirmRevoke === grant.id ? (
                  <View style={styles.confirm}>
                    <Text style={styles.confirmTitle}>Revoke access?</Text>
                    <Text style={styles.confirmBody}>
                      This viewer will no longer see results for this driver profile.
                    </Text>
                    {!!error && (
                      <Text accessibilityRole="alert" style={styles.errorNotice}>
                        {error.replace(
                          /\s+Check your connection and retry/gi,
                          '\nCheck your connection and retry',
                        )}
                      </Text>
                    )}
                    <View style={styles.viewerActions}>
                      <FadePressable
                        accessibilityRole="button"
                        disabled={saving}
                        style={[styles.viewerButton, styles.cancelButton, saving && ui.disabled]}
                        onPress={() => setConfirmRevoke(null)}
                      >
                        <Text style={styles.neutralText}>Cancel</Text>
                      </FadePressable>
                      <FadePressable
                        accessibilityRole="button"
                        disabled={saving}
                        style={[styles.viewerButton, styles.danger, saving && ui.disabled]}
                        onPress={() =>
                          void save(async () => {
                            await cloudViewerGrants.revoke(profileId, grant.id);
                            setConfirmRevoke(null);
                          }, 'Viewer access revoked.')
                        }
                      >
                        <Text style={ui.primaryText}>
                          {saving ? 'Revoking...' : 'Revoke access'}
                        </Text>
                      </FadePressable>
                    </View>
                  </View>
                ) : editingGrant === grant.id ? (
                  <View style={styles.editor}>
                    {(['summary', 'summary_and_route'] as const).map((choice) => (
                      <FadePressable
                        key={choice}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: editScope === choice }}
                        disabled={saving}
                        style={[styles.option, editScope === choice && styles.selected]}
                        onPress={() => setEditScope(choice)}
                      >
                        <View style={[styles.radio, editScope === choice && styles.radioSelected]}>
                          {editScope === choice && <View style={styles.radioDot} />}
                        </View>
                        <Text style={ui.label}>{scopeLabel(choice)}</Text>
                      </FadePressable>
                    ))}
                    {!!error && (
                      <Text accessibilityRole="alert" style={styles.errorNotice}>
                        {error.replace(
                          /\s+Check your connection and retry/gi,
                          '\nCheck your connection and retry',
                        )}
                      </Text>
                    )}
                    <View style={styles.viewerActions}>
                      <FadePressable
                        accessibilityRole="button"
                        disabled={saving}
                        style={[styles.viewerButton, styles.cancelButton, saving && ui.disabled]}
                        onPress={() => setEditingGrant(null)}
                      >
                        <Text style={styles.neutralText}>Cancel</Text>
                      </FadePressable>
                      <FadePressable
                        accessibilityRole="button"
                        disabled={saving}
                        style={[styles.viewerButton, ui.primary, saving && ui.disabled]}
                        onPress={() =>
                          void save(async () => {
                            await cloudViewerGrants.changeScope(profileId, grant.id, editScope);
                            setEditingGrant(null);
                          }, 'Viewer access updated.')
                        }
                      >
                        <Text style={ui.primaryText}>{saving ? 'Saving...' : 'Save'}</Text>
                      </FadePressable>
                    </View>
                  </View>
                ) : (
                  <View style={styles.viewerActions}>
                    <FadePressable
                      accessibilityRole="button"
                      disabled={saving}
                      style={[styles.viewerButton, styles.cancelButton, saving && ui.disabled]}
                      onPress={() => {
                        setEditingGrant(grant.id);
                        setEditScope(grant.scope);
                        setConfirmRevoke(null);
                      }}
                    >
                      <Text style={styles.neutralText}>Change access</Text>
                    </FadePressable>
                    <FadePressable
                      accessibilityRole="button"
                      disabled={saving}
                      style={[styles.viewerButton, styles.revokeButton, saving && ui.disabled]}
                      onPress={() => {
                        setConfirmRevoke(grant.id);
                        setEditingGrant(null);
                      }}
                    >
                      <Text style={styles.dangerText}>Revoke access</Text>
                    </FadePressable>
                  </View>
                )}
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </ScreenSafeArea>
  );
}

const styles = StyleSheet.create({
  options: { gap: 8 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: Radius.control,
  },
  optionCopy: { flex: 1, minWidth: 0, gap: 2 },
  selected: { backgroundColor: Palette.tealSoft, borderColor: Palette.teal },
  radio: {
    width: 18,
    height: 18,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    borderColor: Palette.textSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: Palette.teal },
  radioDot: { width: 8, height: 8, borderRadius: Radius.pill, backgroundColor: Palette.teal },
  viewers: { gap: 12 },
  viewerCard: {
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Palette.border,
    gap: 14,
    backgroundColor: Palette.background,
  },
  viewerHeading: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  viewerAvatar: {
    width: 38,
    height: 38,
    backgroundColor: Palette.surface,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  viewerInitial: { color: Palette.textSecondary, fontWeight: '700', fontSize: 15 },
  viewerEmail: {
    flex: 1,
    minWidth: 0,
    color: Palette.text,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 21,
  },
  scopePill: {
    alignSelf: 'center',
    alignItems: 'center',
    maxWidth: '100%',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surface,
  },
  scopeText: { textAlign: 'center', fontSize: 12, fontWeight: '600', color: Palette.textSecondary },
  routePill: { backgroundColor: Palette.tealSoft },
  routeText: { color: Palette.teal },
  viewerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  viewerButton: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: 46,
    borderRadius: Radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelButton: {
    borderWidth: 1,
    borderColor: Palette.border,
    backgroundColor: Palette.background,
  },
  revokeButton: { backgroundColor: Palette.dangerSoft },
  neutralText: { color: Palette.text, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  confirmTitle: { color: Palette.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  confirmBody: { color: Palette.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  editor: { gap: 10 },
  empty: { color: Palette.textSecondary, textAlign: 'center', fontSize: 14, paddingVertical: 8 },
  errorNotice: {
    color: Palette.amber,
    backgroundColor: Palette.amberSoft,
    padding: 12,
    borderRadius: 14,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  successNotice: {
    color: Palette.teal,
    backgroundColor: Palette.tealSoft,
    padding: 12,
    borderRadius: 14,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  },
  confirm: {
    backgroundColor: Palette.dangerSoft,
    borderRadius: Radius.control,
    padding: 12,
    gap: 10,
  },
  danger: { backgroundColor: Palette.danger },
  dangerText: { color: Palette.danger, textAlign: 'center', fontSize: 14, fontWeight: '700' },
});
