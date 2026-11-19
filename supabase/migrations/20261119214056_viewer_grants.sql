BEGIN;

CREATE TABLE public.access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id) ON DELETE CASCADE,
  viewer_account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  scope text NOT NULL CHECK (scope IN ('summary', 'summary_and_route')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CHECK (updated_at >= created_at),
  CHECK (
    (status = 'active' AND revoked_at IS NULL) OR
    (status = 'revoked' AND revoked_at BETWEEN created_at AND updated_at AND revoked_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX access_grants_one_active_per_viewer
  ON public.access_grants (driver_profile_id, viewer_account_id)
  WHERE status = 'active';

CREATE INDEX access_grants_by_driver ON public.access_grants (driver_profile_id);
CREATE INDEX access_grants_by_viewer ON public.access_grants (viewer_account_id, status);

ALTER TABLE public.access_grants ENABLE ROW LEVEL SECURITY;

-- Grant and revoke operations will check ownership before writing.
REVOKE ALL ON public.access_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.access_grants TO authenticated;

CREATE POLICY access_grants_owner_read ON public.access_grants
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1
      FROM public.driver_profiles AS profile
      WHERE profile.id = access_grants.driver_profile_id
        AND profile.account_id = (SELECT auth.uid())
    )
  );

COMMIT;
