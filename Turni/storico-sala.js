// ===================================
// STORICO-SALA.JS
// Salva i turni pubblicati nella tabella permanente "storico_turni_sala"
// (usata dalla pagina Calendario Sala). La tabella "turni" invece tiene
// solo le ultime settimane: senza questo salvataggio lo storico si perde.
// ===================================

const StoricoSala = (() => {

  // Nome nell'app -> nome nel calendario (uguale al file TURNI FERIE).
  // null = la persona non va nel calendario.
  const NOMI = {
    'Matteo Sebastiani': null,
    'GestionaleContessaUser': null,
    'Giulia': 'GIULIA', 'Alice': 'ALICE', 'Giovi': 'GIOVI',
    'Samantha': 'SAMANTA', 'Samanta': 'SAMANTA',
    'Jessica': 'JESSICA', 'Anita': 'ANITA',
    'Ale': 'ALESSANDRO', 'Ale B': 'ALE B',
    'Giada': 'GIADA', 'Giorgia': 'GIORGIA', 'Anna': 'ANNA', 'Maddi': 'MADDI',
    'Annina': 'ANNINA', 'Annina .': 'ANNINA',
    'Aurora': 'AURORA', 'Mari': 'MARI', 'Benni': 'BENNI', 'Dania': 'DANIA',
    'Lisa G': 'LISA', 'Maurizio': 'MAURIZIO', 'Matteo': 'MATTEO',
    'Maura': 'MAURA', 'Pietro': 'PIETRO'
  };

  // MAIUSCOLO, senza punti, spazi singoli ("Ale. B" -> "ALE B")
  function normalizza(v) {
    return String(v ?? '').replace(/\./g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  }
  // Chiave di confronto: senza spazi e simboli ("ALE B" = "ALEB")
  function chiave(v) {
    return normalizza(v).replace(/[\s'`_-]/g, '');
  }

  const ALIAS = {};
  Object.entries(NOMI).forEach(([k, v]) => { ALIAS[chiave(k)] = v; });

  // Nome del calendario per un profilo dell'app (undefined = senza nome)
  function nomeDaProfilo(profile) {
    const nome = String(profile?.nome ?? '').trim();
    const cognome = String(profile?.cognome ?? '').trim();
    const completo = `${nome} ${cognome}`.trim();
    if (!completo) return undefined;
    for (const c of [completo, nome]) {
      const k = chiave(c);
      if (k && Object.prototype.hasOwnProperty.call(ALIAS, k)) return ALIAS[k];
    }
    return normalizza(completo) || undefined;
  }

  // Date (YYYY-MM-DD) dei giorni coperti da una sessione, per numero giorno 1..7
  function dateSessione(settimana) {
    const giorni = DateUtils.getGiorniSessione(settimana.settimana, settimana.data_fine || settimana.settimana);
    const mappa = {};
    giorni.forEach(g => {
      mappa[g] = DateUtils._toLocalDateStr(DateUtils.getDataGiorno(settimana.settimana, g));
    });
    return mappa;
  }

  // Riscrive nello storico i turni di UNA sessione pubblicata
  async function salvaSessione(settimana) {
    if (!settimana?.settimana) return { righe: 0 };
    const date = dateSessione(settimana);
    const elencoDate = Object.values(date);
    if (!elencoDate.length) return { righe: 0 };

    const lunedi = DateUtils.getLunediDiData(settimana.settimana);
    const turni = await DB.getTurni(settimana.settimana);

    const righe = [];
    const visti = new Set();
    for (const t of turni) {
      const giorno = Number(t.giorno);
      if (!date[giorno] || (t.turno !== 'mattina' && t.turno !== 'sera')) continue;
      const nome = nomeDaProfilo(t.profiles);
      if (!nome) continue; // escluso o profilo mancante
      const turno = t.turno === 'mattina' ? 'pranzo' : 'cena';
      const k = `${date[giorno]}|${turno}|${nome}`;
      if (visti.has(k)) continue;
      visti.add(k);
      righe.push({ data: date[giorno], turno, nome, user_id: t.user_id || null, settimana: lunedi });
    }

    const { error: delErr } = await sb.from('storico_turni_sala').delete().in('data', elencoDate);
    if (delErr) throw new Error('Storico sala: ' + delErr.message);
    if (righe.length) {
      const { error } = await sb.from('storico_turni_sala').insert(righe);
      if (error) throw new Error('Storico sala: ' + error.message);
    }
    return { righe: righe.length };
  }

  // Salva tutte le sessioni pubblicate ancora presenti nell'app
  async function sincronizzaPubblicate(onProgress) {
    const { data, error } = await sb.from('settimane').select('*').eq('stato', 'pubblicata');
    if (error) throw new Error(error.message);
    let righe = 0;
    const tot = (data || []).length;
    for (let i = 0; i < tot; i++) {
      if (onProgress) onProgress(i + 1, tot);
      righe += (await salvaSessione(data[i])).righe;
    }
    return { sessioni: (data || []).length, righe };
  }

  // Versione "silenziosa": non blocca mai il resto dell'app
  async function salvaSessioneSilenziosa(settimana) {
    try {
      return await salvaSessione(settimana);
    } catch (err) {
      console.warn('[StoricoSala] salvataggio non riuscito:', err.message);
      return null;
    }
  }

  return { salvaSessione, salvaSessioneSilenziosa, sincronizzaPubblicate, nomeDaProfilo, normalizza, chiave };
})();
