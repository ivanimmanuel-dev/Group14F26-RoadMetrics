BEGIN;

CREATE TABLE public.analysis_attempts (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL CHECK (isfinite(started_at)),
  reported_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL CHECK (status IN ('pending','complete','insufficient-data','failed')),
  failure_category text CHECK (failure_category IN ('connection','access','load-failed','calculation-failed','save-failed')),
  CHECK ((status = 'failed' AND failure_category IS NOT NULL) OR (status <> 'failed' AND failure_category IS NULL))
);
CREATE INDEX analysis_attempts_latest ON public.analysis_attempts(trip_id, started_at DESC, id);
ALTER TABLE public.analysis_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analysis_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.analysis_attempts TO authenticated;
CREATE POLICY analysis_attempts_owner ON public.analysis_attempts FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.trips t JOIN public.driver_profiles p ON p.id=t.driver_profile_id
    WHERE t.id=analysis_attempts.trip_id AND p.account_id=(SELECT auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.trips t JOIN public.driver_profiles p ON p.id=t.driver_profile_id
    WHERE t.id=analysis_attempts.trip_id AND p.account_id=(SELECT auth.uid())));

-- Enforce the same lifecycle for direct table writes and checked RPC writes.
CREATE FUNCTION public.enforce_analysis_attempt_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.trip_id IS DISTINCT FROM OLD.trip_id
      OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
      RAISE EXCEPTION 'Analysis attempt identity cannot change.' USING ERRCODE='23514';
    END IF;
    IF OLD.status<>'pending' AND (NEW.status IS DISTINCT FROM OLD.status
      OR NEW.failure_category IS DISTINCT FROM OLD.failure_category) THEN
      RAISE EXCEPTION 'A terminal analysis attempt cannot change.' USING ERRCODE='23514';
    END IF;
  END IF;
  -- RLS applies here too. Hold the parent against concurrent deletion.
  PERFORM 1 FROM public.trips t WHERE t.id=NEW.trip_id AND t.status='saved' FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Saved trip not available.' USING ERRCODE='42501';
  END IF;
  IF TG_OP='UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status
    AND NEW.failure_category IS NOT DISTINCT FROM OLD.failure_category THEN
    NEW.reported_at := OLD.reported_at;
  ELSE
    NEW.reported_at := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_analysis_attempt_transition() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER analysis_attempt_transition BEFORE INSERT OR UPDATE ON public.analysis_attempts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_analysis_attempt_transition();

CREATE FUNCTION public.report_analysis_attempt(payload jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  target_trip uuid := (payload->>'tripId')::uuid;
  target_profile uuid := (payload->>'driverProfileId')::uuid;
  attempt_id uuid := (payload->>'id')::uuid;
  attempt_start timestamptz := (payload->>'startedAt')::timestamptz;
  attempt_status text := payload->>'status';
  category text := payload->>'failureCategory';
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.driver_profiles p
    WHERE p.id=target_profile AND p.account_id=(SELECT auth.uid())) THEN
    RAISE EXCEPTION 'Choose a driver profile owned by your account.' USING ERRCODE='42501';
  END IF;
  -- Lock the parent while reporting. Deletion either wins first (false), or
  -- cascades this report afterward; a report never recreates its parent.
  PERFORM 1 FROM public.trips t WHERE t.id=target_trip AND t.driver_profile_id=target_profile
    AND t.status='saved' FOR KEY SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF attempt_id IS NULL OR attempt_start IS NULL OR NOT isfinite(attempt_start)
    OR attempt_status IS NULL OR attempt_status NOT IN ('pending','complete','insufficient-data','failed')
    OR (attempt_status='failed' AND (category IS NULL OR category NOT IN
      ('connection','access','load-failed','calculation-failed','save-failed')))
    OR (attempt_status<>'failed' AND category IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid analysis attempt report.' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.analysis_attempts AS existing(id,trip_id,started_at,status,failure_category)
    VALUES(attempt_id,target_trip,attempt_start,attempt_status,category)
  ON CONFLICT (id) DO UPDATE SET status=EXCLUDED.status,failure_category=EXCLUDED.failure_category,
    reported_at=clock_timestamp()
  WHERE existing.trip_id=EXCLUDED.trip_id AND existing.started_at=EXCLUDED.started_at
    AND existing.status='pending' AND EXCLUDED.status<>'pending';
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.report_analysis_attempt(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_analysis_attempt(jsonb) TO authenticated;

COMMIT;
