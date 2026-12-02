"""Run against a fresh, disposable PostgreSQL database (DEGERIX_TEST_PG_DSN)."""

import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest


DSN = os.getenv("DEGERIX_TEST_PG_DSN")
pytestmark = pytest.mark.skipif(not DSN, reason="requires a disposable PostgreSQL database")
MIGRATIONS = Path(__file__).resolve().parents[1] / "supabase" / "migrations"
LEGACY_USER = "98008767-24cd-47e1-a238-638561eb0b20"


@pytest.fixture(scope="module")
def pg():
    import psycopg2

    def connect():
        return psycopg2.connect(DSN, options="-c statement_timeout=10000")

    with closing(connect()) as db, db, db.cursor() as cursor:
        cursor.execute("""
            do $$
            begin
                if not exists (select from pg_roles where rolname = 'anon') then create role anon; end if;
                if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
                if not exists (select from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
            end
            $$;
            create schema auth;
            create table auth.users (
              id uuid primary key, phone text, email text,
              created_at timestamptz default now(), last_sign_in_at timestamptz
            );
            create function auth.uid() returns uuid language sql as $$
              select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
            $$;
            alter default privileges in schema public grant all on tables to authenticated;
        """)
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            if migration.name == "0003_sorgu_hakki.sql":
                cursor.execute("insert into auth.users (id, email) values (%s, 'legacy@example.invalid')",
                               (LEGACY_USER,))
                cursor.execute("insert into public.degerix_queries (user_id, parcel, total) values (%s, '100/1', 9000), (%s, null, null)",
                               (LEGACY_USER, LEGACY_USER))
            cursor.execute(migration.read_text(encoding="utf-8"))

    def run(sql, params=(), *, role=None, user=None):
        with closing(connect()) as db, db, db.cursor() as cursor:
            if role == "authenticated":
                cursor.execute("set local role authenticated")
            elif role == "degerix_quota":
                cursor.execute("set local role degerix_quota")
            if user is not None:
                cursor.execute("select set_config('request.jwt.claim.sub', %s, true)", (user,))
            cursor.execute(sql, params)
            return cursor.fetchall() if cursor.description else None

    return run


def new_user(pg):
    user = str(uuid4())
    pg("insert into auth.users (id, email) values (%s, %s)", (user, user + "@example.invalid"))
    return user


def reserve(pg, user):
    return pg("select public.degerix_sorgu_ac(%s, 'Bursa', null, null, null, null, null, '1503/17')",
              (user,), role="degerix_quota")[0][0]


def test_quota_reservation_requires_server_role_and_profile_quota_is_read_only(pg):
    permissions = pg("""
        select has_function_privilege('authenticated',
                   'public.degerix_sorgu_ac(uuid,text,text,double precision,double precision,numeric,text,text)', 'execute'),
               has_function_privilege('authenticated',
                   'public.degerix_sorgu_sonuc(uuid,bigint,numeric,numeric)', 'execute'),
               has_function_privilege('authenticated',
                   'public.degerix_sorgu_iptal(uuid,bigint)', 'execute'),
               has_column_privilege('authenticated', 'public.degerix_profiles', 'free_quota', 'update'),
               has_function_privilege('anon', 'public.degerix_hak_durumu()', 'execute'),
               has_function_privilege('service_role',
                   'public.degerix_sorgu_ac(uuid,text,text,double precision,double precision,numeric,text,text)', 'execute'),
               has_table_privilege('degerix_quota', 'public.degerix_queries', 'select'),
               has_column_privilege('authenticated', 'public.degerix_profiles', 'full_name', 'update')
    """)[0]
    assert permissions == (False, False, False, False, False, False, False, True)


def test_upgrade_preserves_legacy_history_and_used_quota(pg):
    status = pg("select public.degerix_hak_durumu()", role="authenticated", user=LEGACY_USER)[0][0]
    assert status["ucretsiz_kalan"] == 1
    rows = pg("select parcel, total, completed_at is not null from public.degerix_queries order by id",
              role="authenticated", user=LEGACY_USER)
    assert rows == [("100/1", 9000, True), (None, None, True)]


