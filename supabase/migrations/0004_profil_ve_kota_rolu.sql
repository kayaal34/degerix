-- Profil adı kullanıcıya açık. Kota ve sonuç yazımı ayrı bir veritabanı rolünde.
begin;

alter table public.degerix_profiles
  add constraint degerix_profiles_full_name_check
  check (char_length(full_name) between 1 and 100) not valid;

create policy degerix_profiles_update_self on public.degerix_profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
grant update (full_name) on public.degerix_profiles to authenticated;

create or replace function public.degerix_profil_ac() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.degerix_profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke execute on function public.degerix_profil_ac() from public, anon, authenticated, service_role;

do $$
begin
  if not exists (select from pg_catalog.pg_roles where rolname = 'degerix_quota') then
    create role degerix_quota nologin noinherit nobypassrls;
  end if;
end;
$$;

revoke execute on function
  public.degerix_sorgu_ac(uuid, text, text, double precision, double precision, numeric, text, text),
  public.degerix_sorgu_sonuc(uuid, bigint, numeric, numeric),
  public.degerix_sorgu_iptal(uuid, bigint)
from service_role;

grant usage on schema public to degerix_quota;
grant execute on function
  public.degerix_sorgu_ac(uuid, text, text, double precision, double precision, numeric, text, text),
  public.degerix_sorgu_sonuc(uuid, bigint, numeric, numeric),
  public.degerix_sorgu_iptal(uuid, bigint)
to degerix_quota;

commit;
