// ===================================
// ONEDRIVE.JS
// Pubblicazione automatica turni su
// Excel OneDrive tramite Supabase Edge Function
// ===================================

const ONEDRIVE_FUNCTION_URL =
  'https://zlyikcrrwjxmvoigqpdi.supabase.co/functions/v1/onedrive';


/**
 * Pubblica i turni della settimana sul file Excel
 * "TURNI SETTIMANALI DEFINITIVI.xlsx" presente su OneDrive.
 *
 * Il browser NON accede direttamente a Microsoft Graph.
 * I dati vengono inviati alla Edge Function Supabase,
 * che si occupa di:
 *
 * 1. recuperare il token Microsoft
 * 2. aggiornare direttamente il foglio SALA tramite Microsoft Graph
 * 3. lasciare invariati gli altri fogli
 */
// Turni da mandare a Excel per una sessione, con il "giorno" contato dal
// lunedì della settimana in cui inizia la sessione (1..21).
//
// Excel riceve sempre settimane INTERE (lunedì-domenica). Se una settimana è
// divisa tra due sessioni (es. A = mar 15 → mar 22, B = mer 23 → dom 27),
// mandando solo i turni di B i giorni di A (lun 21, mar 22) verrebbero
// riscritti come riposo. Per questo si aggiungono anche i turni delle ALTRE
// sessioni già pubblicate che cadono nelle stesse settimane.
async function turniSettimaneCompleteExcel(settimana) {
  const inizio = settimana.settimana;
  const fine = settimana.data_fine || settimana.settimana;
  const lunedi = DateUtils.getLunediDiData(inizio);
  const domenicaFinale = DateUtils.addGiorni(DateUtils.getLunediDiData(fine), 6);
  const giornoDa = (dataISO) =>
    Math.round((new Date(dataISO + 'T00:00:00') - new Date(lunedi + 'T00:00:00')) / 86400000) + 1;

  const turni = await DB.getTurni(inizio);
  const altre = await DB.getSessioniPubblicateTra(lunedi, domenicaFinale);

  for (const altra of altre) {
    if (altra.settimana === inizio) continue;
    const turniAltra = await DB.getTurni(altra.settimana);
    for (const t of turniAltra) {
      const data = DateUtils._toLocalDateStr(DateUtils.getDataGiorno(altra.settimana, Number(t.giorno)));
      // Fuori dalle settimane interessate, o giorno coperto da questa sessione
      // (in quel caso valgono i turni di questa sessione)
      if (data < lunedi || data > domenicaFinale) continue;
      if (data >= inizio && data <= fine) continue;
      turni.push({ ...t, giorno: giornoDa(data) });
    }
  }
  return turni;
}

