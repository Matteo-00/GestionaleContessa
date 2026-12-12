-- =====================================================================
-- SESSIONI FINO A 14 GIORNI + ELIMINAZIONE SESSIONI
-- =====================================================================
-- GIÀ APPLICATO al database il 12/12/2026 (migrazione
-- turni_sessioni_14_giorni_e_delete_policy). Tenuto come documentazione:
-- si può rieseguire senza problemi (non cancella dati).
--
-- 1. Permette a manager_turni e super_admin di ELIMINARE davvero le sessioni
--    (tabella settimane e dati collegati). Prima, se la policy mancava,
--    Supabase non dava errore ma non cancellava nulla: la sessione restava
--    nel database e ricrearla con la stessa data dava
--    "duplicate key value violates unique constraint settimane_pkey".
--
-- 2. Le sessioni possono durare fino a 14 giorni: il numero "giorno" ora
--    può andare oltre 7 (8 = lunedì della settimana dopo, ecc.).
--    Se sulle tabelle c'era un controllo "giorno tra 1 e 7", viene rimosso
--    e sostituito con "giorno tra 1 e 21".
-- =====================================================================

-- Usa la funzione public.is_turni_admin() (definita in SQL_CALENDARIO_SALA.sql)

-- ---------------------------------------------------------------------
-- 1. Policy di eliminazione per gli amministratori dei turni
--    (si aggiungono a quelle esistenti, non le sostituiscono)
-- ---------------------------------------------------------------------
drop policy if exists "admin turni elimina settimane" on public.settimane;
create policy "admin turni elimina settimane" on public.settimane
  for delete using (public.is_turni_admin());

drop policy if exists "admin turni elimina turni" on public.turni;
create policy "admin turni elimina turni" on public.turni
  for delete using (public.is_turni_admin());

drop policy if exists "admin turni elimina disponibilita" on public.disponibilita;
create policy "admin turni elimina disponibilita" on public.disponibilita
  for delete using (public.is_turni_admin());

drop policy if exists "admin turni elimina config" on public.turni_configurazione;
create policy "admin turni elimina config" on public.turni_configurazione
  for delete using (public.is_turni_admin());

drop policy if exists "admin turni elimina scambi" on public.richieste_scambio;
create policy "admin turni elimina scambi" on public.richieste_scambio
  for delete using (public.is_turni_admin());

-- ---------------------------------------------------------------------
-- 2. Rimuove eventuali controlli "giorno 1..7" e mette "giorno 1..21"
-- ---------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tabella, c.conname
    from pg_constraint c
    where c.contype = 'c'
      and c.conrelid in (
        'public.turni'::regclass,
        'public.disponibilita'::regclass,
        'public.turni_configurazione'::regclass,
        'public.richieste_scambio'::regclass
      )
      and pg_get_constraintdef(c.oid) ilike '%giorno%'
  loop
    execute format('alter table %s drop constraint %I', r.tabella, r.conname);
    raise notice 'Rimosso vincolo % su %', r.conname, r.tabella;
  end loop;
end $$;

alter table public.turni                add constraint turni_giorno_range                check (giorno between 1 and 21);
alter table public.disponibilita        add constraint disponibilita_giorno_range        check (giorno between 1 and 21);
alter table public.turni_configurazione add constraint turni_configurazione_giorno_range check (giorno between 1 and 21);
