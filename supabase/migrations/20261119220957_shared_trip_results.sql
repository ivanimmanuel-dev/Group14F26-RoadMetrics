BEGIN;

CREATE FUNCTION roadmetrics_private.list_shared_drivers()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', driver.id, 'displayName', driver.display_name, 'scope', access_grant.scope
  ) ORDER BY driver.display_name, driver.id), '[]'::jsonb)
  FROM public.access_grants AS access_grant
  JOIN public.driver_profiles AS driver ON driver.id = access_grant.driver_profile_id
  WHERE access_grant.viewer_account_id = (SELECT auth.uid()) AND access_grant.status = 'active';
$$;

CREATE FUNCTION roadmetrics_private.list_shared_trips(profile_id uuid, page_offset integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'scope', access_grant.scope,
    'trips', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', trip.id,
        'startedAt', trip.started_at,
        'endedAt', trip.ended_at,
        'durationSeconds', extract(epoch FROM trip.ended_at - trip.started_at),
        'source', trip.source,
        'isExample', trip.is_example,
        'analysisStatus', coalesce(analysis.status, 'unavailable'),
        'score', analysis.score
      ) ORDER BY trip.started_at DESC NULLS LAST, trip.id)
      FROM (
        SELECT saved.id, saved.started_at, saved.ended_at, saved.source, saved.is_example
        FROM public.trips AS saved
        WHERE saved.driver_profile_id = profile_id AND saved.status = 'saved'
        ORDER BY saved.started_at DESC NULLS LAST, saved.id
        LIMIT 50 OFFSET greatest(page_offset, 0)
      ) AS trip
      LEFT JOIN public.trip_analysis AS analysis ON analysis.trip_id = trip.id
    ), '[]'::jsonb)
  )
  FROM public.access_grants AS access_grant
  WHERE access_grant.driver_profile_id = profile_id
    AND access_grant.viewer_account_id = (SELECT auth.uid()) AND access_grant.status = 'active';
$$;

CREATE FUNCTION roadmetrics_private.get_shared_route(profile_id uuid, trip_id uuid, after_sequence integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'tripId', trip.id,
    'driverProfileId', trip.driver_profile_id,
    'startedAt', trip.started_at,
    'endedAt', trip.ended_at,
    'source', trip.source,
    'interruptions', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'startedAt', marker.value->'startedAt', 'endedAt', marker.value->'endedAt',
        'reason', marker.value->'reason'
      ) ORDER BY marker.ordinality)
      FROM jsonb_array_elements(trip.interruptions) WITH ORDINALITY AS marker(value, ordinality)
    ), '[]'::jsonb),
    'samples', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'sequence', point.sequence,
        'observedAt', point.observed_at,
        'latitude', point.latitude,
        'longitude', point.longitude,
        'qualityFlags', point.quality_flags
      ) ORDER BY point.sequence)
      FROM (
        SELECT reading.sequence, reading.observed_at, reading.latitude, reading.longitude, reading.quality_flags
        FROM public.readings AS reading
        WHERE reading.trip_id = trip.id AND reading.sequence > coalesce(after_sequence, -1)
        ORDER BY reading.sequence
        LIMIT 500
      ) AS point
    ), '[]'::jsonb)
  )
  FROM public.trips AS trip
  JOIN public.access_grants AS access_grant ON access_grant.driver_profile_id = trip.driver_profile_id
  WHERE trip.id = $2 AND trip.driver_profile_id = $1 AND trip.status = 'saved'
    AND access_grant.viewer_account_id = (SELECT auth.uid())
    AND access_grant.status = 'active' AND access_grant.scope = 'summary_and_route';
$$;

CREATE FUNCTION public.list_shared_drivers()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.list_shared_drivers();
$$;

CREATE FUNCTION public.list_shared_trips(profile_id uuid, page_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.list_shared_trips(profile_id, page_offset);
$$;

CREATE FUNCTION public.get_shared_route(profile_id uuid, trip_id uuid, after_sequence integer DEFAULT -1)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT roadmetrics_private.get_shared_route(profile_id, trip_id, after_sequence);
$$;

REVOKE EXECUTE ON FUNCTION
  roadmetrics_private.list_shared_drivers(),
  roadmetrics_private.list_shared_trips(uuid, integer),
  roadmetrics_private.get_shared_route(uuid, uuid, integer),
  public.list_shared_drivers(),
  public.list_shared_trips(uuid, integer),
  public.get_shared_route(uuid, uuid, integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  roadmetrics_private.list_shared_drivers(),
  roadmetrics_private.list_shared_trips(uuid, integer),
  roadmetrics_private.get_shared_route(uuid, uuid, integer),
  public.list_shared_drivers(),
  public.list_shared_trips(uuid, integer),
  public.get_shared_route(uuid, uuid, integer)
TO authenticated;

COMMIT;
