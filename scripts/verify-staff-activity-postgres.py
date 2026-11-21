"""Test staff totals only in a labelled, network-isolated disposable database."""
import json
from pathlib import Path
import subprocess

CONTAINER = 'roadmetrics-task112-db'
DATABASE = 'roadmetrics_task112_test'
ROOT = Path(__file__).resolve().parents[1]

def command(args):
    return subprocess.run(args, text=True, encoding='utf-8', capture_output=True, check=True)

metadata = json.loads(command(['docker', 'inspect', CONTAINER]).stdout)[0]
assert metadata['Config']['Labels'].get('roadmetrics.task') == '112', 'Unrelated container'
assert metadata['HostConfig']['NetworkMode'] == 'none', 'Network must be disabled'
assert not metadata['HostConfig'].get('PortBindings'), 'Host ports must not be exposed'

def sql(query, database=DATABASE, check=True):
    result = subprocess.run(['docker','exec','-i',CONTAINER,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],
        input=query,text=True,encoding='utf-8',capture_output=True)
    if check and result.returncode: raise RuntimeError(result.stderr)
    return result

def uid(n): return f'00000000-0000-4000-8000-{n:012d}'
def actor(n): return f"SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','{uid(n)}',false);"
def totals(start='2026-11-19', end='2026-11-19'):
    result = sql(actor(3) + f"SELECT public.staff_activity_totals('{start}','{end}');")
    return json.loads(result.stdout.strip().splitlines()[-1])
def denied(query):
    result=sql(query,check=False)
    assert result.returncode, 'Unauthorized operation succeeded'
    assert 'permission denied' in result.stderr or 'Staff access required' in result.stderr, result.stderr

def report(trip, identity, status, started):
    payload=dict(id=uid(identity),tripId=uid(trip),driverProfileId=uid(11 if trip==101 else 12),
        startedAt=started,status=status)
    if status=='failed': payload['failureCategory']='save-failed'
    encoded=json.dumps(payload).replace("'","''")
    sql(actor(1 if trip==101 else 2)+f"SELECT public.report_analysis_attempt('{encoded}'::jsonb);")

