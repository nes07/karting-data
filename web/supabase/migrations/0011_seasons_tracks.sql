-- Temporada 2027: pista por fecha y por tiempo, equipos por temporada y
-- clasificatoria. No cambia ningún dato de 2026: todo lo existente queda como
-- Speedpark / liga / temporada 2026.
-- Correr una sola vez en Supabase -> SQL Editor, DESPUÉS de publicar el código.

begin;

-- ── Pista y tipo de fecha ───────────────────────────────────────────────────

alter table races
  add column if not exists track text not null default 'speedpark'
    check (track in ('speedpark', 'km42', 'pirque', 'sportkart390')),
  add column if not exists stage text not null default 'league'
    check (stage in ('preseason', 'league', 'closing'));

alter table races drop constraint if exists races_date_key;
alter table races add constraint races_date_track_key unique (date, track);

-- ── Pista de cada tiempo ────────────────────────────────────────────────────

alter table lap_times
  add column if not exists track text not null default 'speedpark'
    check (track in ('speedpark', 'km42', 'pirque', 'sportkart390'));

alter table lap_times drop constraint if exists lap_times_driver_id_session_date_key;
alter table lap_times
  add constraint lap_times_driver_date_track_key unique (driver_id, session_date, track);

create index if not exists lap_times_track_date_idx on lap_times (track, session_date);

-- ── Equipos por temporada ───────────────────────────────────────────────────
-- La escudería de cuatro son las dos duplas (F1 y F2) que comparten
-- `escuderia` dentro de la misma temporada.

alter table teams add column if not exists season int not null default 2026;

alter table teams drop constraint if exists teams_name_category_key;
alter table teams
  add constraint teams_season_name_category_key unique (season, name, category);

-- ── Clasificatoria ──────────────────────────────────────────────────────────

create table if not exists seasons (
  year                 int primary key,
  qualifying_closed_at timestamptz,
  -- Foto de la lista al momento del cierre: cupos F1/F2 y por qué entró cada uno.
  entry                jsonb,
  updated_at           timestamptz not null default now()
);

alter table seasons enable row level security;

drop policy if exists "seasons_public_read" on seasons;
create policy "seasons_public_read" on seasons for select using (true);

drop policy if exists "seasons_admin_write" on seasons;
create policy "seasons_admin_write" on seasons for all
  using (is_admin()) with check (is_admin());

insert into seasons (year) values (2026), (2027) on conflict (year) do nothing;

-- ── Las 12 fechas de pretemporada ───────────────────────────────────────────

insert into races (date, month_label, is_official, track, stage) values
  ('2027-01-03', 'Enero',   false, 'speedpark', 'preseason'),
  ('2027-01-10', 'Enero',   false, 'km42',      'preseason'),
  ('2027-01-17', 'Enero',   false, 'pirque',    'preseason'),
  ('2027-01-24', 'Enero',   false, 'speedpark', 'preseason'),
  ('2027-01-31', 'Enero',   false, 'km42',      'preseason'),
  ('2027-02-07', 'Febrero', false, 'pirque',    'preseason'),
  ('2027-02-14', 'Febrero', false, 'speedpark', 'preseason'),
  ('2027-02-21', 'Febrero', false, 'km42',      'preseason'),
  ('2027-02-28', 'Febrero', false, 'pirque',    'preseason'),
  ('2027-03-07', 'Marzo',   false, 'speedpark', 'preseason'),
  ('2027-03-14', 'Marzo',   false, 'km42',      'preseason'),
  ('2027-03-21', 'Marzo',   false, 'pirque',    'preseason')
on conflict (date, track) do nothing;

commit;
