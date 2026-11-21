BEGIN;

-- Only a trusted database administrator provisions this allowlist.
CREATE TABLE roadmetrics_private.staff_accounts (
  account_id uuid PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  provisioned_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE roadmetrics_private.staff_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON roadmetrics_private.staff_accounts FROM PUBLIC, anon, authenticated;

CREATE FUNCTION roadmetrics_private.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM roadmetrics_private.staff_accounts WHERE account_id=(SELECT auth.uid())
  );
$$;

CREATE INDEX trips_saved_activity_period ON public.trips(started_at) WHERE status='saved';

-- A private definer is necessary for aggregate-only access across owners.
-- It never grants staff raw trip/reading access or accepts a caller-supplied identity.
CREATE FUNCTION roadmetrics_private.staff_activity_totals(start_date date, end_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT roadmetrics_private.is_staff() THEN
    RAISE EXCEPTION 'Staff access required.' USING ERRCODE='42501';
  END IF;
  IF start_date IS NULL OR end_date IS NULL OR NOT isfinite(start_date) OR NOT isfinite(end_date)
    OR start_date < DATE '1900-01-01' OR end_date > DATE '9999-12-30'
    OR end_date < start_date OR end_date-start_date > 365 THEN
    RAISE EXCEPTION 'Choose an inclusive period of 1 to 366 days.' USING ERRCODE='22023';
  END IF;
  WITH selected AS (
    SELECT t.id, t.source, t.is_example, a.status AS analysis_status,
      latest.status AS attempt_status
    FROM public.trips t
    LEFT JOIN public.trip_analysis a ON a.trip_id=t.id
    LEFT JOIN LATERAL (
      SELECT attempt.status FROM public.analysis_attempts attempt WHERE attempt.trip_id=t.id
      ORDER BY attempt.started_at DESC, attempt.id DESC LIMIT 1
    ) latest ON true
    WHERE t.status='saved'
      AND t.started_at >= (start_date::timestamp AT TIME ZONE 'America/Toronto')
      AND t.started_at < ((end_date+1)::timestamp AT TIME ZONE 'America/Toronto')
  ), counts AS (
    SELECT count(*) AS trips,
      count(*) FILTER (WHERE source='gps') AS recorded,
      count(*) FILTER (WHERE source='csv') AS imported,
      count(*) FILTER (WHERE is_example) AS examples,
      count(*) FILTER (WHERE analysis_status='complete') AS complete,
      count(*) FILTER (WHERE analysis_status='insufficient-data') AS insufficient,
      count(*) FILTER (WHERE analysis_status IS NULL) AS missing,
      count(*) FILTER (WHERE attempt_status='pending') AS pending,
      count(*) FILTER (WHERE attempt_status='failed') AS failed,
      count(*) FILTER (WHERE attempt_status IS NULL) AS unreported
    FROM selected
  ) SELECT jsonb_build_object(
    'startDate',start_date,'endDate',end_date,'timeZone','America/Toronto',
    'trips',trips,'recordedTrips',recorded,'importedTrips',imported,'exampleTrips',examples,
    'completeAnalyses',complete,'insufficientAnalyses',insufficient,'missingAnalyses',missing,
    'reportedPendingTrips',pending,'reportedFailedTrips',failed,'unreportedTrips',unreported,
    'allTripsHaveReports',unreported=0,
    'failedTrips',CASE WHEN unreported=0 THEN failed ELSE NULL END
  ) INTO result FROM counts;
  RETURN result;
END;
$$;

CREATE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT roadmetrics_private.is_staff();
$$;
CREATE FUNCTION public.staff_activity_totals(start_date date, end_date date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT roadmetrics_private.staff_activity_totals(start_date,end_date);
$$;
REVOKE EXECUTE ON FUNCTION roadmetrics_private.is_staff(),
  roadmetrics_private.staff_activity_totals(date,date), public.is_staff(),
  public.staff_activity_totals(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION roadmetrics_private.is_staff(),
  roadmetrics_private.staff_activity_totals(date,date), public.is_staff(),
  public.staff_activity_totals(date,date) TO authenticated;

COMMIT;
