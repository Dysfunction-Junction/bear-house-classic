-- Moves chores that only adults see from household_tasks to
-- household_adult_tasks.
--
-- The policy "children read child keys only" lists what a child's login reads.
-- The new key is not in it, so no policy changes here. The condition matches
-- isAdultReminder in src/lib/childKeys.ts; api/_adultTasksMigration.test.ts
-- fails when the two differ. Safe to run again.
--
-- updated_at changes on both rows, so that a device with an old copy merges
-- instead of saving over the move.
--
-- Undo, in this order: revert the code and wait for the deploy (the new code
-- fills the adults' list again), then append the value of
-- household_adult_tasks to household_tasks for each household, with a new
-- updated_at, and delete the household_adult_tasks rows.

do $$
declare
  r record;
  v_moved jsonb;
  v_kept jsonb;
begin
  for r in
    select household_id, value from public.family_data
    where key = 'household_tasks' and jsonb_typeof(value) = 'array'
    for update
  loop
    select
      coalesce(jsonb_agg(t.task order by t.n) filter (where t.adult), '[]'::jsonb),
      coalesce(jsonb_agg(t.task order by t.n) filter (where not t.adult), '[]'::jsonb)
    into v_moved, v_kept
    from (
      select e.task, e.n, coalesce(
        e.task->>'source' in ('daily-brain', 'daily-brain-gmail') or e.task->>'visibility' = 'parents',
        false
      ) as adult
      from jsonb_array_elements(r.value) with ordinality as e(task, n)
    ) t;

    continue when v_moved = '[]'::jsonb;

    insert into public.family_data as fd (key, household_id, value, updated_at)
    values ('household_adult_tasks', r.household_id, v_moved, now())
    on conflict (key, household_id) do update
    set value = fd.value || coalesce((
          select jsonb_agg(m.task order by m.n)
          from jsonb_array_elements(excluded.value) with ordinality as m(task, n)
          where not exists (
            select 1 from jsonb_array_elements(fd.value) as a(task) where a.task->>'id' = m.task->>'id'
          )
        ), '[]'::jsonb),
        updated_at = now();

    update public.family_data
    set value = v_kept, updated_at = now()
    where key = 'household_tasks' and household_id = r.household_id;
  end loop;
end
$$;
