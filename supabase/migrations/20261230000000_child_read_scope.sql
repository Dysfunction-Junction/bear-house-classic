-- A login that is not an adult reads only the lists the child screens use.
--
-- The policies are RESTRICTIVE: they are added on top of the existing SELECT
-- policies, which stay as they are (household, owner-private and superadmin
-- rules). The key list matches CHILD_READABLE_KEYS in src/lib/childKeys.ts;
-- api/_childReadScope.test.ts fails when the two differ.
--
-- The api/ routes use the service role and are not affected.
--
-- Undo:
--   drop policy "children read child keys only" on public.family_data;
--   drop policy "adults read household activity" on public.household_activity;
--   drop policy "adults read household memory" on public.household_memory;

drop policy if exists "children read child keys only" on public.family_data;
create policy "children read child keys only" on public.family_data
  as restrictive
  for select
  to authenticated
  using (
    household_id in (
      select household_id from public.household_members
      where auth_user_id = (select auth.uid()) and role in ('admin', 'superadmin')
    )
    or owner_member_id in (
      select id from public.household_members where auth_user_id = (select auth.uid())
    )
    or key in (
      'household_tasks',
      'household_points',
      'quality_activities',
      'familyos_homework',
      'familyos_kid_rooms',
      'familyos_monster_den_profiles',
      'familyos_family_pets',
      'familyos_pet_feedings',
      'familyos_routine_runs',
      'familyos_member_streaks',
      'reward_redemptions',
      'familyos_routines',
      'familyos_feature_flags'
    )
  );

drop policy if exists "adults read household activity" on public.household_activity;
create policy "adults read household activity" on public.household_activity
  as restrictive
  for select
  to authenticated
  using (
    household_id in (
      select household_id from public.household_members
      where auth_user_id = (select auth.uid()) and role in ('admin', 'superadmin')
    )
  );

drop policy if exists "adults read household memory" on public.household_memory;
create policy "adults read household memory" on public.household_memory
  as restrictive
  for select
  to authenticated
  using (
    household_id in (
      select household_id from public.household_members
      where auth_user_id = (select auth.uid()) and role in ('admin', 'superadmin')
    )
  );
