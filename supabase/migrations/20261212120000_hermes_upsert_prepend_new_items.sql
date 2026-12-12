-- New items go first in a family_data list, matching the browser executor
-- (src/lib/hermesActionExecutor.ts saves [newItem, ...existing]) and the
-- screens that read the first entries. Replacing an existing id still
-- happens in place, so merges and undo restores keep their position.

create or replace function public.family_data_merge_item(p_current jsonb, p_item jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_id text;
  v_next jsonb := '[]'::jsonb;
  v_found boolean := false;
  v_elem jsonb;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' then
    raise exception 'family_data item must be an object';
  end if;
  v_id := p_item->>'id';
  if v_id is null or btrim(v_id) = '' then
    raise exception 'family_data item id is required';
  end if;
  if p_current is null then
    return jsonb_build_array(p_item);
  end if;
  if jsonb_typeof(p_current) <> 'array' then
    raise exception 'family_data value is not an array';
  end if;
  for v_elem in select value from jsonb_array_elements(p_current)
  loop
    if v_elem->>'id' = v_id then
      v_next := v_next || jsonb_build_array(p_item);
      v_found := true;
    else
      v_next := v_next || jsonb_build_array(v_elem);
    end if;
  end loop;
  if not v_found then
    v_next := jsonb_build_array(p_item) || v_next;
  end if;
  return v_next;
end;
$$;

revoke execute on function public.family_data_merge_item(jsonb, jsonb) from public, anon, authenticated;

do $grants$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.family_data_merge_item(jsonb, jsonb) to service_role';
  end if;
end
$grants$;
