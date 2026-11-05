
-- Task #52: Core RoadMetrics database schema
-- PostgreSQL / Supabase

-- 1. Accounts are linked to Supabase Auth users.
CREATE TABLE public.accounts (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Driver profiles belong to accounts.
CREATE TABLE public.driver_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id UUID NOT NULL REFERENCES public.accounts(id),
    display_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, account_id)
);

-- 3. Trips belong to driver profiles.
CREATE TABLE public.trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_profile_id UUID NOT NULL
        REFERENCES public.driver_profiles(id),
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    source TEXT NOT NULL CHECK (source IN ('gps', 'csv')),
    status TEXT NOT NULL CHECK (
        status IN (
            'recording', 'interrupted', 'saving',
            'saved', 'save-failed'
        )
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (ended_at IS NULL OR started_at IS NULL
           OR ended_at >= started_at)
);

-- 4. Timestamped readings belong to trips.
CREATE TABLE public.readings (
    trip_id UUID NOT NULL
        REFERENCES public.trips(id) ON DELETE CASCADE,
    sequence INTEGER NOT NULL CHECK (sequence >= 0),
    observed_at TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION CHECK (
        latitude BETWEEN -90 AND 90
    ),
    longitude DOUBLE PRECISION CHECK (
        longitude BETWEEN -180 AND 180
    ),
    speed DOUBLE PRECISION CHECK (speed >= 0),
    speed_unit TEXT NOT NULL CHECK (
        speed_unit IN ('m/s', 'km/h')
    ),
    source TEXT NOT NULL CHECK (source IN ('gps', 'csv')),
    quality_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    PRIMARY KEY (trip_id, sequence)
);

CREATE INDEX idx_profiles_account
    ON public.driver_profiles(account_id);

CREATE INDEX idx_trips_profile_started
    ON public.trips(driver_profile_id, started_at DESC);
