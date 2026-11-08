-- Records the RLS and save RPC applied during Sprint 1 setup.
BEGIN;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.readings ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.accounts, public.driver_profiles,
  public.trips, public.readings TO authenticated;

DROP POLICY IF EXISTS accounts_owner ON public.accounts;
CREATE POLICY accounts_owner ON public.accounts FOR ALL TO authenticated
USING (id = (SELECT auth.uid())) WITH CHECK (id = (SELECT auth.uid()));
DROP POLICY IF EXISTS profiles_owner ON public.driver_profiles;
CREATE POLICY profiles_owner ON public.driver_profiles FOR ALL TO authenticated
USING (account_id = (SELECT auth.uid())) WITH CHECK (account_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS trips_owner ON public.trips;
CREATE POLICY trips_owner ON public.trips FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.driver_profiles p
  WHERE p.id = trips.driver_profile_id AND p.account_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.driver_profiles p
  WHERE p.id = trips.driver_profile_id AND p.account_id = (SELECT auth.uid())));
DROP POLICY IF EXISTS readings_owner ON public.readings;
CREATE POLICY readings_owner ON public.readings FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.trips t JOIN public.driver_profiles p
  ON p.id = t.driver_profile_id WHERE t.id = readings.trip_id
  AND p.account_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.trips t JOIN public.driver_profiles p
  ON p.id = t.driver_profile_id WHERE t.id = readings.trip_id
  AND p.account_id = (SELECT auth.uid())));

CREATE OR REPLACE FUNCTION public.save_trip(payload jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  saved_id uuid;
  profile_id uuid := (payload->>'driverProfileId')::uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in first.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.driver_profiles
    WHERE id = profile_id AND account_id = auth.uid()) THEN
    RAISE EXCEPTION 'Driver profile not authorized.';
  END IF;
  IF jsonb_typeof(payload->'samples') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Trip readings must be an array.';
  END IF;
  INSERT INTO public.trips AS existing
    (id, driver_profile_id, started_at, ended_at, source, status)
  VALUES ((payload->>'id')::uuid, profile_id,
    (payload->>'startedAt')::timestamptz, (payload->>'endedAt')::timestamptz,
    payload->>'source', 'saved')
  ON CONFLICT (id) DO UPDATE SET started_at = EXCLUDED.started_at,
    ended_at = EXCLUDED.ended_at, source = EXCLUDED.source, status = 'saved'
  WHERE existing.driver_profile_id = EXCLUDED.driver_profile_id
  RETURNING id INTO saved_id;
  IF saved_id IS NULL THEN RAISE EXCEPTION 'Trip ownership mismatch.'; END IF;
  DELETE FROM public.readings WHERE trip_id = saved_id;
  INSERT INTO public.readings (trip_id, sequence, observed_at, latitude,
    longitude, speed, speed_unit, source, quality_flags)
  SELECT saved_id, (sample->>'sequence')::integer,
    (sample->>'observedAt')::timestamptz,
    (sample->>'latitude')::double precision, (sample->>'longitude')::double precision,
    (sample->>'speed')::double precision, sample->>'speedUnit', sample->>'source',
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(sample->'qualityFlags', '[]'::jsonb)))
  FROM jsonb_array_elements(payload->'samples') AS sample;
  RETURN saved_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_trip(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_trip(jsonb) TO authenticated;
COMMIT;
