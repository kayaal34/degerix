-- Protect quota writes and distinguish pending requests from cleared history.
begin;

alter table public.degerix_queries
  add column completed_at timestamptz,
  add column history_cleared_at timestamptz;

-- Older rows cannot reliably distinguish a completed, cleared request from a pending one.
update public.degerix_queries set completed_at = created_at;

insert into public.degerix_profiles (id)
select id from auth.users
on conflict (id) do nothing;

drop policy if exists degerix_profiles_update_self on public.degerix_profiles;
revoke insert, update, delete on public.degerix_profiles, public.degerix_subscriptions, public.degerix_queries
  from public, anon, authenticated;
grant select on public.degerix_profiles, public.degerix_subscriptions, public.degerix_queries to authenticated;

drop function public.degerix_sorgu_ac(text, text, double precision, double precision, numeric, text, text);
drop function public.degerix_sorgu_sonuc(bigint, numeric, numeric);
drop function public.degerix_sorgu_iptal(bigint);

create function public.degerix_hesap_haklari(p_user_id uuid)
returns jsonb
language sql
set search_path = ''
as $$
  with earned as (
    select s.*, coalesce(s.allowance - used.n, 0) as remaining
    from public.degerix_subscriptions s
    cross join lateral (
      select count(*)::integer as n from public.degerix_queries q
      where q.subscription_id = s.id
        and (q.completed_at is not null or q.created_at > now() - interval '15 minutes')
    ) used
    where s.user_id = p_user_id and s.status = 'active'
      and s.started_at <= now() and (s.expires_at is null or s.expires_at > now())
    order by (s.allowance is null or s.allowance - used.n > 0) desc,
             s.expires_at asc nulls last, s.id
    limit 1
  ), free as (
    select free_quota, greatest(free_quota - (
      select count(*) from public.degerix_queries q
      where q.user_id = p_user_id and q.source = 'free'
        and (q.completed_at is not null or q.created_at > now() - interval '15 minutes')
    ), 0) as remaining
    from public.degerix_profiles where id = p_user_id
  )
  select coalesce((
    select jsonb_build_object(
      'oturum', true,
      'ucretsiz_hak', free.free_quota,
      'ucretsiz_kalan', free.remaining,
      'abonelik', case when earned.id is not null then jsonb_build_object(
        'plan', earned.plan, 'bitis', earned.expires_at, 'hak', earned.allowance,
        'kalan', case when earned.allowance is not null then greatest(earned.remaining, 0) end
      ) end,
      'sorgu_hakki_var', free.remaining > 0 or coalesce(earned.allowance is null and earned.id is not null
        or earned.remaining > 0, false)
    )
    from free left join earned on true
  ), jsonb_build_object('oturum', false));
$$;

revoke execute on function public.degerix_hesap_haklari(uuid) from public, anon, authenticated;

create or replace function public.degerix_hak_durumu()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.degerix_hesap_haklari(auth.uid());
$$;

create function public.degerix_sorgu_ac(
  p_user_id uuid, p_province text, p_district text, p_lat double precision,
  p_lng double precision, p_area numeric, p_usage text, p_parcel text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status jsonb;
  v_source text;
  v_subscription bigint;
  v_id bigint;
begin
  -- At READ COMMITTED, the count below sees previous reservations after this lock.
  perform 1 from public.degerix_profiles where id = p_user_id for update;
  if not found then
    return jsonb_build_object('izin', false, 'sebep', 'oturum_yok');
  end if;

  delete from public.degerix_queries
   where user_id = p_user_id and completed_at is null
     and created_at <= now() - interval '15 minutes';

  v_status := public.degerix_hesap_haklari(p_user_id);
  if (v_status->>'ucretsiz_kalan')::int > 0 then
    v_source := 'free';
  else
    select s.id into v_subscription
      from public.degerix_subscriptions s
     where s.user_id = p_user_id and s.status = 'active' and s.started_at <= now()
       and (s.expires_at is null or s.expires_at > now())
       and (s.allowance is null or s.allowance > (
         select count(*) from public.degerix_queries q where q.subscription_id = s.id
       ))
     order by s.expires_at asc nulls last, s.id limit 1;
    if v_subscription is null then
      return jsonb_build_object('izin', false, 'sebep', 'hak_bitti', 'durum', v_status);
    end if;
    v_source := 'subscription';
  end if;

  insert into public.degerix_queries
    (user_id, province, district, lat, lng, area_m2, usage, parcel, source, subscription_id)
  values
    (p_user_id, p_province, p_district, p_lat, p_lng, p_area, p_usage, p_parcel, v_source, v_subscription)
  returning id into v_id;
  return jsonb_build_object('izin', true, 'sorgu_id', v_id, 'kaynak', v_source,
                            'durum', public.degerix_hesap_haklari(p_user_id));
end;
$$;

create function public.degerix_sorgu_sonuc(p_user_id uuid, p_id bigint, p_unit_price numeric, p_total numeric)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.degerix_queries
     set completed_at = now(),
         unit_price = case when history_cleared_at is null then p_unit_price end,
         total = case when history_cleared_at is null then p_total end
   where id = p_id and user_id = p_user_id and completed_at is null
     and created_at > now() - interval '15 minutes';
$$;

create function public.degerix_sorgu_iptal(p_user_id uuid, p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.degerix_queries
   where id = p_id and user_id = p_user_id and completed_at is null;
$$;

revoke execute on function public.degerix_sorgu_ac(uuid, text, text, double precision, double precision, numeric, text, text),
                           public.degerix_sorgu_sonuc(uuid, bigint, numeric, numeric),
                           public.degerix_sorgu_iptal(uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.degerix_sorgu_ac(uuid, text, text, double precision, double precision, numeric, text, text),
                          public.degerix_sorgu_sonuc(uuid, bigint, numeric, numeric),
                          public.degerix_sorgu_iptal(uuid, bigint)
  to service_role;

create or replace function public.degerix_gecmisimi_sil()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_silinen integer;
begin
  if v_user is null then
    return jsonb_build_object('silindi', false, 'sebep', 'oturum_yok');
  end if;
  update public.degerix_queries
     set province = null, district = null, lat = null, lng = null, area_m2 = null,
         usage = null, parcel = null, unit_price = null, total = null, history_cleared_at = now()
   where user_id = v_user and history_cleared_at is null
     and (completed_at is null or num_nonnulls(province, district, lat, lng, area_m2, usage, parcel, unit_price, total) > 0);
  get diagnostics v_silinen = row_count;
  return jsonb_build_object('silindi', true, 'temizlenen', v_silinen);
end;
$$;

revoke execute on function public.degerix_hak_durumu(), public.degerix_verilerim(),
                           public.degerix_hesabimi_sil(), public.degerix_gecmisimi_sil()
  from public, anon;
grant execute on function public.degerix_hak_durumu(), public.degerix_verilerim(),
                          public.degerix_hesabimi_sil(), public.degerix_gecmisimi_sil()
  to authenticated;

commit;