def test_last_quota_is_reserved_once_across_connections(pg):
    user = new_user(pg)
    assert reserve(pg, user)["izin"]
    assert reserve(pg, user)["izin"]
    barrier = Barrier(2)

    def submit():
        barrier.wait(timeout=5)
        return reserve(pg, user)

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = [executor.submit(submit) for _ in range(2)]
        grants = [future.result(timeout=15) for future in results]

    assert sum(grant["izin"] for grant in grants) == 1
    assert any(grant.get("sebep") == "hak_bitti" for grant in grants)
    status = pg("select public.degerix_hak_durumu()", role="authenticated", user=user)[0][0]
    assert status["ucretsiz_kalan"] == 0


def test_failed_and_expired_reservations_can_be_replaced(pg):
    user = new_user(pg)
    failed = reserve(pg, user)["sorgu_id"]
    expired = reserve(pg, user)["sorgu_id"]
    pg("select public.degerix_sorgu_iptal(%s, %s)", (user, failed), role="degerix_quota")
    pg("update public.degerix_queries set created_at = now() - interval '16 minutes' where id = %s", (expired,))
    status = pg("select public.degerix_hak_durumu()", role="authenticated", user=user)[0][0]
    assert status["ucretsiz_kalan"] == 3
    assert reserve(pg, user)["izin"]
    assert pg("select count(*) from public.degerix_queries where user_id = %s", (user,))[0][0] == 1


def test_started_entitlement_is_selected_then_next_available_plan_is_used(pg):
    user = new_user(pg)
    for _ in range(3):
        assert reserve(pg, user)["kaynak"] == "free"
    pg("""
        insert into public.degerix_subscriptions (user_id, plan, allowance, started_at, expires_at)
        values (%s, 'first', 1, now(), now() + interval '1 day'),
               (%s, 'second', 3, now(), now() + interval '2 days'),
               (%s, 'future', 10, now() + interval '1 day', now() + interval '3 days')
    """, (user, user, user))
    assert reserve(pg, user)["durum"]["abonelik"]["plan"] == "second"
    assert reserve(pg, user)["kaynak"] == "subscription"
    assert pg("""
        select array_agg(s.plan order by q.id)
        from public.degerix_queries q
        join public.degerix_subscriptions s on s.id = q.subscription_id
        where q.user_id = %s
    """, (user,))[0][0] == ["first", "second"]


def test_history_cleanup_survives_late_completion_and_account_deletion(pg):
    user = new_user(pg)
    other = new_user(pg)
    request_id = reserve(pg, user)["sorgu_id"]
    reserve(pg, other)
    own_rows = pg("select id from public.degerix_queries", role="authenticated", user=user)
    assert own_rows == [(request_id,)]

    cleared = pg("select public.degerix_gecmisimi_sil()", role="authenticated", user=user)[0][0]
    assert cleared["temizlenen"] == 1
    pg("select public.degerix_sorgu_sonuc(%s, %s, 3400, 400000)", (user, request_id), role="degerix_quota")
    pg("select public.degerix_sorgu_iptal(%s, %s)", (user, request_id), role="degerix_quota")

    exported = pg("select public.degerix_verilerim()", role="authenticated", user=user)[0][0]
    assert len(exported["sorgular"]) == 1
    assert exported["sorgular"][0]["parcel"] is None
    assert exported["sorgular"][0]["total"] is None
    status = pg("select public.degerix_hak_durumu()", role="authenticated", user=user)[0][0]
    assert status["ucretsiz_kalan"] == 2

    deleted = pg("select public.degerix_hesabimi_sil()", role="authenticated", user=user)[0][0]
    assert deleted["silindi"]
    assert pg("select id::text from auth.users where id in (%s, %s)", (user, other)) == [(other,)]
    assert pg("select id from public.degerix_queries where user_id = %s", (user,)) == []
