"""Verify only a disposable network-isolated task 113 PostgreSQL container."""
import json
from pathlib import Path
import subprocess
C='roadmetrics-task113-db'
ROOT=Path(__file__).resolve().parents[1]
DB='roadmetrics_attempts_test'
metadata=json.loads(subprocess.check_output(['docker','inspect',C],text=True,encoding='utf-8'))[0]
assert metadata['Config']['Labels'].get('roadmetrics.task')=='113'
assert metadata['HostConfig']['NetworkMode']=='none' and not metadata['HostConfig'].get('PortBindings')
def sql(q, db=DB, check=True):
 r=subprocess.run(['docker','exec','-i',C,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],input=q,text=True,encoding='utf-8',capture_output=True)
 if check and r.returncode: raise RuntimeError(r.stderr)
 return r
O='00000000-0000-4000-8000-000000000001'; V='00000000-0000-4000-8000-000000000002'; P='00000000-0000-4000-8000-000000000011'; Q='00000000-0000-4000-8000-000000000012'; T='00000000-0000-4000-8000-000000000109'; A='00000000-0000-4000-8000-000000000113'; B='00000000-0000-4000-8000-000000000213'
def actor(uid): return f"SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','{uid}',false);"
def report(identity=A,status='pending',category=None,started='2026-11-19T12:00:00Z'):
 value=dict(id=identity,tripId=T,driverProfileId=P,startedAt=started,status=status,failureCategory=category)
 return "SELECT public.report_analysis_attempt('"+json.dumps(value)+"'::jsonb);"
