alter table public.menu
  add column category text check (length(category) between 1 and 60),
  add column display_order integer not null default 0 check (display_order between 0 and 9999),
  add column presentation_key text,
  add column has_photo boolean not null default false;

update public.menu set presentation_key = lower(trim(name));

create function engine.menu_presentation_key() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.presentation_key := lower(trim(new.name));
  return new;
end $$;

create trigger menu_presentation_key before insert on public.menu
for each row execute function engine.menu_presentation_key();

create table public.menu_photos (
  item_id uuid primary key references public.menu(id) on delete cascade,
  jpeg text not null check (length(jpeg) between 4 and 409600 and left(jpeg, 4) = '/9j/')
);
alter table public.menu_photos enable row level security;
revoke all on public.menu_photos from public, anon, authenticated;
grant select on public.menu_photos to authenticated;
create policy menu_photo_read on public.menu_photos for select to authenticated
using (exists (select 1 from public.menu m where m.id = item_id));

create function public.save_restaurant_menu(p_outlet uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  saved public.menu;
  saved_id uuid;
begin
  -- The original workflow enforces the outlet's owner role and audits the edit.
  saved_id := (public.restaurant_workflow(p_outlet, 'menu.save', p_data)->>'id')::uuid;
  if p_data ? 'photo' then
    if p_data->>'photo' is null then
      delete from public.menu_photos p where p.item_id = saved_id;
    else
      insert into public.menu_photos values (saved_id, p_data->>'photo')
        on conflict on constraint menu_photos_pkey do update set jpeg = excluded.jpeg;
    end if;
  end if;
  update public.menu set
    category = case when p_data ? 'category' then nullif(trim(p_data->>'category'),'') else category end,
    display_order = coalesce((p_data->>'displayOrder')::integer, display_order),
    has_photo = case when p_data ? 'photo' then p_data->>'photo' is not null else has_photo end
  where id = saved_id returning * into saved;
  return to_jsonb(saved);
end $$;
revoke all on function public.save_restaurant_menu(uuid,jsonb) from public, anon;
grant execute on function public.save_restaurant_menu(uuid,jsonb) to authenticated;