// settimanaSala: per le sessioni di più settimane, quale settimana deve
// restare sul foglio SALA (0 = la prima, 1 = la seconda, ...). Il foglio SALA
// contiene una sola settimana e ogni invio lo sovrascrive, quindi quella
// scelta viene inviata per ULTIMA. Il file TURNI FERIE riceve tutte le settimane.
async function compilaFileOneDriveAllaPubblicazione(settimana, settimanaSala = 0) {

  try {

    // -------------------------------------------------
    // 1. Controllo settimana
    // -------------------------------------------------

    if (!settimana || !settimana.settimana) {
      throw new Error('Settimana non valida.');
    }

    console.log(
      '[OneDrive] Pubblicazione settimana:',
      settimana.settimana
    );


    // -------------------------------------------------
    // 2. Recuperiamo i turni assegnati
    // -------------------------------------------------

    const turni =
      await turniSettimaneCompleteExcel(settimana);

    console.log(
      '[OneDrive] Turni recuperati:',
      turni
    );


    // -------------------------------------------------
    // 3. Recuperiamo i profili
    //    per trasformare user_id -> nome/cognome
    // -------------------------------------------------

    const profiles =
      await DB.getAllProfiles();

    const profilesMap = {};

    profiles.forEach(profile => {
      profilesMap[profile.id] = profile;
    });


    // -------------------------------------------------
    // 4. MAPPATURA NOMI PER EXCEL
    // -------------------------------------------------
    //
    // IMPORTANTE:
    //
    // Questa mappatura viene utilizzata SOLO per
    // preparare i dati da inviare a Excel.
    //
    // NON modifica:
    // - database
    // - profiles
    // - turni
    // - nomi utilizzati dal resto dell'applicazione
    //
    // Il valore a destra è ESATTAMENTE quello che
    // vogliamo mandare al foglio Excel SALA.
    //

    const nomiExcel = {

      // Utenti da NON mandare a Excel
      'Matteo Sebastiani': null,
      'GestionaleContessaUser': null,

      // Camerieri / nomi Excel
      'Giulia': 'GIULIA',
      'Alice': 'ALICE',
      'Giovi': 'GIOVI',

      // Nel DB può essere Samantha,
      // mentre in Excel è SAMANTA
      'Samantha': 'SAMANTA',
      'Samanta': 'SAMANTA',

      'Jessica': 'JESSICA',
      'Anita': 'ANITA',

      'Ale': 'ALE',
      'Ale B': 'ALE B',

      'Giada': 'GIADA',
      'Giorgia': 'GIORGIA',

      'Anna': 'ANNA',

      'Maddi': 'MADDI',

      // Possibili valori del DB
      'Annina': 'ANNINA',
      'Annina .': 'ANNINA',

      'Aurora': 'AURORA',
      'Mari': 'MARI',
      'Benni': 'BENNI',
      'Dania': 'DANIA',

      // Lisa G -> LISA in Excel
      'Lisa G': 'LISA',

      'Maurizio': 'MAURIZIO',

      'Matteo': 'MATTEO',

      // Presenti nella struttura Excel
      'Maura': 'MAURA',
      'Pietro': 'PIETRO'
    };


    // -------------------------------------------------
    // 5. Prepariamo i dati da mandare alla Edge Function
    // -------------------------------------------------
    //
    // Consideriamo SOLO:
    //
    // giorno 1 -> lunedì
    // giorno 2 -> martedì
    // ...
    // giorno 7 -> domenica
    //
    // turno:
    // mattina
    // sera
    //
    // RIPOSO NON VIENE GESTITO.
    //
    // Il nome contenuto in "turniExcel" è già convertito
    // nel formato corretto per Excel.
    //

    // Nomi degli utenti eliminati che avevano ancora turni assegnati
    const esclusi = [];

    const turniExcel = turni
      .filter(t => {

        if (!t) {
          return false;
        }

        const giorno =
          Number(t.giorno);

        return (
          giorno >= 1 &&
          giorno <= 21 &&
          (
            t.turno === 'mattina' ||
            t.turno === 'sera'
          )
        );
      })
      .map(t => {

        const profile =
          profilesMap[t.user_id];

        if (!profile) {

          // Utente eliminato (profilo disattivato) o inesistente:
          // NON lo mandiamo a Excel, altrimenti arriverebbe un nome
          // (o un user_id) che non esiste nel foglio e l'intero
          // aggiornamento fallirebbe.
          const p = t.profiles;
          const nomeEliminato =
            (p && `${p.nome || ''} ${p.cognome || ''}`.trim()) || t.user_id;

          console.warn(
            '[OneDrive] Utente non attivo, turno escluso da Excel:',
            nomeEliminato, t.giorno, t.turno
          );

          esclusi.push(nomeEliminato);
          return null;
        }


        // ---------------------------------------------
        // Nome originale del DB
        // ---------------------------------------------

        const nome =
          profile.nome || '';

        const cognome =
          profile.cognome || '';

        const nomeCompleto =
          `${nome} ${cognome}`.trim();


        if (!nomeCompleto) {

          // Profilo senza nome/cognome: pubblichiamo comunque usando l'user_id
          console.warn(
            '[OneDrive] Profilo senza nome/cognome, uso user_id:',
            t.user_id
          );

          return {
            giorno: Number(t.giorno),
            turno: t.turno,
            nome: t.user_id
          };
        }


        // ---------------------------------------------
        // CONVERSIONE SOLO PER EXCEL
        // ---------------------------------------------
        //
        // Prima proviamo:
        // "Nome Cognome"
        //
        // Se non esiste nella mappa, proviamo:
        // "Nome"
        //
        // Esempi:
        //
        // Samantha -> SAMANTA
        // Maurizio -> MAURIZIO
        // Ale B -> ALE B
        // Lisa G -> LISA
        // Annina . -> ANNINA
        //

        let nomeExcel;

        if (
          Object.prototype.hasOwnProperty.call(
            nomiExcel,
            nomeCompleto
          )
        ) {

          nomeExcel =
            nomiExcel[nomeCompleto];

        } else if (
          Object.prototype.hasOwnProperty.call(
            nomiExcel,
            nome
          )
        ) {

          nomeExcel =
            nomiExcel[nome];

       } else {

  // Se il nome non è presente nella mappa,
  // lo mandiamo a Excel esattamente come arriva dal DB.
  nomeExcel = nomeCompleto;

  console.log(
    '[OneDrive] Nome non presente nella mappa, uso originale:',
    nomeCompleto
  );
}


        // ---------------------------------------------
        // Utente escluso dalla pubblicazione Excel
        // ---------------------------------------------

        if (nomeExcel === null) {

          console.log(
            '[OneDrive] Utente escluso da Excel:',
            nomeCompleto
          );

          return null;
        }



        // ---------------------------------------------
        // Log conversione
        // ---------------------------------------------

        console.log(
          '[OneDrive] Nome per Excel:',
          nomeCompleto,
          '->',
          nomeExcel
        );


        // ---------------------------------------------
        // Oggetto destinato ESCLUSIVAMENTE a Excel
        // ---------------------------------------------

        return {

          giorno:
            Number(t.giorno),

          turno:
            t.turno,

          nome:
            nomeExcel

        };
      })
      .filter(t => t !== null);


    console.log(
      '[OneDrive] Dati preparati per Excel:',
      turniExcel
    );


    // -------------------------------------------------
    // 6. Chiamata alla Edge Function Supabase
    // -------------------------------------------------
    //
    // La funzione Excel vuole sempre UNA settimana da LUNEDÌ a DOMENICA,
    // con i giorni numerati 1 = lunedì ... 7 = domenica.
    // Le sessioni dell'app possono durare fino a 14 giorni (fino a 3
    // settimane di calendario): i turni vengono quindi divisi per
    // settimana e inviati con una chiamata per ogni settimana.
    //
    const lunediSessione =
      DateUtils.getLunediDiData(settimana.settimana);

    const giorniSessione =
      DateUtils.getGiorniSessione(
        settimana.settimana,
        settimana.data_fine || settimana.settimana
      );

    const indiciSettimane = [
      ...new Set(
        giorniSessione.map(g => Math.floor((g - 1) / 7))
      )
    ];

    // La settimana da lasciare sul foglio SALA va inviata per ultima
    const wSala =
      indiciSettimane[Math.min(settimanaSala, indiciSettimane.length - 1)];
    indiciSettimane.sort((a, b) =>
      (a === wSala) - (b === wSala) || a - b
    );

    let result = {};

    for (const w of indiciSettimane) {

      const lunediSettimana =
        DateUtils.addGiorni(lunediSessione, w * 7);
      const domenicaSettimana =
        DateUtils.addGiorni(lunediSettimana, 6);

      const turniSettimana = turniExcel
        .filter(t => Math.floor((t.giorno - 1) / 7) === w)
        .map(t => ({ ...t, giorno: t.giorno - w * 7 }));

      const response =
        await fetch(
          `${ONEDRIVE_FUNCTION_URL}?action=pubblica-turni`,
          {
            method: 'POST',
            headers: {
              'Content-Type':
                'application/json'
            },
            body: JSON.stringify({
              settimana:
                lunediSettimana,
              data_fine:
                domenicaSettimana,
              // Turni da scrivere (giorno 1..7 rispetto a questo lunedì)
              turni:
                turniSettimana
            })
          }
        );

      // -------------------------------------------------
      // 7. Leggiamo la risposta
      // -------------------------------------------------
      result =
        await response
          .json()
          .catch(() => ({}));

      if (!response.ok) {
        throw new Error(
          result?.error ||
          result?.message ||
          `Errore OneDrive (${response.status})`
        );
      }
    }

    // -------------------------------------------------
    // 8. Successo
    // -------------------------------------------------

    console.log(
      '[OneDrive] Excel aggiornato correttamente:',
      result
    );


    if (esclusi.length) {
      const nomi = [...new Set(esclusi)].join(', ');
      showToast(
        'Excel aggiornato. Esclusi turni di utenti eliminati: ' + nomi +
        ' (rimuovili dai turni della settimana).',
        'info'
      );
    } else {
      showToast(
        'Turni pubblicati e file Excel SALA aggiornato su OneDrive!',
        'success'
      );
    }


    return result;


  } catch (err) {

    // -------------------------------------------------
    // 9. Errore
    // -------------------------------------------------

    console.error(
      '[OneDrive] Errore aggiornamento Excel:',
      err
    );


    showToast(
      'Errore aggiornamento Excel OneDrive: ' + err.message +
      ' — Puoi riprovare con il bottone "📊 Reinvia Turni su Excel".',
      'error'
    );


    throw err;
  }
}