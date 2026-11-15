BEGIN;

CREATE FUNCTION public.replace_trip_analysis(payload jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
    saved_analysis_id uuid;
    target_trip uuid := (payload->>'tripId')::uuid;
    target_profile uuid := (payload->>'driverProfileId')::uuid;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.trips t
        JOIN public.driver_profiles p ON p.id = t.driver_profile_id
        WHERE t.id = target_trip AND p.id = target_profile
          AND p.account_id = (SELECT auth.uid()) AND t.status = 'saved'
    ) THEN
        RAISE EXCEPTION 'Saved trip not available.' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(payload->'events') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Analysis events must be an array.' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(payload->'events') AS e(event)
        WHERE event->>'ruleVersion' IS DISTINCT FROM payload->'policy'->>'version'
    ) THEN
        RAISE EXCEPTION 'Event rule version must match the analysis.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.trip_analysis (
        trip_id, rule_version, rule_snapshot, duration_seconds, route_coverage,
        speed_coverage, status, score, deductions, insufficient_reason
    ) VALUES (
        target_trip, payload->'policy'->>'version', payload->'policy',
        (payload->>'durationSeconds')::double precision,
        (payload->>'routeCoverage')::double precision,
        (payload->>'speedCoverage')::double precision,
        payload->>'status', (payload->>'score')::integer,
        NULLIF(payload->'deductions', 'null'::jsonb), payload->>'reason'
    )
    ON CONFLICT (trip_id) DO UPDATE SET
        rule_version = EXCLUDED.rule_version,
        rule_snapshot = EXCLUDED.rule_snapshot,
        duration_seconds = EXCLUDED.duration_seconds,
        route_coverage = EXCLUDED.route_coverage,
        speed_coverage = EXCLUDED.speed_coverage,
        status = EXCLUDED.status,
        score = EXCLUDED.score,
        deductions = EXCLUDED.deductions,
        insufficient_reason = EXCLUDED.insufficient_reason
    RETURNING id INTO saved_analysis_id;

    -- The upsert holds the analysis row lock while its event set is replaced.
    DELETE FROM public.driving_events WHERE analysis_id = saved_analysis_id;

    INSERT INTO public.driving_events (
        analysis_id, event_index, kind, started_at, ended_at, threshold, peak_value, unit, evidence
    )
    SELECT saved_analysis_id, (ordinality - 1)::integer, event->>'kind',
        (event->>'startedAt')::timestamptz, (event->>'endedAt')::timestamptz,
        (event->>'threshold')::double precision, (event->>'peakValue')::double precision,
        event->>'unit', event->'intervals'
    FROM jsonb_array_elements(payload->'events') WITH ORDINALITY AS e(event, ordinality);
END;
$$;

CREATE FUNCTION public.get_trip_analysis(profile_id uuid, trip_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
    SELECT jsonb_build_object(
        'tripId', a.trip_id,
        'driverProfileId', t.driver_profile_id,
        'policy', a.rule_snapshot,
        'durationSeconds', a.duration_seconds,
        'routeCoverage', a.route_coverage,
        'speedCoverage', a.speed_coverage,
        'status', a.status,
        'score', a.score,
        'events', COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
                'kind', e.kind,
                'startedAt', e.started_at,
                'endedAt', e.ended_at,
                'ruleVersion', a.rule_version,
                'unit', e.unit,
                'threshold', e.threshold,
                'peakValue', e.peak_value,
                'intervals', e.evidence
            ) ORDER BY e.event_index)
            FROM public.driving_events e WHERE e.analysis_id = a.id
        ), '[]'::jsonb)
    ) || CASE WHEN a.status = 'complete'
        THEN jsonb_build_object('deductions', a.deductions)
        ELSE jsonb_build_object('reason', a.insufficient_reason)
    END
    FROM public.trip_analysis a
    JOIN public.trips t ON t.id = a.trip_id
    JOIN public.driver_profiles p ON p.id = t.driver_profile_id
    WHERE t.id = $2 AND p.id = $1 AND p.account_id = (SELECT auth.uid())
      AND t.status = 'saved';
$$;

REVOKE EXECUTE ON FUNCTION public.replace_trip_analysis(jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_trip_analysis(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_trip_analysis(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trip_analysis(uuid, uuid) TO authenticated;

COMMIT;
