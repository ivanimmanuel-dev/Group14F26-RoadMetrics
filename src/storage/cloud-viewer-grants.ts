import { supabase } from '@/lib/supabase';

export type ViewerScope = 'summary' | 'summary_and_route';

export type ViewerGrant = {
  id: string;
  viewer_email: string;
  scope: ViewerScope;
};

export const cloudViewerGrants = {
  async list(profileId: string): Promise<ViewerGrant[]> {
    const { data, error } = await supabase.rpc('list_viewer_grants', { profile_id: profileId });
    if (error) throw new Error(error.message);
    return data ?? [];
  },

  async grant(profileId: string, email: string, scope: ViewerScope): Promise<void> {
    const { error } = await supabase.rpc('grant_viewer_access', {
      profile_id: profileId,
      viewer_email: email,
      grant_scope: scope,
    });
    if (error) throw new Error(error.message);
  },

  async changeScope(profileId: string, grantId: string, scope: ViewerScope): Promise<void> {
    const { error } = await supabase.rpc('change_viewer_scope', {
      profile_id: profileId,
      grant_id: grantId,
      new_scope: scope,
    });
    if (error) throw new Error(error.message);
  },

  async revoke(profileId: string, grantId: string): Promise<void> {
    const { error } = await supabase.rpc('revoke_viewer_access', {
      profile_id: profileId,
      grant_id: grantId,
    });
    if (error) throw new Error(error.message);
  },
};
