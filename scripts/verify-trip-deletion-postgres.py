"""Run migration-level checks only in a labelled, network-isolated test container."""
import json
from pathlib import Path
import subprocess
import time

CONTAINER = 'roadmetrics-task109-db'
ROOT = Path(__file__).resolve().parents[1]
DATABASE = 'roadmetrics_task109_test'

def command(args, **kwargs):
    return subprocess.run(args, text=True, encoding='utf-8', capture_output=True, check=True, **kwargs)

metadata = json.loads(command(['docker', 'inspect', CONTAINER]).stdout)[0]
assert metadata['Config']['Labels'].get('roadmetrics.task') == '109', 'Refusing an unrelated container'
assert metadata['HostConfig']['NetworkMode'] == 'none', 'Test container must have no network'
assert not metadata['HostConfig'].get('PortBindings'), 'Test container must expose no host ports'

def sql(query, database=DATABASE, check=True):
    result = subprocess.run(['docker', 'exec', '-i', CONTAINER, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', database],
        input=query, text=True, encoding='utf-8', capture_output=True)
    if check and result.returncode:
        raise RuntimeError(result.stderr)
    return result

def quoted(value):
    return "'" + json.dumps(value, ensure_ascii=False).replace("'", "''") + "'::jsonb"

def actor(user):
    return f"SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '{user}', false);"

OWNER = '00000000-0000-4000-8000-000000000001'
OTHER = '00000000-0000-4000-8000-000000000002'
PROFILE = '00000000-0000-4000-8000-000000000011'
FOREIGN_PROFILE = '00000000-0000-4000-8000-000000000012'
TARGET = '00000000-0000-4000-8000-000000000109'
KEPT = '00000000-0000-4000-8000-000000000209'
RACE = '00000000-0000-4000-8000-000000000309'

def trip(identity):
    return dict(id=identity, driverProfileId=PROFILE, startedAt='2026-11-18T12:00:00Z', endedAt='2026-11-18T12:00:01Z',
        source='csv', status='saved', isExample=True, interruptions=[], samples=[dict(sequence=i,
        observedAt=f'2026-11-18T12:00:0{i}Z', latitude=0, longitude=0, speed=83.7, speedUnit='km/h', source='csv', qualityFlags=[]) for i in range(2)])

def analysis(identity):
    return dict(tripId=identity, driverProfileId=PROFILE, policy=dict(version='deletion-test'), durationSeconds=1,
        routeCoverage=1, speedCoverage=1, status='complete', score=96, deductions=[], events=[dict(kind='speed-threshold',
        startedAt='2026-11-18T12:00:00Z', endedAt='2026-11-18T12:00:01Z', ruleVersion='deletion-test',
        threshold=80, peakValue=83.7, unit='km/h', intervals=[dict(fromSequence=0, toSequence=1)])])

assert sql(f"SELECT count(*) FROM pg_database WHERE datname='{DATABASE}';", 'postgres').stdout.strip() == '0', 'Use a fresh disposable test database'
sql(f'CREATE DATABASE {DATABASE};', 'postgres')
try:
    sql('''DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    END $$;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, anon;''')
    for migration in sorted((ROOT / 'supabase' / 'migrations').glob('*.sql')):
        sql(migration.read_text(encoding='utf-8-sig'))
    sql(f"INSERT INTO auth.users(id) VALUES ('{OWNER}'), ('{OTHER}'); INSERT INTO public.accounts(id) VALUES ('{OWNER}'), ('{OTHER}'); "
        f"INSERT INTO public.driver_profiles(id,account_id,display_name) VALUES ('{PROFILE}','{OWNER}','Owner'), ('{FOREIGN_PROFILE}','{OTHER}','Other');")
    for identity in [TARGET, KEPT, RACE]:
        sql(actor(OWNER) + f'SELECT public.save_trip({quoted(trip(identity))}); SELECT public.replace_trip_analysis({quoted(analysis(identity))});')
    # A real route-sharing grant still confers no deletion rights.
    sql(f"UPDATE auth.users SET email='viewer@example.invalid', email_confirmed_at=now() WHERE id='{OTHER}';")
    sql(actor(OWNER) + f"SELECT public.grant_viewer_access('{PROFILE}','viewer@example.invalid','summary_and_route');")
    for identity in [TARGET, KEPT]:
        payload = dict(id='00000000-0000-4000-8000-' + ('000000001111' if identity == TARGET else '000000001112'),
            tripId=identity, driverProfileId=PROFILE, startedAt='2026-11-18T12:00:02Z', status='pending')
        sql(actor(OWNER) + f'SELECT public.report_analysis_attempt({quoted(payload)});')
    sql(actor(OTHER) + f'''DO $$ BEGIN
      ASSERT jsonb_array_length(public.list_shared_trips('{PROFILE}')->'trips')=3;
      DELETE FROM public.trips WHERE id='{TARGET}';
      ASSERT NOT EXISTS (SELECT 1 FROM public.trips WHERE id='{TARGET}'); -- RLS hides the foreign row.
      ASSERT jsonb_array_length(public.list_shared_trips('{PROFILE}')->'trips')=3;

      BEGIN PERFORM public.delete_trip('{PROFILE}', '{TARGET}'); RAISE EXCEPTION 'Foreign deletion incorrectly succeeded';
      EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      BEGIN INSERT INTO roadmetrics_private.deleted_trips VALUES ('{OTHER}','{TARGET}','{FOREIGN_PROFILE}');
        RAISE EXCEPTION 'Foreign ID poisoning incorrectly succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    END $$;''')
    print('PASS: foreign deletion and foreign retired-ID insertion denied', flush=True)
    # Force failure after the BEFORE DELETE marker but during the cascading work.
    sql("""CREATE FUNCTION public.fail_test_reading_delete() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'controlled failure' USING ERRCODE='P9999'; END $$;
      CREATE TRIGGER fail_test_reading_delete BEFORE DELETE ON public.readings
      FOR EACH ROW EXECUTE FUNCTION public.fail_test_reading_delete();""")
    sql(actor(OWNER) + f'''DO $$ BEGIN
      BEGIN PERFORM public.delete_trip('{PROFILE}','{TARGET}'); RAISE EXCEPTION 'Expected controlled failure';
      EXCEPTION WHEN SQLSTATE 'P9999' THEN NULL; END;
      ASSERT EXISTS (SELECT 1 FROM public.trips WHERE id='{TARGET}');
      ASSERT (SELECT count(*) FROM public.readings WHERE trip_id='{TARGET}')=2;
      ASSERT EXISTS (SELECT 1 FROM public.trip_analysis WHERE trip_id='{TARGET}');
      ASSERT NOT EXISTS (SELECT 1 FROM roadmetrics_private.deleted_trips WHERE trip_id='{TARGET}');
      ASSERT EXISTS (SELECT 1 FROM public.analysis_attempts WHERE trip_id='{TARGET}');
      ASSERT (SELECT count(*) FROM public.driving_events e JOIN public.trip_analysis a ON a.id=e.analysis_id WHERE a.trip_id='{TARGET}')=1;
    END $$;''')
    sql('DROP TRIGGER fail_test_reading_delete ON public.readings; DROP FUNCTION public.fail_test_reading_delete();')
    sql(actor(OWNER) + f'''SELECT public.delete_trip('{PROFILE}','{TARGET}'); SELECT public.delete_trip('{PROFILE}','{TARGET}');
      DO $$ BEGIN
        ASSERT NOT EXISTS (SELECT 1 FROM public.trips WHERE id='{TARGET}');
        ASSERT NOT EXISTS (SELECT 1 FROM public.readings WHERE trip_id='{TARGET}');
        ASSERT NOT EXISTS (SELECT 1 FROM public.trip_analysis WHERE trip_id='{TARGET}');
        ASSERT NOT EXISTS (SELECT 1 FROM public.analysis_attempts WHERE trip_id='{TARGET}');
        ASSERT EXISTS (SELECT 1 FROM public.analysis_attempts WHERE trip_id='{KEPT}');
        ASSERT EXISTS (SELECT 1 FROM public.access_grants WHERE driver_profile_id='{PROFILE}');
        ASSERT (SELECT count(*) FROM public.driving_events)=2;
        ASSERT EXISTS (SELECT 1 FROM public.trips WHERE id='{KEPT}');
        ASSERT EXISTS (SELECT 1 FROM public.driver_profiles WHERE id='{PROFILE}');
      END $$;''')
    # Reports already in flight return false after deletion, without recreating children.
    late_report = dict(id='00000000-0000-4000-8000-000000001111', tripId=TARGET,
        driverProfileId=PROFILE, startedAt='2026-11-18T12:00:02Z', status='complete')
    assert sql(actor(OWNER) + f'SELECT public.report_analysis_attempt({quoted(late_report)});').stdout.strip().endswith('f')
    sql(actor(OTHER) + f"DO $$ BEGIN ASSERT jsonb_array_length(public.list_shared_trips('{PROFILE}')->'trips')=2; ASSERT public.get_shared_route('{PROFILE}','{TARGET}') IS NULL; END $$;")
    print('PASS: route viewer cannot delete; attempt cascade and late report rejection preserve siblings and grants', flush=True)
    stale = sql(actor(OWNER) + f'SELECT public.save_trip({quoted(trip(TARGET))});', check=False)
    assert stale.returncode and 'deleted and cannot be saved again' in stale.stderr
    late_analysis = sql(actor(OWNER) + f'SELECT public.replace_trip_analysis({quoted(analysis(TARGET))});', check=False)
    assert late_analysis.returncode and 'Saved trip not available' in late_analysis.stderr
    print('PASS: failure rollback, cascades, repeated deletion, sibling/profile preservation, stale save and analysis rejection', flush=True)

    # Hold a real DELETE open. A stale save passes its BEFORE trigger while the
    # marker is uncommitted, then waits on the deleted row. AFTER must reject it.
    base = ['docker', 'exec', '-i', CONTAINER, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', DATABASE]
    deletion = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
    saving = None
    try:
        deletion.stdin.write(actor(OWNER) + f"BEGIN; SET LOCAL idle_in_transaction_session_timeout='20s'; SELECT public.delete_trip('{PROFILE}','{RACE}'); SELECT pg_advisory_xact_lock(1090309);\n")
        deletion.stdin.flush()
        deadline = time.monotonic() + 12
        while sql("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=1090309 AND granted);").stdout.strip() != 't':
            assert time.monotonic() < deadline, 'Delete barrier timed out'
            time.sleep(0.1)
        saving = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
        saving.stdin.write(actor(OWNER) + f"SET application_name='task109_stale_save'; SET statement_timeout='15s'; SELECT public.save_trip({quoted(trip(RACE))});\n")
        saving.stdin.close(); saving.stdin = None
        deadline = time.monotonic() + 12
        while sql("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='task109_stale_save' AND wait_event_type='Lock');").stdout.strip() != 't':
            assert time.monotonic() < deadline, 'Stale save did not wait on DELETE'
            time.sleep(0.1)
        deletion.stdin.write('COMMIT;\n'); deletion.stdin.close(); deletion.stdin = None
        _, err = deletion.communicate(timeout=20); assert deletion.returncode == 0, err
        _, err = saving.communicate(timeout=20)
        assert saving.returncode and 'deleted and cannot be saved again' in err, err
        sql(actor(OWNER) + f"DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM public.trips WHERE id='{RACE}'); ASSERT NOT EXISTS (SELECT 1 FROM public.readings WHERE trip_id='{RACE}'); END $$;")
        print('PASS: real concurrent DELETE/stale-save race cannot resurrect the trip', flush=True)
    finally:
        for process in [deletion, saving]:
            if process is not None and process.poll() is None:
                if process.stdin: process.stdin.close()
                process.kill(); process.wait()
    RACE = '00000000-0000-4000-8000-000000000409'
    sql(actor(OWNER) + f'SELECT public.save_trip({quoted(trip(RACE))});')
    # Both requests miss the initial marker. The second must succeed after waiting.
    base = ['docker', 'exec', '-i', CONTAINER, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', DATABASE]
    deletion = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
    saving = None
    try:
        deletion.stdin.write(actor(OWNER) + f"BEGIN; SET LOCAL idle_in_transaction_session_timeout='20s'; SELECT public.delete_trip('{PROFILE}','{RACE}'); SELECT pg_advisory_xact_lock(1090409);\n")
        deletion.stdin.flush()
        deadline = time.monotonic() + 12
        while sql("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=1090409 AND granted);").stdout.strip() != 't':
            assert time.monotonic() < deadline, 'Delete barrier timed out'
            time.sleep(0.1)
        saving = subprocess.Popen(base, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8')
        saving.stdin.write(actor(OWNER) + f"SET application_name='task109_second_delete'; SET statement_timeout='15s'; SELECT public.delete_trip('{PROFILE}','{RACE}');\n")
        saving.stdin.close(); saving.stdin = None
        deadline = time.monotonic() + 12
        while sql("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='task109_second_delete' AND wait_event_type='Lock');").stdout.strip() != 't':
            assert time.monotonic() < deadline, 'Second delete did not wait on DELETE'
            time.sleep(0.1)
        deletion.stdin.write('COMMIT;\n'); deletion.stdin.close(); deletion.stdin = None
        _, err = deletion.communicate(timeout=20); assert deletion.returncode == 0, err
        _, err = saving.communicate(timeout=20)
        assert saving.returncode == 0, err
        sql(actor(OWNER) + f"DO $$ BEGIN ASSERT NOT EXISTS (SELECT 1 FROM public.trips WHERE id='{RACE}'); ASSERT NOT EXISTS (SELECT 1 FROM public.readings WHERE trip_id='{RACE}'); END $$;")
        print('PASS: real concurrent DELETE/DELETE requests both succeed', flush=True)
    finally:
        for process in [deletion, saving]:
            if process is not None and process.poll() is None:
                if process.stdin: process.stdin.close()
                process.kill(); process.wait()
    print('PASS: isolated PostgreSQL migration and ownership checks complete; no hosted project was changed', flush=True)
finally:
    sql(f'DROP DATABASE {DATABASE} WITH (FORCE);', 'postgres')
