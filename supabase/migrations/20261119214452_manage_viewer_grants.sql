BEGIN;

CREATE SCHEMA IF NOT EXISTS roadmetrics_private;
REVOKE ALL ON SCHEMA roadmetrics_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA roadmetrics_private TO authenticated;

CREATE FUNCTION roadmetrics_private.grant_viewer_access(profile_id uuid, viewer_email text, grant_scope text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  normalized_email text := lower(btrim(viewer_email));
  viewer_id uuid;
  grant_id uuid;
  active_scope text;
BEGIN
  PERFORM 1 FROM public.driver_profiles AS profile
    WHERE profile.id = profile_id AND profile.account_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose a driver profile owned by your account.' USING ERRCODE = '42501';
  END IF;
  IF grant_scope IS NULL OR grant_scope NOT IN ('summary', 'summary_and_route') THEN
    RAISE EXCEPTION 'Choose a valid sharing scope.' USING ERRCODE = '22023';
  END IF;
  IF normalized_email IS NULL OR length(normalized_email) > 254
    OR normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter the viewer''s email address.' USING ERRCODE = '22023';
  END IF;

  BEGIN
    SELECT account.id INTO STRICT viewer_id
    FROM public.accounts AS account JOIN auth.users AS viewer ON viewer.id = account.id
    WHERE lower(viewer.email) = normalized_email AND viewer.email_confirmed_at IS NOT NULL
      AND account.id <> auth.uid();
  EXCEPTION WHEN no_data_found OR too_many_rows THEN
    RAISE EXCEPTION 'Use the email of another signed-in RoadMetrics account.' USING ERRCODE = '22023';
  END;

  SELECT access_grant.id, access_grant.scope INTO grant_id, active_scope
  FROM public.access_grants AS access_grant
  WHERE access_grant.driver_profile_id = profile_id
    AND access_grant.viewer_account_id = viewer_id AND access_grant.status = 'active';

  IF FOUND THEN
    IF active_scope <> grant_scope THEN
      RAISE EXCEPTION 'This viewer already has access. Change the scope on their existing grant.' USING ERRCODE = '22023';
    END IF;
    RETURN grant_id;
  END IF;

  INSERT INTO public.access_grants (driver_profile_id, viewer_account_id, scope)
    VALUES (profile_id, viewer_id, grant_scope) RETURNING id INTO grant_id;
  RETURN grant_id;
END;
$$;

CREATE FUNCTION roadmetrics_private.list_viewer_grants(profile_id uuid)
RETURNS TABLE (id uuid, viewer_email text, scope text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT access_grant.id, viewer.email::text, access_grant.scope
  FROM public.access_grants AS access_grant
  JOIN public.driver_profiles AS profile ON profile.id = access_grant.driver_profile_id
  JOIN auth.users AS viewer ON viewer.id = access_grant.viewer_account_id
  WHERE profile.id = profile_id AND profile.account_id = auth.uid()
    AND access_grant.status = 'active'
  ORDER BY access_grant.created_at, access_grant.id;
$$;

CREATE FUNCTION roadmetrics_private.update_viewer_grant(profile_id uuid, grant_id uuid, new_scope text, revoke_grant boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  grant_status text;
  existing_scope text;
  changed_at timestamptz;
BEGIN
  PERFORM 1 FROM public.driver_profiles AS profile
    WHERE profile.id = profile_id AND profile.account_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose a driver profile owned by your account.' USING ERRCODE = '42501';
  END IF;
  IF revoke_grant IS NULL OR (NOT revoke_grant AND
      (new_scope IS NULL OR new_scope NOT IN ('summary', 'summary_and_route'))) THEN
    RAISE EXCEPTION 'Choose a valid sharing scope.' USING ERRCODE = '22023';
  END IF;

  SELECT access_grant.status, access_grant.scope, greatest(access_grant.updated_at, clock_timestamp())
    INTO grant_status, existing_scope, changed_at
    FROM public.access_grants AS access_grant
    WHERE access_grant.id = grant_id AND access_grant.driver_profile_id = profile_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Viewer grant is unavailable.' USING ERRCODE = '42501';
  END IF;

  IF revoke_grant THEN
    IF grant_status = 'active' THEN
      UPDATE public.access_grants SET status = 'revoked', revoked_at = changed_at, updated_at = changed_at
        WHERE id = grant_id;
    END IF;
  ELSIF grant_status <> 'active' THEN
    RAISE EXCEPTION 'This viewer grant has been revoked.' USING ERRCODE = '22023';
  ELSIF existing_scope <> new_scope THEN
    UPDATE public.access_grants SET scope = new_scope, updated_at = changed_at WHERE id = grant_id;
  END IF;
END;
$$;

CREATE FUNCTION public.grant_viewer_access(profile_id uuid, viewer_email text, grant_scope text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.grant_viewer_access(profile_id, viewer_email, grant_scope);
$$;

CREATE FUNCTION public.list_viewer_grants(profile_id uuid)
RETURNS TABLE (id uuid, viewer_email text, scope text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT * FROM roadmetrics_private.list_viewer_grants(profile_id);
$$;

CREATE FUNCTION public.change_viewer_scope(profile_id uuid, grant_id uuid, new_scope text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.update_viewer_grant(profile_id, grant_id, new_scope, false);
$$;

CREATE FUNCTION public.revoke_viewer_access(profile_id uuid, grant_id uuid)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.update_viewer_grant(profile_id, grant_id, null, true);
$$;

REVOKE EXECUTE ON FUNCTION
  roadmetrics_private.grant_viewer_access(uuid, text, text),
  roadmetrics_private.list_viewer_grants(uuid),
  roadmetrics_private.update_viewer_grant(uuid, uuid, text, boolean),
  public.grant_viewer_access(uuid, text, text),
  public.list_viewer_grants(uuid),
  public.change_viewer_scope(uuid, uuid, text),
  public.revoke_viewer_access(uuid, uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  roadmetrics_private.grant_viewer_access(uuid, text, text),
  roadmetrics_private.list_viewer_grants(uuid),
  roadmetrics_private.update_viewer_grant(uuid, uuid, text, boolean),
  public.grant_viewer_access(uuid, text, text),
  public.list_viewer_grants(uuid),
  public.change_viewer_scope(uuid, uuid, text),
  public.revoke_viewer_access(uuid, uuid)
TO authenticated;

COMMIT;
