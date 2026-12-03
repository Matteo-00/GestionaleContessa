-- =====================================================================
-- CALENDARIO SALA - tabelle per lo storico turni, assenze ed extra
-- =====================================================================
-- Da eseguire UNA VOLTA in Supabase: Dashboard -> SQL Editor -> New query
-- -> incolla tutto -> Run.
--
-- Le tabelle sono leggibili/modificabili SOLO da manager_turni e
-- super_admin (i camerieri non vedono nulla: ci sono anche gli EXTRA).
-- Lo script si può rieseguire senza problemi (non cancella dati).
-- =====================================================================

-- Chi è amministratore dei turni (usata dalle policy RLS)
create or replace function public.is_turni_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and ruolo in ('manager_turni', 'super_admin')
      and coalesce(attivo, true)
  );
$$;

-- ---------------------------------------------------------------------
-- 1. Storico turni della sala: una riga per persona, giorno e servizio.
--    NON viene mai cancellato dalla pulizia delle vecchie settimane.
-- ---------------------------------------------------------------------
create table if not exists public.storico_turni_sala (
  id          bigserial primary key,
  data        date not null,
  turno       text not null check (turno in ('pranzo', 'cena')),
  nome        text not null,            -- nome come nel file Excel (es. ALESSANDRO)
  user_id     uuid null,                -- utente dell'app (null per i dati importati)
  settimana   date not null,            -- lunedì della settimana
  created_at  timestamptz not null default now(),
  unique (data, turno, nome)
);
create index if not exists storico_turni_sala_data_idx on public.storico_turni_sala (data);
create index if not exists storico_turni_sala_nome_idx on public.storico_turni_sala (nome);

-- ---------------------------------------------------------------------
-- 2. Assenze: ferie (F), malattia (B) o altri codici, per periodo.
-- ---------------------------------------------------------------------
create table if not exists public.assenze_sala (
  id          bigserial primary key,
  dal         date not null,
  al          date not null,
  nome        text not null,
  codice      text not null,
  note        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (al >= dal)
);
create index if not exists assenze_sala_periodo_idx on public.assenze_sala (dal, al);

-- ---------------------------------------------------------------------
-- 3. Extra: importo mensile per persona (colonna EXTRA del file ferie).
-- ---------------------------------------------------------------------
create table if not exists public.extra_sala (
  anno        int  not null,
  mese        int  not null check (mese between 1 and 12),
  nome        text not null,
  importo     numeric(10,2) not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (anno, mese, nome)
);

-- ---------------------------------------------------------------------
-- RLS: solo gli amministratori dei turni
-- ---------------------------------------------------------------------
alter table public.storico_turni_sala enable row level security;
alter table public.assenze_sala       enable row level security;
alter table public.extra_sala         enable row level security;

drop policy if exists "admin turni storico" on public.storico_turni_sala;
create policy "admin turni storico" on public.storico_turni_sala
  for all to authenticated
  using (public.is_turni_admin()) with check (public.is_turni_admin());

drop policy if exists "admin turni assenze" on public.assenze_sala;
create policy "admin turni assenze" on public.assenze_sala
  for all to authenticated
  using (public.is_turni_admin()) with check (public.is_turni_admin());

drop policy if exists "admin turni extra" on public.extra_sala;
create policy "admin turni extra" on public.extra_sala
  for all to authenticated
  using (public.is_turni_admin()) with check (public.is_turni_admin());
