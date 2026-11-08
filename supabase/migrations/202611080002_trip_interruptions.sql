-- Preserve interruption periods, including empty recordings, through the existing atomic save RPC.
BEGIN;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS interruptions jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.trips ADD CONSTRAINT trip_interruptions_array CHECK (jsonb_typeof(interruptions) = 'array');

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
    (id, driver_profile_id, started_at, ended_at, source, status, is_example, interruptions)
  VALUES ((payload->>'id')::uuid, profile_id,
    (payload->>'startedAt')::timestamptz, (payload->>'endedAt')::timestamptz,
    payload->>'source', 'saved', COALESCE((payload->>'isExample')::boolean, false), COALESCE(payload->'interruptions', '[]'::jsonb))
  ON CONFLICT (id) DO UPDATE SET started_at = EXCLUDED.started_at,
    ended_at = EXCLUDED.ended_at, source = EXCLUDED.source, status = 'saved',
    is_example = EXCLUDED.is_example, interruptions = EXCLUDED.interruptions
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
COMMIT;