assert sql(f"SELECT count(*) FROM pg_database WHERE datname='{DATABASE}';",'postgres').stdout.strip()=='0'
sql(f'CREATE DATABASE {DATABASE};','postgres')
try:
    sql("""DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    END $$;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO authenticated,anon;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;""")
    for migration in sorted((ROOT/'supabase'/'migrations').glob('*.sql')):
        sql(migration.read_text(encoding='utf-8-sig'))
    for n in [1,2,3]:
        sql(f"INSERT INTO auth.users(id) VALUES ('{uid(n)}'); INSERT INTO public.accounts(id) VALUES ('{uid(n)}');")
    for n in [1,2]:
        sql(f"INSERT INTO public.driver_profiles(id,account_id,display_name) VALUES ('{uid(n+10)}','{uid(n)}','Private fixture');")
    for identity,profile,stamp in [(101,11,'2026-11-19T05:00:00Z'),(102,12,'2026-11-20T04:59:59Z'),
        (103,12,'2026-11-19T12:00:00Z'),(104,12,'2026-11-19T13:00:00Z'),
        (105,11,'2026-11-19T04:59:59Z'),(106,11,'2026-11-20T05:00:00Z'),
        (107,11,'2026-11-01T04:00:00Z'),(108,12,'2026-11-02T04:59:59Z')]:
        sql(f"INSERT INTO public.trips(id,driver_profile_id,started_at,ended_at,source,status,is_example) VALUES ('{uid(identity)}','{uid(profile)}','{stamp}','{stamp}','csv','saved',{str(identity==104).lower()});")
    sql(f"INSERT INTO public.trip_analysis(trip_id,rule_version,rule_snapshot,status,score,deductions) VALUES ('{uid(101)}','test','{{}}','complete',100,'[]');")
    sql(f"INSERT INTO public.trip_analysis(trip_id,rule_version,rule_snapshot,status,insufficient_reason) VALUES ('{uid(102)}','test','{{}}','insufficient-data','short-trip');")
    report(101,201,'failed','2026-11-19T12:00:00Z')
    report(101,202,'complete','2026-11-19T12:01:00Z')
    report(102,203,'insufficient-data','2026-11-19T12:00:00Z')
    report(103,204,'failed','2026-11-19T12:00:00Z')
    denied(actor(1)+"SELECT public.staff_activity_totals('2026-11-19','2026-11-19');")
    denied("SET ROLE anon; SELECT public.staff_activity_totals('2026-11-19','2026-11-19');")
    denied(actor(1)+f"INSERT INTO roadmetrics_private.staff_accounts(account_id) VALUES ('{uid(1)}');")
    denied(actor(1)+"SELECT * FROM roadmetrics_private.staff_accounts;")
    denied(actor(1)+f"UPDATE roadmetrics_private.staff_accounts SET account_id='{uid(1)}';")
    denied(actor(1)+"SELECT set_config('request.jwt.claims','{\"user_metadata\":{\"staff\":true},\"app_metadata\":{\"staff\":true}}',false); SELECT public.staff_activity_totals('2026-11-19','2026-11-19');")
    denied(actor(1)+"SELECT roadmetrics_private.staff_activity_totals('2026-11-19','2026-11-19');")
    denied("SET ROLE authenticated; SELECT public.staff_activity_totals('2026-11-19','2026-11-19');")
    assert sql(actor(1)+'SELECT public.is_staff();').stdout.strip().endswith('f')
    print('PASS: ordinary/anonymous access, self-promotion and metadata spoofing denied',flush=True)
    sql(f"INSERT INTO roadmetrics_private.staff_accounts(account_id) VALUES ('{uid(3)}');")
    assert sql(actor(3)+'SELECT public.is_staff();').stdout.strip().endswith('t')
    value=totals()
    expected=dict(trips=4,recordedTrips=0,importedTrips=4,exampleTrips=1,completeAnalyses=1,
        insufficientAnalyses=1,missingAnalyses=2,reportedPendingTrips=0,reportedFailedTrips=1,
        unreportedTrips=1,allTripsHaveReports=False,failedTrips=None)
    for key,count in expected.items(): assert value[key]==count,(key,value)
    assert set(value)==set(expected)|{'startDate','endDate','timeZone'}, value
    assert value['timeZone']=='America/Toronto'
    assert sql(actor(3)+'SELECT count(*) FROM public.trips;').stdout.strip().endswith('0')
    print('PASS: cross-owner aggregate-only counts, Toronto boundaries and unknown reporting',flush=True)
    assert totals('2026-11-01','2026-11-01')['trips']==2, 'DST fall-back day must include 25 hours'
    empty=totals('2025-01-01','2025-01-01');assert empty['trips']==0 and empty['failedTrips']==0
    for start,end in [('2026-11-20','2026-11-19'),('2025-01-01','2026-11-19'),('infinity','infinity')]:
        result=sql(actor(3)+f"SELECT public.staff_activity_totals('{start}','{end}');",check=False)
        assert result.returncode and 'inclusive period' in result.stderr,result.stderr
    print('PASS: empty, invalid and daylight-saving periods',flush=True)
    report(103,205,'pending','2026-11-19T12:02:00Z')
    value=totals(); assert value['reportedFailedTrips']==0 and value['reportedPendingTrips']==1
    report(103,205,'complete','2026-11-19T12:02:00Z')
    value=totals();assert value['reportedPendingTrips']==0 and value['completeAnalyses']==1
    sql(actor(1)+f"SELECT public.delete_trip('{uid(11)}','{uid(101)}');")
    value=totals();assert value['trips']==3 and value['completeAnalyses']==0
    print('PASS: retries supersede old failures; reported success is separate from saved analysis; deletion updates totals',flush=True)
    pipeline = command(['node', '--experimental-strip-types', str(ROOT/'scripts'/'verify-staff-owner-flow.mjs')])
    print(pipeline.stdout, end='', flush=True)
    print('PASS: saved-trip analysis/reporting pipeline, failure/retry and offline delivery acceptance',flush=True)
    sql(f"DELETE FROM roadmetrics_private.staff_accounts WHERE account_id='{uid(3)}';")
    denied(actor(3)+"SELECT public.staff_activity_totals('2026-11-19','2026-11-19');")
    assert sql(actor(3)+'SELECT public.is_staff();').stdout.strip().endswith('f')
    # Local advisor-equivalent checks for the new private table and function ACLs.
    sql("""DO $$ BEGIN
      ASSERT (SELECT relrowsecurity FROM pg_class WHERE oid='roadmetrics_private.staff_accounts'::regclass);
      ASSERT NOT has_table_privilege('authenticated','roadmetrics_private.staff_accounts','INSERT');
      ASSERT NOT has_table_privilege('authenticated','roadmetrics_private.staff_accounts','SELECT');
      ASSERT NOT has_function_privilege('anon','public.staff_activity_totals(date,date)','EXECUTE');
      ASSERT NOT (SELECT prosecdef FROM pg_proc WHERE oid='public.staff_activity_totals(date,date)'::regprocedure);
      ASSERT (SELECT prosecdef AND proconfig=ARRAY['search_path=""'] FROM pg_proc WHERE oid='roadmetrics_private.staff_activity_totals(date,date)'::regprocedure);
    END $$;""")
    print('PASS: immediate revocation and local RLS/function privilege checks; no hosted changes',flush=True)
finally:
    sql(f'DROP DATABASE {DATABASE} WITH (FORCE);','postgres')
