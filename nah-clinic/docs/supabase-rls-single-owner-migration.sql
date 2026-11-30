-- ================================================================
-- NAHC Clinic app — RLS single-owner migration (v2.2.18, audit C3)
-- ================================================================
-- WHAT THIS DOES
--   The original Phase 12 schema lets ANY authenticated Supabase user
--   read/write every clinic_* table (policy `clinic_auth_all ... using
--   (true)`). This migration replaces that policy on all 15 tables with
--   `clinic_owner_only`, which allows ONLY the clinic's own login user
--   (matched by its Supabase auth UUID) to read/write the data. Any other
--   signed-in account sees nothing.
--
--   The app itself is unchanged and keeps working exactly as before, as
--   long as it signs in with the clinic user.
--
-- WHEN TO RUN IT
--   ONLY AFTER the clinic login user has been created in the Supabase
--   Dashboard (Authentication -> Users -> Add user, Auto Confirm ON).
--   Do NOT run this file before that user exists: with a wrong or
--   placeholder UUID, NOBODY could read or write the data and the app's
--   sync would stop working.
--
-- HOW TO RUN IT (Supabase Dashboard -> SQL Editor -> New query)
--   1. Authentication -> Users: open the clinic user and copy its
--      User UID (a long id like 3f8a2c1e-...).
--   2. In the SQL below, replace EVERY occurrence of
--      YOUR-CLINIC-USER-UUID-HERE with that UUID (keep the quotes).
--      There is exactly ONE place to change: the \set line near the top
--      is NOT supported by the Dashboard editor, so the UUID is written
--      out in full in the DO block — search for YOUR-CLINIC-USER-UUID-HERE
--      and replace all occurrences.
--   3. Run the whole file. It is safe to re-run (policies are dropped
--      first). Expected output: "Success. No rows returned".
--   4. Verify: sign in to the clinic app as the clinic user and sync —
--      it must work as before.
--
-- ROLLBACK (if anything goes wrong)
--   Re-run the RLS section of supabase-schema-phase12.sql (the DO block
--   that creates `clinic_auth_all ... using (true)`), which restores the
--   previous any-authenticated-user access.
--
-- SECOND LOGIN LATER?
--   If the clinic ever needs a second login (e.g. an assistant), this
--   policy must be extended first: change the USING / WITH CHECK clause
--   to `auth.uid() IN ('<uuid-1>'::uuid, '<uuid-2>'::uuid)`. Until then
--   the app is SINGLE-ACCOUNT-ONLY by design — see the note in
--   src/services/ALGSupabase.ts.
-- ================================================================

do $$
declare
  t text;
  owner_uuid uuid := 'YOUR-CLINIC-USER-UUID-HERE'::uuid;
begin
  foreach t in array array[
    'clinic_patients','clinic_prescriptions','clinic_medicines','clinic_compounds',
    'clinic_visits','clinic_payments','clinic_notes','clinic_bp_readings',
    'clinic_sugar_readings','clinic_appointments','clinic_expenses',
    'clinic_diet_templates','clinic_diet_assignments','clinic_stock_movements','clinic_meta']
  loop
    execute format('drop policy if exists clinic_auth_all on public.%I', t);
    execute format('drop policy if exists clinic_owner_only on public.%I', t);
    execute format(
      'create policy clinic_owner_only on public.%I for all to authenticated ' ||
      'using (auth.uid() = %L::uuid) with check (auth.uid() = %L::uuid)',
      t, owner_uuid, owner_uuid);
  end loop;
end $$;

-- Verification: expect 15 rows, one per table, all named clinic_owner_only.
select schemaname, tablename, policyname
from pg_policies
where schemaname = 'public' and tablename like 'clinic\_%'
order by tablename;
