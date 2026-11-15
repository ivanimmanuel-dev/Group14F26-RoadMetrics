# Owned driver profile service

AB#69 adds `cloudDriverProfiles.list()`, `.create(displayName)` and
`.rename(profileId, displayName)` for the signed-in account. Names are trimmed;
blank names fail before database requests. Unicode and internal spacing remain
intact. Creation returns a database-generated ID. Renaming updates only the name,
so existing trips keep the same profile reference.

Listing filters by the session owner and reads every page in creation/ID order.
Renaming filters by both profile ID and owner. Callers cannot supply an owner or
change IDs through this API. Missing/hidden rows, database failures and an account
change during a request produce errors rather than successful results.

The existing `profiles_owner` database policy remains the authority for direct
requests: both USING and WITH CHECK require `account_id = auth.uid()`. No schema,
RLS, selected-profile cache or screen changes are included here. Profile controls
and selection belong to AB#70; direct authenticated two-account verification
belongs to AB#71.

Validation uses pure service tests and mocked Supabase request tests. The latter
check the actual adapter's filters, pagination, insert/update payloads and failure
paths; they do not claim to execute live RLS policies.
