BEGIN;

-- Minimal owner-scoped retired IDs; no route, reading, score or trip dates.
-- This schema is not exposed by the Data API. RLS still protects SQL access.
CREATE SCHEMA IF NOT EXISTS roadmetrics_private;
REVOKE ALL ON SCHEMA roadmetrics_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA roadmetrics_private TO authenticated;

CREATE TABLE roadmetrics_private.deleted_trips (
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL,
  driver_profile_id uuid NOT NULL,
  PRIMARY KEY (account_id, trip_id)
);
ALTER TABLE roadmetrics_private.deleted_trips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON roadmetrics_private.deleted_trips FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON roadmetrics_private.deleted_trips TO authenticated;
CREATE POLICY deleted_trips_owner_read ON roadmetrics_private.deleted_trips
  FOR SELECT TO authenticated USING (account_id = (SELECT auth.uid()));
CREATE POLICY deleted_trips_owned_existing_insert ON roadmetrics_private.deleted_trips
  FOR INSERT TO authenticated WITH CHECK (
    account_id = (SELECT auth.uid()) AND EXISTS (
      SELECT 1 FROM public.trips t JOIN public.driver_profiles p ON p.id = t.driver_profile_id
      WHERE t.id = deleted_trips.trip_id AND p.id = deleted_trips.driver_profile_id
        AND p.account_id = (SELECT auth.uid())
    )
  );

CREATE FUNCTION roadmetrics_private.remember_trip_deletion()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE owner_id uuid;
BEGIN
  SELECT p.account_id INTO owner_id FROM public.driver_profiles p
    WHERE p.id = OLD.driver_profile_id AND p.account_id = (SELECT auth.uid());
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Trip not available for deletion.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO roadmetrics_private.deleted_trips(account_id, trip_id, driver_profile_id)
    VALUES (owner_id, OLD.id, OLD.driver_profile_id) ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$;

CREATE FUNCTION roadmetrics_private.reject_deleted_trip_save()
RETURNS trigger LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM roadmetrics_private.deleted_trips d
    WHERE d.account_id = (SELECT auth.uid()) AND d.trip_id = NEW.id) THEN
    RAISE EXCEPTION 'This trip was deleted and cannot be saved again.' USING ERRCODE = 'PT410';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER remember_trip_deletion BEFORE DELETE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION roadmetrics_private.remember_trip_deletion();
-- BEFORE avoids needless work; AFTER also checks after a concurrent DELETE has
-- committed while INSERT/ON CONFLICT was waiting for the original row lock.
CREATE TRIGGER reject_deleted_trip_before_save BEFORE INSERT OR UPDATE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION roadmetrics_private.reject_deleted_trip_save();
CREATE TRIGGER reject_deleted_trip_after_save AFTER INSERT OR UPDATE ON public.trips
  FOR EACH ROW EXECUTE FUNCTION roadmetrics_private.reject_deleted_trip_save();

REVOKE EXECUTE ON FUNCTION roadmetrics_private.remember_trip_deletion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION roadmetrics_private.reject_deleted_trip_save() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.delete_trip(profile_id uuid, trip_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE deleted_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.driver_profiles p WHERE p.id = $1 AND p.account_id = (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION 'Trip not available for deletion.' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM roadmetrics_private.deleted_trips d
    WHERE d.account_id = (SELECT auth.uid()) AND d.driver_profile_id = $1 AND d.trip_id = $2) THEN
    RETURN; -- A lost acknowledgement can be retried without changing other data.
  END IF;
  DELETE FROM public.trips t USING public.driver_profiles p
    WHERE t.id = $2 AND t.driver_profile_id = $1 AND t.status = 'saved'
      AND p.id = t.driver_profile_id AND p.account_id = (SELECT auth.uid());
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  IF deleted_count <> 1 THEN
    -- A concurrent delete may have committed after our first marker check.
    IF EXISTS (SELECT 1 FROM roadmetrics_private.deleted_trips d
      WHERE d.account_id = (SELECT auth.uid()) AND d.driver_profile_id = $1 AND d.trip_id = $2) THEN
      RETURN;
    END IF;
    RAISE EXCEPTION 'Trip not available for deletion.' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.delete_trip(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_trip(uuid, uuid) TO authenticated;

COMMIT;
