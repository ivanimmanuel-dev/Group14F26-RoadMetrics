-- Store the current analysis and its event evidence for each trip (AB#86).
BEGIN;

CREATE TABLE public.trip_analysis (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL UNIQUE REFERENCES public.trips(id) ON DELETE CASCADE,
    rule_version TEXT NOT NULL CHECK (btrim(rule_version) <> ''),
    rule_snapshot JSONB NOT NULL CHECK (jsonb_typeof(rule_snapshot) = 'object'),
    duration_seconds DOUBLE PRECISION CHECK (duration_seconds >= 0 AND duration_seconds < 'Infinity'::double precision),
    route_coverage DOUBLE PRECISION CHECK (route_coverage BETWEEN 0 AND 1),
    speed_coverage DOUBLE PRECISION CHECK (speed_coverage BETWEEN 0 AND 1),
    status TEXT NOT NULL,
    score INTEGER CHECK (score >= 0),
    deductions JSONB CHECK (jsonb_typeof(deductions) = 'array'),
    insufficient_reason TEXT CHECK (insufficient_reason IN ('invalid-duration', 'short-trip', 'low-speed-coverage')),
    CHECK (
        (status = 'complete' AND score IS NOT NULL AND deductions IS NOT NULL AND insufficient_reason IS NULL)
        OR
        (status = 'insufficient-data' AND score IS NULL AND deductions IS NULL AND insufficient_reason IS NOT NULL)
    )
);

CREATE TABLE public.driving_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    analysis_id UUID NOT NULL REFERENCES public.trip_analysis(id) ON DELETE CASCADE,
    event_index INTEGER NOT NULL CHECK (event_index >= 0),
    kind TEXT NOT NULL CHECK (kind IN ('acceleration', 'braking', 'speed-threshold')),
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL CHECK (ended_at > started_at),
    threshold DOUBLE PRECISION NOT NULL,
    peak_value DOUBLE PRECISION NOT NULL,
    unit TEXT NOT NULL,
    evidence JSONB NOT NULL CHECK (jsonb_typeof(evidence) = 'array' AND evidence <> '[]'::jsonb),
    UNIQUE (analysis_id, event_index),
    CHECK ((kind = 'speed-threshold' AND unit = 'km/h')
        OR (kind IN ('acceleration', 'braking') AND unit = 'm/s²'))
);

ALTER TABLE public.trip_analysis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driving_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.trip_analysis, public.driving_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trip_analysis, public.driving_events TO authenticated;

CREATE POLICY trip_analysis_owner ON public.trip_analysis FOR ALL TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.trips t
    JOIN public.driver_profiles p ON p.id = t.driver_profile_id
    WHERE t.id = trip_analysis.trip_id AND p.account_id = (SELECT auth.uid())
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.trips t
    JOIN public.driver_profiles p ON p.id = t.driver_profile_id
    WHERE t.id = trip_analysis.trip_id AND p.account_id = (SELECT auth.uid())
));

CREATE POLICY driving_events_owner ON public.driving_events FOR ALL TO authenticated
USING (EXISTS (
    SELECT 1 FROM public.trip_analysis a
    JOIN public.trips t ON t.id = a.trip_id
    JOIN public.driver_profiles p ON p.id = t.driver_profile_id
    WHERE a.id = driving_events.analysis_id AND p.account_id = (SELECT auth.uid())
))
WITH CHECK (EXISTS (
    SELECT 1 FROM public.trip_analysis a
    JOIN public.trips t ON t.id = a.trip_id
    JOIN public.driver_profiles p ON p.id = t.driver_profile_id
    WHERE a.id = driving_events.analysis_id AND p.account_id = (SELECT auth.uid())
));

COMMIT;