assert sql(f"SELECT count(*) FROM pg_database WHERE datname='{DB}'",'postgres').stdout.strip()=='0'
sql(f'CREATE DATABASE {DB}','postgres')
try:
 sql("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; END $$; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; GRANT USAGE ON SCHEMA auth TO authenticated,anon; GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon;")
 for m in sorted((ROOT/'supabase/migrations').glob('*.sql')): sql(m.read_text(encoding='utf-8-sig'))
 sql(f"INSERT INTO auth.users VALUES ('{O}'),('{V}'); INSERT INTO accounts(id) VALUES ('{O}'),('{V}'); INSERT INTO driver_profiles(id,account_id,display_name) VALUES ('{P}','{O}','Owner'),('{Q}','{V}','Other'); INSERT INTO trips(id,driver_profile_id,started_at,ended_at,source,status) VALUES ('{T}','{P}','2026-11-19 12:00Z','2026-11-19 12:10Z','gps','saved');")
 sql(actor(O)+report()+report()+report(status='failed',category='connection'))
 sql(actor(O)+report()+f"DO $$ BEGIN ASSERT (SELECT count(*) FROM analysis_attempts)=1; ASSERT (SELECT status FROM analysis_attempts WHERE id='{A}')='failed'; END $$;")
 assert sql(actor(V)+report(),check=False).returncode
 sql(actor(V)+"DO $$ BEGIN ASSERT (SELECT count(*) FROM analysis_attempts)=0; ASSERT NOT has_function_privilege('anon','public.report_analysis_attempt(jsonb)','EXECUTE'); END $$;")
 print('PASS owner-only reporting, foreign read/write denial, duplicate replay and late pending protection',flush=True)
 # Existing successful score survives an independently reported replacement failure.
 analysis=dict(tripId=T,driverProfileId=P,policy=dict(version='test'),durationSeconds=600,routeCoverage=1,speedCoverage=1,status='complete',score=87,deductions=[],events=[])
 sql(actor(O)+"SELECT public.replace_trip_analysis('"+json.dumps(analysis)+"'::jsonb);")
 sql(actor(O)+f"DO $$ BEGIN ASSERT (SELECT score FROM trip_analysis WHERE trip_id='{T}')=87; END $$;")
 sql(actor(O)+report(B,'pending',started='2026-11-19T12:01:00Z')+report(B,'insufficient-data',started='2026-11-19T12:01:00Z'))
 sql(actor(O)+f"DO $$ BEGIN ASSERT (SELECT count(*) FROM analysis_attempts)=2; ASSERT (SELECT status FROM analysis_attempts WHERE trip_id='{T}' ORDER BY started_at DESC,id LIMIT 1)='insufficient-data'; ASSERT (SELECT score FROM trip_analysis WHERE trip_id='{T}')=87; END $$;")
 assert sql(actor(O)+report(B,'failed','raw private error'),check=False).returncode
 # Exercise direct authenticated table writes, not just the reporting RPC.
 for identity, terminal in [(A,'failed'),(B,'insufficient-data')]:
  for status, category in [('pending','NULL'),('complete','NULL'),('failed',"'save-failed'")]:
   result=sql(actor(O)+f"UPDATE analysis_attempts SET status='{status}',failure_category={category} WHERE id='{identity}';",check=False)
   assert result.returncode and 'A terminal analysis attempt cannot change' in result.stderr, result.stderr
 for assignment in [f"id='{V}'",f"trip_id='{V}'","started_at=started_at+interval '1 second'"]:
  result=sql(actor(O)+f"UPDATE analysis_attempts SET {assignment} WHERE id='{A}';",check=False)
  assert result.returncode and 'Analysis attempt identity cannot change' in result.stderr, result.stderr
 sql(actor(O)+f"UPDATE analysis_attempts SET reported_at='2000-01-01' WHERE id='{A}'; DO $$ BEGIN ASSERT (SELECT reported_at FROM analysis_attempts WHERE id='{A}')>'2020-01-01'; END $$;")
 # Normal RPC terminal replays still succeed; late pending replays remain no-ops.
 sql(actor(O)+report()+report(status='failed',category='connection')+report(B,'insufficient-data',started='2026-11-19T12:01:00Z'))
 direct='00000000-0000-4000-8000-000000000313'
 sql(actor(O)+f"INSERT INTO analysis_attempts(id,trip_id,started_at,status) VALUES('{direct}','{T}','2026-11-19 12:02Z','pending'); UPDATE analysis_attempts SET status='complete' WHERE id='{direct}'; UPDATE analysis_attempts SET status='complete' WHERE id='{direct}'; DO $$ BEGIN ASSERT (SELECT status FROM analysis_attempts WHERE id='{direct}')='complete'; ASSERT (SELECT status FROM analysis_attempts WHERE id='{A}')='failed'; ASSERT (SELECT status FROM analysis_attempts WHERE id='{B}')='insufficient-data'; END $$;")
 assert sql(actor(O)+f"UPDATE analysis_attempts SET status='pending' WHERE id='{direct}';",check=False).returncode
 assert sql(actor(O)+f"INSERT INTO analysis_attempts(id,trip_id,started_at,status) VALUES(gen_random_uuid(),'{T}','infinity','pending');",check=False).returncode
 sql(actor(O)+"DO $$ BEGIN ASSERT NOT has_table_privilege('authenticated','public.analysis_attempts','DELETE'); ASSERT NOT has_function_privilege('authenticated','public.enforce_analysis_attempt_transition()','EXECUTE'); END $$;")
 print('PASS direct-write terminal/identity protection, finite start time, server receipt time and normal report replay',flush=True)
 print('PASS retries retain distinct attempts, latest attempt resolves prior failure, and reporting never replaces saved scores',flush=True)
 sql(actor(O)+f"DELETE FROM trips WHERE id='{T}'; DO $$ BEGIN ASSERT (SELECT count(*) FROM analysis_attempts)=0; END $$;")
 assert sql(actor(O)+report()).stdout.strip().splitlines()[-1]=='f'
 sql(f"DO $$ BEGIN ASSERT NOT EXISTS(SELECT 1 FROM analysis_attempts WHERE trip_id='{T}'); ASSERT NOT EXISTS(SELECT 1 FROM trips WHERE id='{T}'); END $$;")
 print('PASS deletion cascades attempt rows and late reports cannot restore trip or attempt; hosted database unchanged',flush=True)
finally:
 sql(f'DROP DATABASE {DB} WITH (FORCE)','postgres')
