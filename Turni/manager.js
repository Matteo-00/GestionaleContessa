// ===================================
// MANAGER.JS - Vista Manager & Super Admin
// ===================================

let _managerView = 'dashboard';
let _turnoSort = 'desc';        // 'desc' = più turni prima, 'asc' = meno turni prima
let _turnoModalData = null;     // cache dati aperti nel modal

async function renderManager() {
  const app = document.getElementById('app');
  app.innerHTML = renderNavbar('principale') + `<div class="page" id="pageContent">${renderLoading()}</div>`;

  const tabBar = `
    <div class="manager-tabs">
      <button class="mtab ${_managerView === 'dashboard'     ? 'active' : ''}" onclick="setManagerView('dashboard')">📋 Turni</button>
      <button class="mtab ${_managerView === 'miei-turni'   ? 'active' : ''}" onclick="setManagerView('miei-turni')">🗓️ I miei turni</button>
      <button class="mtab ${_managerView === 'disponibilita' ? 'active' : ''}" onclick="setManagerView('disponibilita')">👥 Disponibilità</button>
      <button class="mtab ${_managerView === 'mia-disp'      ? 'active' : ''}" onclick="setManagerView('mia-disp')">✋ La mia</button>
      <button class="mtab ${_managerView === 'scambi'        ? 'active' : ''}" onclick="setManagerView('scambi')">🔄 Scambi</button>
      <button class="mtab ${_managerView === 'utenti'        ? 'active' : ''}" onclick="setManagerView('utenti')">🧑‍🤝‍🧑 Utenti</button>
    </div>
  `;

  try {
    if      (_managerView === 'dashboard')     await renderManagerDashboard(tabBar);
    else if (_managerView === 'miei-turni')    await renderManagerMieiTurni(tabBar);
    else if (_managerView === 'disponibilita') await renderManagerDisponibilita(tabBar);
    else if (_managerView === 'mia-disp')      await renderManagerMiaDisponibilita(tabBar);
    else if (_managerView === 'scambi')        await renderManagerScambi(tabBar);
    else if (_managerView === 'utenti')        await renderManagerUtenti(tabBar);
  } catch (err) {
    document.getElementById('pageContent').innerHTML = tabBar + renderEmpty('❌', 'Errore', err.message);
  }
}

function setManagerView(view) {
  _managerView = view;
  renderManager();
}

// ===================================
// DASHBOARD TURNI — card per ogni giorno/turno della sessione
// ===================================
async function renderManagerDashboard(tabBar) {
  const settimana = AppState.settimana;

  if (!settimana) {
    document.getElementById('pageContent').innerHTML = tabBar + `
      <div class="status-screen">
        <div class="status-icon">📅</div>
        <h2>Nessuna sessione attiva</h2>
        <p>Crea una sessione di lavoro per iniziare a raccogliere le disponibilità dei camerieri.</p>
      </div>
      <div class="action-section" style="margin-top:0">
        <button class="btn btn-primary btn-full" onclick="openCreaSessioneModal()">➕ Crea Sessione</button>
      </div>
    `;
    return;
  }

  const [disponibilita, turni, configs] = await Promise.all([
    DB.getDisponibilita(settimana.settimana),
    DB.getTurni(settimana.settimana),
    DB.getAllTurniConfig(settimana.settimana)
  ]);

  const giorniAttivi = DateUtils.getGiorniSessione(
    settimana.settimana,
    settimana.data_fine || settimana.settimana
  );

  const dispMap = {};
  disponibilita.forEach(d => {
    if (!d.disponibile) return;
    const k = `${d.giorno}-${d.turno}`;
    if (!dispMap[k]) dispMap[k] = [];
    dispMap[k].push(d.user_id);
  });

  const turniMap = {};
  turni.forEach(t => {
    const k = `${t.giorno}-${t.turno}`;
    if (!turniMap[k]) turniMap[k] = [];
    turniMap[k].push(t.user_id);
  });

  const configMap = {};
  configs.forEach(c => { configMap[`${c.giorno}-${c.turno}`] = c.camerieri_richiesti; });

  const cards = giorniAttivi.flatMap(g =>
    ['mattina', 'sera'].map(turno => {
      const k = `${g}-${turno}`;
      const disponibili = (dispMap[k] || []).length;
      const assegnati   = (turniMap[k] || []).length;
      const req         = configMap[k] || 0;
      const cls = req > 0
        ? (assegnati >= req ? 'indicator-ok' : (assegnati > 0 ? 'indicator-warn' : 'indicator-empty'))
        : (assegnati > 0 ? 'indicator-ok' : (disponibili > 0 ? 'indicator-warn' : 'indicator-empty'));
      const assegnatiTxt = req > 0 ? `${assegnati} / ${req}` : `${assegnati}`;
      const emoji = turno === 'mattina' ? '☀️' : '🌙';
      const bloccata = settimana.stato === 'in_revisione' && AppState.profile?.ruolo !== 'super_admin';
      return `
        <div class="manager-card ${bloccata ? 'manager-card-locked' : ''}" onclick="openTurnoModal(${g}, '${turno}')">
          <div class="manager-card-day">${DateUtils.nomeGiorno(g)} <small style="color:var(--text-muted);font-weight:400">${DateUtils.dataBreve(settimana.settimana, g)}</small></div>
          <div class="manager-card-turno">${emoji} ${turno === 'mattina' ? 'Mattina' : 'Sera'}</div>
          <div class="manager-card-stats">
            <div class="stat-line"><span>Disponibili</span><strong>${disponibili}</strong></div>
            <div class="stat-line">
              <span>Assegnati</span>
              <strong>${assegnatiTxt} <span class="card-indicator ${cls}"></span></strong>
            </div>
          </div>
        </div>
      `;
    })
  ).join('');

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <div class="settimana-banner">
      <div class="settimana-banner-info">
        <h3>${DateUtils.rangeSettimana(settimana.settimana, settimana.data_fine)}</h3>
        <p>Sessione di lavoro</p>
      </div>
      <span class="stato-badge stato-${settimana.stato}">${statoLabel(settimana.stato)}</span>
    </div>
    ${renderMultiSettimanaBar()}
    <div class="manager-grid">${cards}</div>
    <div style="margin:0 0 8px">
      <button class="btn btn-secondary btn-full" onclick="openAnteprima()">📊 Anteprima Settimana</button>
    </div>
    ${renderStatoActions(settimana)}
  `;
}

function statoLabel(stato) {
  return { aperta: 'Aperta', in_elaborazione: 'In elaborazione', in_revisione: 'In revisione', pubblicata: 'Pubblicata' }[stato] || stato;
}

// ===================================
// MACCHINA A STATI — pulsanti azione
// ===================================
function renderStatoActions(settimana) {
  const stato = settimana.stato;
  const isSuperAdmin = AppState.profile?.ruolo === 'super_admin';
  let html = '<div class="action-section">';

  if (stato === 'aperta') {
    html += `
      <button class="btn btn-warning btn-full" onclick="cambiaStato('in_elaborazione')">🔒 Inizia Creazione Turni</button>
      <p style="font-size:12px;color:var(--text-muted);text-align:center">Blocca le disponibilità e inizia ad assegnare i turni</p>
    `;
  } else if (stato === 'in_elaborazione') {
    if (isSuperAdmin) {
      html += `
        <button class="btn btn-success btn-full" onclick="cambiaStato('pubblicata')">✅ Pubblica Turni</button>
        <button class="btn btn-secondary btn-full" onclick="cambiaStato('aperta')">🔓 Riapri Disponibilità</button>
        <p style="font-size:12px;color:var(--text-muted);text-align:center">"Riapri" permette ai camerieri di modificare ancora le disponibilità</p>
      `;
    } else {
      html += `
        <button class="btn btn-success btn-full" onclick="inviaTurniPerRevisione()">📤 Invia Turni al Super Admin</button>
        <button class="btn btn-secondary btn-full" onclick="cambiaStato('aperta')">🔓 Riapri Disponibilità</button>
        <p style="font-size:12px;color:var(--text-muted);text-align:center">Assegna i turni sulle card qui sopra, poi invia al Super Admin per la conferma finale.</p>
      `;
    }
  } else if (stato === 'in_revisione') {
    if (isSuperAdmin) {
      html += `
        <div class="alert-banner alert-warning">📥 Turni pronti — controllali e conferma</div>
        <button class="btn btn-success btn-full" onclick="cambiaStato('pubblicata')">✅ Conferma e Pubblica Turni</button>
        <p style="font-size:12px;color:var(--text-muted);text-align:center">Puoi ancora modificare i turni cliccando sulle card prima di confermare.</p>
      `;
    } else {
      html += `
        <div class="alert-banner alert-warning">⏳ Turni inviati — in attesa di conferma del Super Admin</div>
        <p style="font-size:12px;color:var(--text-muted);text-align:center">Non sono più modificabili finché il Super Admin non decide.</p>
      `;
    }
  } else if (stato === 'pubblicata') {
    html += `
      <button class="btn btn-primary btn-full" onclick="openCreaSessioneModal()">➕ Crea Nuova Sessione</button>
      <p style="font-size:12px;color:var(--text-muted);text-align:center">Puoi ancora modificare i turni pubblicati cliccando sulle card</p>
    `;
    // Visibile a tutti gli admin (manager_turni e super_admin)
    html += `
      <button class="btn btn-secondary btn-full" id="btn-reinvia-excel" onclick="reinviaTurniExcel()">📊 Reinvia Turni su Excel</button>
      <p style="font-size:12px;color:var(--text-muted);text-align:center">Riscrive i turni di questa settimana nel file Excel SALA su OneDrive. Se l'invio automatico è fallito o c'è stato un problema, puoi premere qui e riprovare quante volte vuoi.${settimanaSalaInCorso(settimana).settimane.length > 1 ? '<br><b>Sessione di più settimane:</b> il foglio SALA mostra una settimana alla volta. Quando inizia la settimana successiva, premi qui per metterla sul foglio SALA (ti verrà chiesta conferma).' : ''}</p>
    `;
  }

  html += `
    <button class="btn btn-danger btn-full" style="margin-top:14px" onclick="eliminaSessioneCorrente()">🗑️ Elimina Sessione di Lavoro</button>
  `;

  html += '</div>';
  return html;
}

// Il manager_turni ha finito di precompilare i turni e li invia al Super Admin
// per la conferma finale (da quel momento non sono più modificabili dal manager).
async function inviaTurniPerRevisione() {
  if (!confirm('Inviare i turni al Super Admin per la conferma finale?\n\nNon potrai più modificarli finché non risponde.')) return;

  try {
    const updated = await DB.updateStatoSettimana(AppState.settimana.settimana, 'in_revisione');
    AppState.settimana = updated;
    showToast('Turni inviati al Super Admin!', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

async function cambiaStato(nuovoStato) {
  if (nuovoStato === 'pubblicata' && AppState.profile?.ruolo !== 'super_admin') {
    showToast('Solo il Super Admin può confermare e pubblicare i turni.', 'error');
    return;
  }

  const msg = {
    in_elaborazione: 'Bloccare le disponibilità e iniziare a creare i turni?',
    pubblicata:      'Confermare e pubblicare i turni? I camerieri potranno vederli.',
    aperta:          'Riaprire le disponibilità? I camerieri potranno modificarle.'
  };
  if (!confirm(msg[nuovoStato])) return;

  try {
    const updated = await DB.updateStatoSettimana(AppState.settimana.settimana, nuovoStato);
    AppState.settimana = updated;

    // Quando si pubblica, elimina automaticamente le settimane più vecchie (mantieni solo ultime 5)
   if (nuovoStato === 'pubblicata') {

  // Salviamo i turni nello storico permanente (pagina Calendario Sala)
  await StoricoSala.salvaSessioneSilenziosa(updated);

  // Poi aggiorniamo realmente Excel
  await compilaFileOneDriveAllaPubblicazione(updated, settimanaSalaInCorso(updated).indice);

  // Solo dopo facciamo la pulizia delle vecchie settimane
  await DB.eliminaSettimaneVecchie();
}

    showToast('Stato aggiornato!', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

// Reinvia i turni della settimana pubblicata al file Excel su OneDrive,
// senza cambiare lo stato della settimana. Utile se l'invio automatico
// alla pubblicazione è fallito.
// Per le sessioni di più settimane: elenco delle settimane ("14/12 – 20/12")
// e indice di quella da mettere sul foglio SALA = l'ultima già iniziata
// (prima che la sessione inizi, la prima).
function settimanaSalaInCorso(sett) {
  const giorni = DateUtils.getGiorniSessione(sett.settimana, sett.data_fine || sett.settimana);
  const indici = [...new Set(giorni.map(g => Math.floor((g - 1) / 7)))];
  const oggi = DateUtils.oggi();
  let indice = 0;
  const settimane = indici.map((w, i) => {
    const gs = giorni.filter(g => Math.floor((g - 1) / 7) === w);
    const primoGiorno = DateUtils._toLocalDateStr(DateUtils.getDataGiorno(sett.settimana, gs[0]));
    if (primoGiorno <= oggi) indice = i;
    return `${DateUtils.dataBreve(sett.settimana, gs[0])} – ${DateUtils.dataBreve(sett.settimana, gs[gs.length - 1])}`;
  });
  return { settimane, indice };
}

async function reinviaTurniExcel() {
  const ruolo = AppState.profile?.ruolo;
  if (ruolo !== 'super_admin' && ruolo !== 'manager_turni') {
    showToast('Solo gli amministratori possono reinviare i turni su Excel.', 'error');
    return;
  }
  // Sessione di più settimane: il foglio SALA ne contiene una sola.
  // Ci va la settimana in corso: se è già iniziata la successiva, si avvisa.
  const { settimane, indice: settimanaSala } = settimanaSalaInCorso(AppState.settimana);
  if (settimanaSala > 0) {
    const ok = confirm(
      `È già iniziata la settimana ${settimanaSala + 1} (${settimane[settimanaSala]}).\n\n` +
      `Sul foglio SALA la settimana ${settimanaSala} (${settimane[settimanaSala - 1]}) ` +
      `verrà sostituita con la settimana ${settimanaSala + 1}.\n\nVuoi continuare?`
    );
    if (!ok) return;
  } else if (!confirm('Reinviare i turni di questa settimana sul file Excel?')) return;

  const btn = document.getElementById('btn-reinvia-excel');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Invio in corso...'; }
  try {
    await StoricoSala.salvaSessioneSilenziosa(AppState.settimana);
    await compilaFileOneDriveAllaPubblicazione(AppState.settimana, settimanaSala);
  } catch (err) {
    // Il messaggio di errore è già mostrato da compilaFileOneDriveAllaPubblicazione
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '📊 Reinvia Turni su Excel'; }
  }
}

// Elimina definitivamente la sessione di lavoro corrente:
// turni assegnati, disponibilità inviate e richieste di scambio collegate.
async function eliminaSessioneCorrente() {
  const settimana = AppState.settimana;
  if (!settimana) return;

  const ok = confirm(
    'Sei sicuro di voler eliminare questa sessione di lavoro?\n\n' +
    'Verranno eliminati definitivamente:\n' +
    '• Tutti i turni assegnati\n' +
    '• Tutte le disponibilità inviate dai camerieri\n' +
    '• Le eventuali richieste di scambio collegate\n\n' +
    'Questa azione NON può essere annullata.'
  );
  if (!ok) return;

  try {
    await DB.eliminaSessione(settimana.settimana);
    // Se restava l'altra settimana attiva, prende il posto di quella eliminata
    if (AppState.settimanaAltra) {
      AppState.settimana = AppState.settimanaAltra;
      AppState.settimanaAltra = null;
      AppState.settimanaAltraTipo = null;
    } else {
      AppState.settimana = null;
    }
    showToast('Sessione di lavoro eliminata.', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

// ===================================
// MODAL: CREA SESSIONE
// ===================================
function openCreaSessioneModal() {
  // Minimo: domani (non si può iniziare da oggi)
  const domani = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split('T')[0];
  })();

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalSessione';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>➕ Nuova Sessione</h3>
        <p>Scegli i giorni per cui raccogliere le disponibilità</p>
      </div>
      <div class="modal-body">
        <div style="display:flex;flex-direction:column;gap:16px">
          <div class="form-row">
            <div class="form-group">
              <label>Dal</label>
              <input type="date" id="sessInizio" value="${domani}" min="${domani}" required>
            </div>
            <div class="form-group">
              <label>Al</label>
              <input type="date" id="sessFine" value="${domani}" min="${domani}" required>
            </div>
          </div>
          <details class="sess-regole">
            <summary>ℹ️ Come funzionano le sessioni</summary>
            <ul>
              <li>Una sessione può durare <b>da 1 a ${DateUtils.MAX_GIORNI_SESSIONE} giorni</b>.</li>
              <li><b>Due sessioni non possono avere giorni in comune.</b> Se una sessione finisce martedì,
                la successiva deve iniziare da mercoledì.</li>
              <li>Conviene far iniziare le sessioni <b>di lunedì</b>: Excel lavora a settimane intere (lunedì–domenica).</li>
              <li>Con una sessione di 2 settimane il foglio Excel SALA mostra una settimana alla volta:
                prima la prima; quando inizia la seconda si aggiorna con "📊 Reinvia Turni su Excel".</li>
              <li>Il file TURNI FERIE e il Calendario Sala ricevono sempre tutti i giorni.</li>
            </ul>
          </details>
          <div id="sessPreview"></div>
          <div class="form-error" id="sessError"></div>
        </div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" style="flex:1" onclick="chiudiModali()">Annulla</button>
        <button class="btn btn-primary" style="flex:2" onclick="confermaCreaSessione()">✅ Crea Sessione</button>
      </div>
    </div>
  `;

  overlay.addEventListener('click', e => { if (e.target === overlay) chiudiModali(); });
  document.body.appendChild(overlay);

  document.getElementById('sessInizio')?.addEventListener('change', aggiornaPreviewSessione);
  document.getElementById('sessFine')?.addEventListener('change', aggiornaPreviewSessione);
  aggiornaPreviewSessione();
}

// Messaggio chiaro quando le date scelte toccano un'altra sessione:
// indica da che giorno può partire (o entro quale finire) la nuova sessione.
function messaggioSovrapposizione(x, inizio) {
  const range = DateUtils.rangeSettimana(x.settimana, x.data_fine);
  const nome = (d) => DateUtils.nomeGiorno(DateUtils.getGiorniSessione(d, d)[0]).toLowerCase();
  if (x.settimana < inizio) {
    const primoLibero = DateUtils.addGiorni(x.data_fine, 1);
    return `Queste date si sovrappongono alla sessione ${range}, che finisce ${nome(x.data_fine)} ` +
      `${DateUtils.formatData(x.data_fine)}. Due sessioni non possono avere giorni in comune: ` +
      `la nuova deve iniziare da ${nome(primoLibero)} ${DateUtils.formatData(primoLibero)}.`;
  }
  const ultimoLibero = DateUtils.addGiorni(x.settimana, -1);
  return `Queste date si sovrappongono alla sessione ${range}, che inizia ${nome(x.settimana)} ` +
    `${DateUtils.formatData(x.settimana)}. Due sessioni non possono avere giorni in comune: ` +
    `la nuova deve finire entro ${nome(ultimoLibero)} ${DateUtils.formatData(ultimoLibero)}.`;
}

let _previewSessioneSeq = 0;

async function aggiornaPreviewSessione() {
  const inizio  = document.getElementById('sessInizio')?.value;
  const fine    = document.getElementById('sessFine')?.value;
  const preview = document.getElementById('sessPreview');
  const errEl   = document.getElementById('sessError');
  if (!preview || !inizio || !fine) return;
  const seq = ++_previewSessioneSeq;

  if (fine < inizio) {
    errEl.textContent = 'La data fine deve essere uguale o successiva all\'inizio.';
    errEl.classList.add('visible');
    preview.innerHTML = '';
    return;
  }
  errEl.classList.remove('visible');

  const giorni = DateUtils.getGiorniSessione(inizio, fine);
  if (giorni.length > DateUtils.MAX_GIORNI_SESSIONE) {
    errEl.textContent = `La sessione non può superare ${DateUtils.MAX_GIORNI_SESSIONE} giorni.`;
    errEl.classList.add('visible');
    preview.innerHTML = '';
    return;
  }

  const nomi = giorni.length > 7
    ? `dal ${DateUtils.nomeGiorno(giorni[0])} ${DateUtils.formatData(inizio)} al ${DateUtils.nomeGiorno(giorni[giorni.length - 1])} ${DateUtils.formatData(fine)}`
    : giorni.map(g => DateUtils.nomeGiorno(g)).join(', ');

  // Avvisi solo per i casi particolari
  const avvisi = [];
  if (giorni.length > 7) {
    avvisi.push(`<b>Sessione di più settimane.</b> Il file TURNI FERIE riceve tutti i giorni.
      Il foglio SALA contiene una sola settimana: alla pubblicazione ci va la prima;
      quando inizia la seconda premi "📊 Reinvia Turni su Excel" per metterla al suo posto.`);
  }
  if (DateUtils.giornoSettimana(giorni[0]) !== 1) {
    avvisi.push(`<b>La sessione non inizia di lunedì.</b> Excel lavora a settimane intere (lunedì–domenica):
      i giorni della settimana che non sono in nessuna sessione pubblicata vengono segnati "R" (riposo)
      nel file TURNI FERIE, mentre i codici scritti a mano (F, B…) restano.
      I giorni delle altre sessioni già pubblicate restano invariati.`);
  }

  preview.innerHTML = `
    <div class="sess-preview-box">
      <span style="font-size:13px;font-weight:600">
        📅 ${giorni.length} giorno${giorni.length !== 1 ? 'i' : ''}: ${nomi}
      </span>
    </div>
    ${avvisi.map(t => `<div class="sess-info-box">ℹ️ ${t}</div>`).join('')}
  `;

  // Controllo in tempo reale: giorni già presenti in un'altra sessione
  try {
    const sovrapposte = (await DB.getSessioniTra(inizio, fine)).filter(x => x.settimana !== inizio);
    if (seq !== _previewSessioneSeq) return; // nel frattempo le date sono cambiate
    if (sovrapposte.length) {
      errEl.textContent = messaggioSovrapposizione(sovrapposte[0], inizio);
      errEl.classList.add('visible');
    }
  } catch (e) { /* il controllo viene rifatto alla conferma */ }
}

async function confermaCreaSessione() {
  const inizio = document.getElementById('sessInizio')?.value;
  const fine   = document.getElementById('sessFine')?.value;
  const errEl  = document.getElementById('sessError');

  // Calcola domani per validazione
  const domani = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().split('T')[0]; })();

  if (!inizio || !fine) {
    errEl.textContent = 'Seleziona le date.'; errEl.classList.add('visible'); return;
  }
  if (inizio < domani) {
    errEl.textContent = 'La data di inizio deve essere almeno domani.'; errEl.classList.add('visible'); return;
  }
  if (fine < inizio) {
    errEl.textContent = 'La data fine deve essere uguale o successiva all\'inizio.'; errEl.classList.add('visible'); return;
  }
  if (DateUtils.getGiorniSessione(inizio, fine).length > DateUtils.MAX_GIORNI_SESSIONE) {
    errEl.textContent = `Massimo ${DateUtils.MAX_GIORNI_SESSIONE} giorni.`; errEl.classList.add('visible'); return;
  }

  try {
    // Due sessioni non possono avere giorni in comune (la sessione con la
    // stessa data di inizio è gestita sotto: si può sostituire)
    const sovrapposte = (await DB.getSessioniTra(inizio, fine)).filter(x => x.settimana !== inizio);
    if (sovrapposte.length) {
      errEl.textContent = messaggioSovrapposizione(sovrapposte[0], inizio);
      errEl.classList.add('visible');
      return;
    }

    const precedenteRaw = AppState.settimana; // settimana che stavamo visualizzando prima di crearne una nuova
    let nuova;
    try {
      nuova = await DB.createSettimana(inizio, fine);
    } catch (e) {
      if (e.code !== 'SESSIONE_ESISTENTE') throw e;
      // Nel database c'è ancora una sessione con la stessa data di inizio
      // (di solito una sessione eliminata prima della correzione del bug
      // sull'eliminazione, rimasta "nascosta" nel database).
      const esistente = await DB.getSettimana(inizio);
      const range = esistente
        ? DateUtils.rangeSettimana(esistente.settimana, esistente.data_fine)
        : DateUtils.formatData(inizio);
      const ok = confirm(
        `Esiste già una sessione che inizia il ${DateUtils.formatData(inizio)} (${range}).\n\n` +
        'Vuoi sostituirla con questa nuova sessione?\n' +
        'Turni, disponibilità e scambi di quella sessione verranno cancellati.'
      );
      if (!ok) return;
      nuova = await DB.ricreaSettimana(inizio, fine);
    }
    // Se stavamo guardando proprio la sessione sostituita, non va tenuta come "altra"
    const precedente = precedenteRaw && precedenteRaw.settimana !== nuova.settimana ? precedenteRaw : null;
    AppState.settimana = nuova;

    // Se la settimana precedente non è ancora scaduta (resta visibile fino al
    // giorno dopo la sua fine), continua a mostrarla come "corrente" insieme
    // alla nuova sessione appena creata.
    if (precedente) {
      const fineVecchia = precedente.data_fine || precedente.settimana;
      const limite = DateUtils.addGiorni(fineVecchia, 1);
      if (DateUtils.oggi() < limite) {
        AppState.settimanaAltra = precedente;
        AppState.settimanaAltraTipo = 'corrente';
      } else {
        AppState.settimanaAltra = null;
        AppState.settimanaAltraTipo = null;
      }
    } else {
      AppState.settimanaAltra = null;
      AppState.settimanaAltraTipo = null;
    }

    chiudiModali();
    showToast('Sessione creata!', 'success');
    renderManager();
  } catch (err) {
    errEl.textContent = 'Errore: ' + err.message;
    errEl.classList.add('visible');
  }
}

// ===================================
// HELPER: Badge equità turni (6 livelli)
// ===================================
function equityBadge(count) {
  if (count === 0) return `<span class="equity-badge equity-0">🟢 0</span>`;
  if (count === 1) return `<span class="equity-badge equity-1">🟡 1</span>`;
  if (count === 2) return `<span class="equity-badge equity-2">🟠 2</span>`;
  if (count === 3) return `<span class="equity-badge equity-3">🔴 3</span>`;
  if (count === 4) return `<span class="equity-badge equity-4">🟣 4</span>`;
  return `<span class="equity-badge equity-5">⚫ ${count}</span>`;
}

// Re-render solo la lista nel modal (senza riaprirlo)
function _renderListaTurnoModal() {
  if (!_turnoModalData) return;
  const { tutti, equitaCounts, assegnatiIds, sessioneCounts, isWeekendEquita, weeklyDispCounts, altroTurnoIds, altroTurnoLabel, dispStoricoCounts, nSettimanePassate } = _turnoModalData;

  const sorted = isWeekendEquita
    ? [...tutti].sort((a, b) => {
        const diff = (equitaCounts[a.id] || 0) - (equitaCounts[b.id] || 0);
        return _turnoSort === 'desc' ? -diff : diff;
      })
    : [...tutti].sort((a, b) => `${a.cognome} ${a.nome}`.localeCompare(`${b.cognome} ${b.nome}`));

  const listaEl = document.getElementById('disponibiliLista');
  const btnEl   = document.getElementById('turnoSortBtn');
  if (!listaEl) return;

  listaEl.innerHTML = sorted.length
    ? sorted.map(p => {
        const count        = sessioneCounts[p.id] || 0;
        const giaAssegnato = assegnatiIds.has(p.id);
        const nomeEsc      = `${p.nome} ${p.cognome}`.replace(/'/g, "\\'");
        const dispCount    = weeklyDispCounts ? (weeklyDispCounts[p.id] || 0) : 0;
        const sessBadge    = count > 0
          ? `<span class="sess-count-badge" title="Turni già assegnati in questa sessione">📌 ${count}×</span>`
          : '';
        const dispStorico   = dispStoricoCounts ? (dispStoricoCounts[p.id] || 0) : 0;
        const dispStoricoBadge = nSettimanePassate > 0
          ? `<span class="disp-storico-badge" title="Volte disponibile per questo giorno e turno nelle ultime ${nSettimanePassate} settimane">🟩 ${dispStorico}/${nSettimanePassate} disp.</span>`
          : '';
        const giaAltroTurno = altroTurnoIds ? altroTurnoIds.has(p.id) : false;
        const altroTurnoBadge = giaAltroTurno
          ? `<span class="altro-turno-badge" title="Già assegnato a ${altroTurnoLabel.toLowerCase()} lo stesso giorno">(${altroTurnoLabel})</span>`
          : '';
        return `
        <div class="disponibile-item-wrap">
          <div class="disponibile-item" onclick="toggleAssegna('${p.id}')">
            <input type="checkbox" class="checkbox-assegna" id="ass_${p.id}" ${giaAssegnato ? 'checked' : ''}>
            <div class="disponibile-item-info">
              <label for="ass_${p.id}">${p.nome} ${p.cognome} ${altroTurnoBadge}</label>
              <div class="disponibile-badges">
                ${isWeekendEquita ? equityBadge(equitaCounts[p.id] || 0) : ''}
                ${dispStoricoBadge}
                ${sessBadge}
                <span class="avail-count-badge" title="Disponibilità totali questa settimana">📅 ${dispCount} disp.</span>
              </div>
            </div>
          </div>
          <button class="btn-disp-detail" onclick="apriDispCompleta('${p.id}','${nomeEsc}')">📅 Vedi</button>
        </div>
      `;
      }).join('')
    : '<p style="color:var(--text-muted);font-size:14px">Nessuno disponibile.</p>';

  if (btnEl) {
    btnEl.textContent = _turnoSort === 'desc' ? '⬆ Meno turni prima' : '⬇ Più turni prima';
  }

  _updateTurnoCounter();
}

function toggleTurnoSort() {
  _turnoSort = _turnoSort === 'desc' ? 'asc' : 'desc';
  _renderListaTurnoModal();
}

// ===================================
// MODAL ASSEGNAZIONE TURNO — gateway con richiesta numero previsto
// ===================================
async function openTurnoModal(giorno, turno) {
  const settimana = AppState.settimana;

  if (settimana.stato === 'in_revisione' && AppState.profile?.ruolo !== 'super_admin') {
    showToast('Turni inviati al Super Admin: non sono più modificabili.', 'info');
    return;
  }

  const emoji   = turno === 'mattina' ? '☀️' : '🌙';
  const dataStr = DateUtils.getDataGiorno(settimana.settimana, giorno)
                    .toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });

  // Leggi la configurazione dal DB
  const config = await DB.getTurnoConfig(settimana.settimana, giorno, turno);

  if (config === null) {
    // Prima volta: mostra il dialogo obbligatorio per impostare il numero
    _showSetRequiredDialog(giorno, turno, dataStr, emoji);
  } else {
    // Configurazione già presente: apri direttamente il modal
    await _openTurnoModalFull(giorno, turno, config.camerieri_richiesti);
  }
}

// Dialog obbligatorio "quanti camerieri servono?"
function _showSetRequiredDialog(giorno, turno, dataStr, emoji) {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalSetRequired';
  overlay.dataset.giorno = giorno;
  overlay.dataset.turno  = turno;
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>${emoji} ${DateUtils.nomeGiorno(giorno)} ${dataStr} – ${turno === 'mattina' ? 'Mattina' : 'Sera'}</h3>
        <p>Prima di iniziare, quanti camerieri servono per questo turno?</p>
      </div>
      <div class="modal-body" style="display:flex;flex-direction:column;align-items:center;gap:16px;padding:28px 20px">
        <input type="number" id="req-count-input" min="1" max="99" placeholder="es. 4"
          class="req-count-big-input"
          oninput="this.classList.remove('input-error')">
        <p style="font-size:13px;color:var(--text-muted);text-align:center;max-width:260px">
          Inserisci il numero di camerieri necessari.<br>Potrai modificarlo in seguito direttamente dal turno.
        </p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" style="flex:1" onclick="document.getElementById('modalSetRequired')?.remove()">Annulla</button>
        <button class="btn btn-primary" style="flex:2" onclick="_confirmSetRequired()">✅ Conferma e apri</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  setTimeout(() => document.getElementById('req-count-input')?.focus(), 120);
}

async function _confirmSetRequired() {
  const overlay = document.getElementById('modalSetRequired');
  if (!overlay) return;
  const giorno = parseInt(overlay.dataset.giorno);
  const turno  = overlay.dataset.turno;
  const input  = document.getElementById('req-count-input');
  const val    = parseInt(input?.value || '0', 10);
  if (!val || val < 1) {
    input?.classList.add('input-error');
    input?.focus();
    showToast('Inserisci almeno 1 cameriere.', 'info');
    return;
  }
  try {
    await DB.setTurnoConfig(AppState.settimana.settimana, giorno, turno, val);
    overlay.remove();
    await _openTurnoModalFull(giorno, turno, val);
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

// Il vero modal di assegnazione turno
async function _openTurnoModalFull(giorno, turno, requiredCount) {
  const settimana = AppState.settimana;

  // Il conteggio di equità si applica solo ai giorni di punta: ven (5), sab (6), dom (7)
  const isWeekendEquita = [5, 6, 7].includes(DateUtils.giornoSettimana(giorno));

  const [disponibilita, turniAssegnati, profiles, ultime5] = await Promise.all([
    DB.getDisponibilita(settimana.settimana),
    DB.getTurni(settimana.settimana),
    DB.getAllProfiles(),
    DB.getUltime5Settimane()
  ]);

  const settimanePassate = ultime5.filter(s => s !== settimana.settimana).slice(0, 5);
  const [equitaCounts, dispStoricoCounts] = await Promise.all([
    isWeekendEquita ? DB.getEquitaCounts(giorno, turno, settimanePassate) : Promise.resolve({}),
    // Storico disponibilità: per TUTTI i giorni, quante volte ognuno si è reso
    // disponibile per questo giorno+turno nelle ultime settimane
    DB.getDispStoricoCounts(giorno, turno, settimanePassate)
  ]);
  const nSettimanePassate = settimanePassate.length;

  const dispIds      = new Set(disponibilita.filter(d => d.giorno === giorno && d.turno === turno && d.disponibile).map(d => d.user_id));
  const assegnatiIds = new Set(turniAssegnati.filter(t => t.giorno === giorno && t.turno === turno).map(t => t.user_id));
  const tutti        = profiles.filter(p => dispIds.has(p.id) || assegnatiIds.has(p.id));

  const sessioneCounts = {};
  turniAssegnati.forEach(t => {
    if (t.giorno === giorno && t.turno === turno) return;
    sessioneCounts[t.user_id] = (sessioneCounts[t.user_id] || 0) + 1;
  });

  const weeklyDispCounts = {};
  disponibilita.filter(d => d.disponibile).forEach(d => {
    weeklyDispCounts[d.user_id] = (weeklyDispCounts[d.user_id] || 0) + 1;
  });

  // Chi è già stato assegnato all'altro turno (mattina/sera) lo stesso giorno,
  // utile per segnalarlo quando si assegna l'altro (es. già a pranzo mentre si fa la sera, e viceversa)
  const altroTurno      = turno === 'mattina' ? 'sera' : 'mattina';
  const altroTurnoLabel = turno === 'mattina' ? 'Cena' : 'Pranzo';
  const altroTurnoIds   = new Set(turniAssegnati.filter(t => t.giorno === giorno && t.turno === altroTurno).map(t => t.user_id));

  const profilesMap = {};
  profiles.forEach(p => { profilesMap[p.id] = p; });

  const giorniAttivi = DateUtils.getGiorniSessione(settimana.settimana, settimana.data_fine || settimana.settimana);

  _turnoModalData = {
    tutti, equitaCounts, assegnatiIds, sessioneCounts, isWeekendEquita,
    dispStoricoCounts, nSettimanePassate,
    weeklyDispCounts, profilesMap, giorniAttivi, altroTurnoIds, altroTurnoLabel,
    dispSettimana: disponibilita, turniSettimana: turniAssegnati,
    currentGiorno: giorno, currentTurno: turno,
    settimanaKey: settimana.settimana, requiredCount
  };

  const emoji   = turno === 'mattina' ? '☀️' : '🌙';
  const dataStr = DateUtils.getDataGiorno(settimana.settimana, giorno)
                    .toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });

  const legendaEquitaHtml = isWeekendEquita ? `
    <div class="equity-legend">
      <span class="equity-legend-title">Badge Equità — ultime ${settimanePassate.length} settimane</span>
      <div class="equity-legend-items">
        <span><span class="equity-badge equity-0">🟢 0</span> Mai</span>
        <span><span class="equity-badge equity-1">🟡 1</span> Una volta</span>
        <span><span class="equity-badge equity-2">🟠 2</span> Due volte</span>
        <span><span class="equity-badge equity-3">🔴 3</span> Tre volte</span>
        <span><span class="equity-badge equity-4">🟣 4</span> Quattro volte</span>
        <span><span class="equity-badge equity-5">⚫ 5</span> Cinque su cinque</span>
      </div>
    </div>
  ` : '';

  const sortLabel = _turnoSort === 'desc' ? '⬆ Meno turni prima' : '⬇ Più turni prima';

  const counterCls = requiredCount > 0
    ? (assegnatiIds.size >= requiredCount ? 'counter-ok' : 'counter-progress')
    : '';
  const counterTxt = requiredCount > 0
    ? `${assegnatiIds.size} / ${requiredCount}`
    : `${assegnatiIds.size} assegnati`;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalTurno';
  overlay.innerHTML = `
    <div class="modal-sheet modal-sheet-tall">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
          <div style="flex:1;min-width:0">
            <h3>${emoji} ${DateUtils.nomeGiorno(giorno)} ${dataStr} – ${turno === 'mattina' ? 'Mattina' : 'Sera'}</h3>
            <p style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span>${dispIds.size} disponibili</span>
              <span id="turnoCounter" class="turno-counter ${counterCls}">${counterTxt}</span>
            </p>
            <div class="previsti-row">
              <span>Previsti: <strong id="previsti-display">${requiredCount || '–'}</strong></span>
              <button class="btn btn-secondary btn-sm" onclick="apriModificaNumero()">✏️ Modifica</button>
              <button class="btn btn-secondary btn-sm" onclick="apriDettaglioAssegnati()">👥 Chi c'è</button>
            </div>
          </div>
          ${isWeekendEquita ? `<button id="turnoSortBtn" class="btn btn-secondary btn-sm" style="flex-shrink:0;white-space:nowrap"
            onclick="toggleTurnoSort()">${sortLabel}</button>` : ''}
        </div>
      </div>
      <div class="modal-body">
        <div class="disp-legenda-turno">
          <span class="dlt-item dlt-available">🟢 Disponibile</span>
          <span class="dlt-item dlt-assigned">🔴 Già inserita</span>
          <span class="dlt-item dlt-none">⚪ Non disponibile</span>
        </div>
        ${legendaEquitaHtml}
        ${nSettimanePassate > 0 ? `
          <div class="disp-storico-legend">
            <span class="disp-storico-badge">🟩 N/${nSettimanePassate}</span>
            Volte che la persona si è resa disponibile per questo giorno e turno nelle ultime ${nSettimanePassate} settimane.
            Tocca <strong>📅 Vedi</strong> per lo storico completo.
          </div>` : ''}
        <div class="disponibili-list" id="disponibiliLista"></div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" style="flex:1" onclick="chiudiModali()">Annulla</button>
        <button class="btn btn-primary" style="flex:2" onclick="salvaTurniModal(${giorno},'${turno}')">💾 Salva</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) chiudiModali(); });
  document.body.appendChild(overlay);

  _renderListaTurnoModal();
}

function toggleAssegna(userId) {
  const cb = document.getElementById(`ass_${userId}`);
  if (cb) cb.checked = !cb.checked;
  _updateTurnoCounter();
}

function chiudiModali() {
  document.getElementById('modalTurno')?.remove();
  document.getElementById('modalSessione')?.remove();
  document.getElementById('modalDispCompleta')?.remove();
  document.getElementById('modalDettaglio')?.remove();
  document.getElementById('modalAnteprima')?.remove();
  document.getElementById('modalModificaNumero')?.remove();
  document.getElementById('modalSetRequired')?.remove();
}

// Alias usato da storico e altri file
function closeModal() { chiudiModali(); }

async function salvaTurniModal(giorno, turno) {
  const settimana = AppState.settimana;

  const selezionati = Array.from(document.querySelectorAll('.checkbox-assegna'))
    .filter(cb => cb.checked)
    .map(cb => ({ user_id: cb.id.replace('ass_', ''), settimana: settimana.settimana, giorno, turno }));

  // Controllo sovrannumero rispetto ai previsti
  const req = _turnoModalData?.requiredCount || 0;
  if (req > 0 && selezionati.length > req) {
    const extra = selezionati.length - req;
    const ok = confirm(
      `⚠️ Stai inserendo ${extra} camerier${extra === 1 ? 'e' : 'i'} in più rispetto ai ${req} previsti.\nVuoi aggiunger${extra === 1 ? 'lo' : 'li'} comunque?`
    );
    if (!ok) return;
  }

  try {
    await DB.deleteTurni(settimana.settimana, giorno, turno);
    if (selezionati.length > 0) await DB.upsertTurni(selezionati);
    chiudiModali();
    showToast('Turno salvato!', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

// ===================================
// I MIEI TURNI — vista manager (come cameriere pubblicata)
// ===================================
async function renderManagerMieiTurni(tabBar) {
  const settimana = AppState.settimana;
  const userId    = AppState.user.id;

  if (!settimana) {
    document.getElementById('pageContent').innerHTML = tabBar + renderEmpty('📅', 'Nessuna sessione attiva', 'Crea una sessione dalla scheda Turni.');
    return;
  }

  const [tuttiTurni, mieiTurni] = await Promise.all([
    DB.getTurni(settimana.settimana),
    DB.getTurniUtente(userId, settimana.settimana)
  ]);

  const count = mieiTurni.length;
  const statoCorrente = settimana.stato;

  const avvisoHtml = (statoCorrente === 'in_elaborazione' || statoCorrente === 'in_revisione')
    ? `<div class="alert-banner alert-warning">⏳ Turni ancora in lavorazione — il quadro potrebbe cambiare</div>`
    : '';

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <div class="settimana-banner">
      <div class="settimana-banner-info">
        <h3>${DateUtils.rangeSettimana(settimana.settimana, settimana.data_fine)}</h3>
        <p>I turni in cui sei inserito</p>
      </div>
      <span class="stato-badge stato-${settimana.stato}">${statoLabel(settimana.stato)}</span>
    </div>
    ${renderMultiSettimanaBar()}
    ${avvisoHtml}

    <div class="collapsible-section">
      <div class="collapsible-header" onclick="toggleSection('mgr_miei_turni')">
        <div class="collapsible-header-left">
          <span class="collapsible-icon-wrap">🗓️</span>
          <div>
            <span class="collapsible-title">I miei turni</span>
            <span class="collapsible-sub">${count} turno${count !== 1 ? 'i' : ''} assegnato${count !== 1 ? 'i' : ''}</span>
          </div>
        </div>
        <span class="collapsible-toggle" id="mgr_miei_turni_icon">▲</span>
      </div>
      <div id="mgr_miei_turni" class="collapsible-body">
        ${buildMieiTurniContent(mieiTurni, settimana.settimana)}
      </div>
    </div>

    <div class="collapsible-section">
      <div class="collapsible-header" onclick="toggleSection('mgr_tutti_turni')">
        <div class="collapsible-header-left">
          <span class="collapsible-icon-wrap">👥</span>
          <div>
            <span class="collapsible-title">Turni della settimana</span>
            <span class="collapsible-sub">Tocca per vedere chi lavora</span>
          </div>
        </div>
        <span class="collapsible-toggle" id="mgr_tutti_turni_icon">▼</span>
      </div>
      <div id="mgr_tutti_turni" class="collapsible-body" style="display:none">
        ${buildTuttiTurniContent(tuttiTurni, settimana.settimana)}
      </div>
    </div>
  `;
}

// ===================================
// DASHBOARD DISPONIBILITÀ
// ===================================
async function renderManagerDisponibilita(tabBar) {
  const settimana = AppState.settimana;
  if (!settimana) {
    document.getElementById('pageContent').innerHTML = tabBar + renderEmpty('📅', 'Nessuna sessione attiva', 'Crea una sessione dalla scheda Turni.');
    return;
  }

  const [profiles, disponibilita] = await Promise.all([
    DB.getAllProfiles(),
    DB.getDisponibilita(settimana.settimana)
  ]);

  const hannoInviato = new Set(disponibilita.filter(d => d.disponibile).map(d => d.user_id));
  const totale  = profiles.length;
  const inviati = profiles.filter(p => hannoInviato.has(p.id)).length;
  const perc    = totale > 0 ? Math.round((inviati / totale) * 100) : 0;

  const managers  = profiles.filter(p => p.ruolo !== 'cameriere');
  const camerieri = profiles.filter(p => p.ruolo === 'cameriere');

  const renderGruppo = (grp, titolo) => !grp.length ? '' : `
    <div class="recap-list" style="margin-bottom:12px">
      <div class="recap-group-title">${titolo}</div>
      ${grp.map(p => {
        const haInviato = hannoInviato.has(p.id);
        const nomeEsc = `${p.nome} ${p.cognome}`.replace(/'/g, "\\'");
        return `
        <div class="recap-item">
          <div class="recap-icon ${haInviato ? 'icon-ok' : 'icon-no'}">${haInviato ? '✓' : '✗'}</div>
          <span class="recap-name" style="flex:1">${p.nome} ${p.cognome}</span>
          ${haInviato ? `<button class="btn btn-secondary btn-sm" onclick="openDispModalStandalone('${p.id}','${nomeEsc}')">📅 Vedi</button>` : ''}
        </div>
      `}).join('')}
    </div>
  `;

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <div class="settimana-banner">
      <div class="settimana-banner-info">
        <h3>${DateUtils.rangeSettimana(settimana.settimana, settimana.data_fine)}</h3>
        <p>Riepilogo disponibilità</p>
      </div>
      <span class="stato-badge stato-${settimana.stato}">${statoLabel(settimana.stato)}</span>
    </div>
    ${renderMultiSettimanaBar()}
    <div class="recap-section">
      <h2>Disponibilità ricevute</h2>
      <div class="recap-progress">
        <div style="display:flex;justify-content:space-between;align-items:baseline">
          <span style="font-size:28px;font-weight:800">${inviati}</span>
          <span style="font-size:14px;color:var(--text-muted)">su ${totale} persone</span>
        </div>
        <div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:${perc}%"></div></div>
        <p style="font-size:13px;color:var(--text-muted)">${perc}% del team ha inviato</p>
      </div>
      ${renderGruppo(managers, 'Manager')}
      ${renderGruppo(camerieri, 'Camerieri')}
    </div>
    ${settimana.stato === 'aperta' ? `<div class="action-section">
      <button class="btn btn-warning btn-full" onclick="cambiaStato('in_elaborazione')">🔒 Inizia Creazione Turni</button>
    </div>` : ''}
  `;
}

// ===================================
// LA MIA DISPONIBILITÀ (Manager)
// ===================================
async function renderManagerMiaDisponibilita(tabBar) {
  const settimana = AppState.settimana;
  const userId    = AppState.user.id;

  if (!settimana) {
    document.getElementById('pageContent').innerHTML = tabBar + renderEmpty('📅', 'Nessuna sessione attiva');
    return;
  }

  const readonly     = settimana.stato !== 'aperta';
  const giorniAttivi = DateUtils.getGiorniSessione(settimana.settimana, settimana.data_fine || settimana.settimana);
  const dispList     = await DB.getDisponibilitaUtente(userId, settimana.settimana);

  const dispMap = {};
  dispList.forEach(d => { dispMap[`${d.giorno}-${d.turno}`] = d.disponibile; });

  const righe = giorniAttivi.map(g => `
    <div class="disp-row">
      <span class="disp-row-day">${DateUtils.nomeGiorno(g)} <small style="color:var(--text-muted);font-weight:400">${DateUtils.dataBreve(settimana.settimana, g)}</small></span>
      <div class="disp-cell">
        <input type="checkbox" class="checkbox-turno" data-giorno="${g}" data-turno="mattina"
          ${dispMap[`${g}-mattina`] ? 'checked' : ''} ${readonly ? 'disabled' : ''}>
      </div>
      <div class="disp-cell">
        <input type="checkbox" class="checkbox-turno" data-giorno="${g}" data-turno="sera"
          ${dispMap[`${g}-sera`] ? 'checked' : ''} ${readonly ? 'disabled' : ''}>
      </div>
    </div>
  `).join('');

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <div class="settimana-banner">
      <div class="settimana-banner-info">
        <h3>${DateUtils.rangeSettimana(settimana.settimana, settimana.data_fine)}</h3>
        <p>La mia disponibilità</p>
      </div>
      <span class="stato-badge stato-${settimana.stato}">${statoLabel(settimana.stato)}</span>
    </div>
    ${renderMultiSettimanaBar()}
    ${readonly ? `<div class="alert-banner alert-warning">⚠️ Disponibilità bloccate — ${statoLabel(settimana.stato)}</div>` : ''}
    <div class="disponibilita-grid">
      <div class="disp-header"><span>Giorno</span><span>Mattina</span><span>Sera</span></div>
      ${righe}
    </div>
    ${!readonly ? `<div style="margin-top:16px">
      <button class="btn btn-primary btn-full" onclick="salvaDisponibilita()" id="btnSalva">
        <span class="btn-text">💾 Salva Disponibilità</span>
        <span class="btn-spinner hidden">⏳</span>
      </button>
    </div>` : ''}
  `;
}

// ===================================
// SCAMBI TURNO — Approvazioni Manager
// ===================================
async function renderManagerScambi(tabBar) {
  const settimana = AppState.settimana;
  if (!settimana) {
    document.getElementById('pageContent').innerHTML = tabBar + renderEmpty('🔄', 'Nessuna sessione attiva');
    return;
  }

  const richieste = await DB.getRichiesteAccettate(settimana.settimana);

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <h2 class="section-title">Scambi da approvare</h2>
    <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">
      Scambi accettati da entrambe le parti — richiede il tuo ok finale.
    </p>
    ${richieste.length
      ? richieste.map(r => renderScambioCardManager(r)).join('')
      : renderEmpty('✅', 'Nessuno scambio da approvare')
    }
  `;
}

function renderScambioCardManager(r) {
  const emoji    = r.tipo === 'cessione' ? '➡️' : '🔄';
  const tipoLabel = r.tipo === 'cessione' ? 'Cessione turno' : 'Scambio 1×1';
  const dataC    = DateUtils.getDataGiorno(r.settimana, r.giorno_cedente)
                     .toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' });
  const turnoC   = r.turno_cedente === 'mattina' ? '☀️ Mattina' : '🌙 Sera';

  let dettaglio = `<b>${r.cedente?.nome} ${r.cedente?.cognome}</b> cede
    <b>${dataC} ${turnoC}</b> a
    <b>${r.ricevente?.nome} ${r.ricevente?.cognome}</b>`;

  if (r.tipo === 'scambio_1x1' && r.giorno_ricevente) {
    const dataR = DateUtils.getDataGiorno(r.settimana, r.giorno_ricevente)
                    .toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: '2-digit' });
    const turnoR = r.turno_ricevente === 'mattina' ? '☀️ Mattina' : '🌙 Sera';
    dettaglio += `<br>In cambio: <b>${dataR} ${turnoR}</b>`;
  }

  return `
    <div class="turno-card" style="margin-bottom:12px">
      <div class="turno-card-header">
        <h4>${emoji} ${tipoLabel}</h4>
      </div>
      <div style="padding:14px 18px">
        <p style="font-size:14px;line-height:1.7;margin-bottom:14px">${dettaglio}</p>
        <div style="display:flex;gap:10px">
          <button class="btn btn-success" style="flex:1" onclick="approvaScambio('${r.id}')">✅ Approva</button>
          <button class="btn btn-danger"  style="flex:1" onclick="rifiutaScambioManager('${r.id}')">❌ Rifiuta</button>
        </div>
      </div>
    </div>
  `;
}

async function approvaScambio(id) {
  try {
    const { data: r, error } = await sb.from('richieste_scambio').select('*').eq('id', id).single();
    if (error) throw error;

    await DB.updateRichiestaScambio(id, { stato: 'approvata' });
    await eseguiScambioDB(r);

    showToast('Scambio approvato e applicato!', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

async function rifiutaScambioManager(id) {
  if (!confirm('Rifiutare questo scambio?')) return;
  try {
    await DB.updateRichiestaScambio(id, { stato: 'respinta' });
    showToast('Scambio rifiutato.', 'info');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

async function eseguiScambioDB(r) {
  const settimana = r.settimana;
  if (r.tipo === 'cessione') {
    await DB.deleteTurni(settimana, r.giorno_cedente, r.turno_cedente);
    await DB.upsertTurni([{ user_id: r.user_ricevente, settimana, giorno: r.giorno_cedente, turno: r.turno_cedente }]);
  } else if (r.tipo === 'scambio_1x1' && r.giorno_ricevente) {
    await DB.deleteTurni(settimana, r.giorno_cedente, r.turno_cedente);
    await DB.deleteTurni(settimana, r.giorno_ricevente, r.turno_ricevente);
    await DB.upsertTurni([
      { user_id: r.user_ricevente, settimana, giorno: r.giorno_cedente,  turno: r.turno_cedente },
      { user_id: r.user_cedente,   settimana, giorno: r.giorno_ricevente, turno: r.turno_ricevente }
    ]);
  }
}

// ===================================
// GESTIONE UTENTI — super_admin vede tutti ed elimina tutti,
// manager_turni vede tutti ma elimina solo i camerieri
// ===================================
async function renderManagerUtenti(tabBar) {
  const profiles    = await DB.getAllProfiles();
  const ruoloMio    = AppState.profile?.ruolo;
  const isSuperAdmin = ruoloMio === 'super_admin';

  const ruoloLabel = r => ({
    super_admin:   '👑 Super Admin',
    manager_turni: '📋 Responsabile Turni',
    cameriere:     '🤵 Cameriere'
  }[r] || r);

  const righe = profiles.map(p => {
    const isSelf       = p.id === AppState.user.id;
    const puoEliminare = !isSelf && (isSuperAdmin || (ruoloMio === 'manager_turni' && p.ruolo === 'cameriere'));
    const nomeSicuro   = `${p.nome || ''} ${p.cognome || ''}`.trim().replace(/'/g, "\\'");

    return `
      <div class="recap-item">
        <div class="recap-icon icon-ok">${(p.nome || '?').charAt(0).toUpperCase()}</div>
        <div style="flex:1">
          <span class="recap-name">${p.nome} ${p.cognome}</span>
          <div style="font-size:12px;color:var(--text-muted)">${ruoloLabel(p.ruolo)}${isSelf ? ' · Tu' : ''}</div>
        </div>
        ${puoEliminare ? `<button class="btn btn-danger btn-sm" onclick="eliminaUtente('${p.id}','${nomeSicuro}')">🗑️ Elimina</button>` : ''}
      </div>
    `;
  }).join('');

  document.getElementById('pageContent').innerHTML = `
    ${tabBar}
    <h2 class="section-title">Utenti</h2>
    <p style="font-size:13px;color:var(--text-muted);margin-bottom:16px">
      ${isSuperAdmin ? 'Puoi eliminare qualsiasi utente.' : 'Puoi eliminare solo i camerieri.'}
    </p>
    <div class="recap-list">
      ${righe || '<p style="padding:16px;color:var(--text-muted)">Nessun utente.</p>'}
    </div>
  `;
}

async function eliminaUtente(userId, nomeCompleto) {
  const ok = confirm(
    `Sei sicuro di voler eliminare l'utente ${nomeCompleto}?\n\n` +
    'Non potrà più accedere all\'app e sarà rimosso da tutte le liste.'
  );
  if (!ok) return;

  try {
    await DB.disattivaProfilo(userId);
    showToast('Utente eliminato.', 'success');
    renderManager();
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

// ===================================
// GESTIONE NUMERO PREVISTO CAMERIERI PER TURNO
// ===================================
function apriModificaNumero() {
  if (!_turnoModalData) return;
  const { currentGiorno, currentTurno, requiredCount } = _turnoModalData;
  const emoji = currentTurno === 'mattina' ? '☀️' : '🌙';

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalModificaNumero';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>✏️ Modifica numero camerieri</h3>
        <p>${emoji} ${DateUtils.nomeGiorno(currentGiorno)} ${AppState.settimana ? DateUtils.dataBreve(AppState.settimana.settimana, currentGiorno) : ''} – ${currentTurno === 'mattina' ? 'Mattina' : 'Sera'}</p>
      </div>
      <div class="modal-body" style="display:flex;flex-direction:column;align-items:center;gap:16px;padding:28px 20px">
        <input type="number" id="req-count-modifica" value="${requiredCount || ''}" min="0" max="99"
          placeholder="es. 4" class="req-count-big-input">
        <p style="font-size:12px;color:var(--text-muted);text-align:center">0 = nessun limite specifico</p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" style="flex:1" onclick="document.getElementById('modalModificaNumero')?.remove()">Annulla</button>
        <button class="btn btn-primary" style="flex:2" onclick="_salvaModificaNumero()">\u2705 Aggiorna</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  setTimeout(() => document.getElementById('req-count-modifica')?.focus(), 120);
}

async function _salvaModificaNumero() {
  const input = document.getElementById('req-count-modifica');
  const val = Math.max(0, parseInt(input?.value || '0', 10) || 0);
  const { settimanaKey, currentGiorno, currentTurno } = _turnoModalData;
  try {
    await DB.setTurnoConfig(settimanaKey, currentGiorno, currentTurno, val);
    _turnoModalData.requiredCount = val;
    document.getElementById('modalModificaNumero')?.remove();
    const displayEl = document.getElementById('previsti-display');
    if (displayEl) displayEl.textContent = val || '–';
    _updateTurnoCounter();
    showToast('Numero aggiornato!', 'success');
  } catch (err) {
    showToast('Errore: ' + err.message, 'error');
  }
}

function _updateTurnoCounter() {
  if (!_turnoModalData) return;
  const checked = document.querySelectorAll('.checkbox-assegna:checked').length;
  const el = document.getElementById('turnoCounter');
  if (!el) return;
  const req = _turnoModalData.requiredCount || 0;
  if (req > 0) {
    el.textContent = `${checked} / ${req}`;
    el.className = checked > req ? 'turno-counter counter-over'
                 : checked >= req ? 'turno-counter counter-ok'
                 : 'turno-counter counter-progress';
  } else {
    el.textContent = `${checked} assegnati`;
    el.className = 'turno-counter';
  }
}

function apriDettaglioAssegnati() {
  if (!_turnoModalData) return;
  const { tutti, profilesMap } = _turnoModalData;
  const checked = Array.from(document.querySelectorAll('.checkbox-assegna:checked'))
    .map(cb => cb.id.replace('ass_', ''));

  const nomi = checked.map(id => {
    const p = profilesMap[id] || tutti.find(u => u.id === id);
    return p ? `${p.nome} ${p.cognome}` : id;
  });

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalDettaglio';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>👥 Camerieri assegnati (${nomi.length})</h3>
      </div>
      <div class="modal-body">
        ${nomi.length
          ? nomi.map(n => `<div class="recap-item"><div class="recap-icon icon-ok">✓</div><span class="recap-name">${n}</span></div>`).join('')
          : '<p style="color:var(--text-muted)">Nessuno ancora selezionato.</p>'}
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary btn-full" onclick="document.getElementById('modalDettaglio')?.remove()">Chiudi</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}

// ===================================
// DISPONIBILITÀ COMPLETA SETTIMANALE — modal per singola persona
// ===================================
function apriDispCompleta(userId, nomeCompleto) {
  if (!_turnoModalData) return;
  const { giorniAttivi, dispSettimana, turniSettimana, currentGiorno, currentTurno } = _turnoModalData;
  openDisponibilitaCompletaModal(userId, nomeCompleto, {
    giorniAttivi, dispSettimana, turniSettimana, currentGiorno, currentTurno
  });
}

async function openDispModalStandalone(userId, nomeCompleto) {
  const settimana = AppState.settimana;
  if (!settimana) return;
  const giorniAttivi = DateUtils.getGiorniSessione(settimana.settimana, settimana.data_fine || settimana.settimana);
  const [dispSettimana, turniSettimana] = await Promise.all([
    DB.getDisponibilita(settimana.settimana),
    DB.getTurni(settimana.settimana)
  ]);
  openDisponibilitaCompletaModal(userId, nomeCompleto, {
    giorniAttivi, dispSettimana, turniSettimana, currentGiorno: null, currentTurno: null
  });
}

function openDisponibilitaCompletaModal(userId, nomeCompleto, ctx) {
  const { giorniAttivi, dispSettimana, turniSettimana, currentGiorno, currentTurno } = ctx;

  const userDisp = new Set();
  dispSettimana.filter(d => d.user_id === userId && d.disponibile).forEach(d => {
    userDisp.add(`${d.giorno}-${d.turno}`);
  });

  const userAssigned = {};
  turniSettimana.filter(t => t.user_id === userId).forEach(t => {
    if (t.giorno === currentGiorno && t.turno === currentTurno) return;
    userAssigned[`${t.giorno}-${t.turno}`] = `${DateUtils.nomeGiorno(t.giorno)} ${AppState.settimana ? DateUtils.dataBreve(AppState.settimana.settimana, t.giorno) : ''} ${t.turno === 'mattina' ? 'mattina' : 'sera'}`;
  });

  const renderSlot = (g, turno) => {
    const k = `${g}-${turno}`;
    const isCurrent  = g === currentGiorno && turno === currentTurno;
    const isAssigned = userAssigned[k];
    const isAvailable = userDisp.has(k);
    const emoji = turno === 'mattina' ? '☀️' : '🌙';
    const label = turno === 'mattina' ? 'Mattina' : 'Sera';

    if (isCurrent) {
      return `<div class="disp-slot slot-current">${emoji} ${label}<br><small>✨ Turno corrente</small></div>`;
    } else if (isAssigned) {
      return `<div class="disp-slot slot-assigned">${emoji} ${label}<br><small>Già inserita – ${isAssigned}</small></div>`;
    } else if (isAvailable) {
      return `<div class="disp-slot slot-available">${emoji} ${label}<br><small>Disponibile</small></div>`;
    } else {
      return `<div class="disp-slot slot-unavailable">${emoji} ${label}<br><small>Non disponibile</small></div>`;
    }
  };

  const rows = giorniAttivi.map(g => `
    <div class="disp-week-row">
      <span class="disp-week-day">${DateUtils.nomeGiorno(g)} ${AppState.settimana ? DateUtils.dataBreve(AppState.settimana.settimana, g) : ''}</span>
      <div class="disp-slots">
        ${renderSlot(g, 'mattina')}
        ${renderSlot(g, 'sera')}
      </div>
    </div>
  `).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalDispCompleta';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal-sheet modal-sheet-tall">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>📅 ${nomeCompleto}</h3>
        <p>Disponibilità settimanale completa</p>
      </div>
      <div class="modal-body">
        <div class="disp-legenda">
          <span class="disp-legend-item slot-available">🟢 Disponibile</span>
          <span class="disp-legend-item slot-assigned">🔴 Già inserita</span>
          <span class="disp-legend-item slot-unavailable">⚪ Non disponibile</span>
          ${currentGiorno !== null ? '<span class="disp-legend-item slot-current">✨ Turno corrente</span>' : ''}
        </div>
        <div class="disp-week-grid">${rows}</div>
        <h4 class="disp-storico-title">📜 Storico disponibilità — ultime settimane</h4>
        <div id="dispStoricoPersona">${renderLoading('Caricamento storico...')}</div>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary btn-full" onclick="document.getElementById('modalDispCompleta')?.remove()">Chiudi</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
  caricaStoricoDispPersona(userId);
}

// Riempie la sezione "Storico disponibilità" nella modale della persona
async function caricaStoricoDispPersona(userId) {
  const el = () => document.getElementById('dispStoricoPersona');
  try {
    const [disponibilita, settimane] = await Promise.all([
      DB.getStoricaDisponibilita(userId),
      DB.getSettimaneStorico()
    ]);
    const corrente = AppState.settimana?.settimana;
    const ultime = settimane.filter(s => s.settimana !== corrente).slice(0, 5);
    if (!el()) return; // modale chiusa nel frattempo
    el().innerHTML = ultime.length
      ? renderStoricoSettimaneList(ultime, disponibilita, 'disponibilita')
      : '<p style="color:var(--text-muted);font-size:13px">Nessuna settimana precedente pubblicata.</p>';
  } catch (err) {
    if (el()) el().innerHTML = `<p style="color:var(--error);font-size:13px">Errore: ${err.message}</p>`;
  }
}

// ===================================
// ANTEPRIMA SETTIMANA — vista completa giorno per giorno / turno per turno
// (lunedì mattina, lunedì sera, martedì mattina, ...) con possibilità di
// modificare direttamente ogni turno prima dell'invio al Super Admin.
// ===================================
async function openAnteprima() {
  const settimana = AppState.settimana;
  if (!settimana) { showToast('Nessuna sessione attiva.', 'info'); return; }

  const [turni, configs, disponibilita] = await Promise.all([
    DB.getTurni(settimana.settimana),
    DB.getAllTurniConfig(settimana.settimana),
    DB.getDisponibilita(settimana.settimana)
  ]);

  const giorniAttivi = DateUtils.getGiorniSessione(settimana.settimana, settimana.data_fine || settimana.settimana);

  // Cache usata dai dialog di dettaglio persona (turni assegnati / disponibilità date)
  _anteprimaData = { settimanaKey: settimana.settimana, giorniAttivi, turni, disponibilita };

  // Conteggi per persona: quanti turni assegnati e quante disponibilità date questa settimana
  const turniPerUser = {};
  turni.forEach(t => { turniPerUser[t.user_id] = (turniPerUser[t.user_id] || 0) + 1; });
  const dispPerUser = {};
  disponibilita.forEach(d => { if (d.disponibile) dispPerUser[d.user_id] = (dispPerUser[d.user_id] || 0) + 1; });

  const turniMap = {};
  turni.forEach(t => {
    const k = `${t.giorno}-${t.turno}`;
    if (!turniMap[k]) turniMap[k] = [];
    turniMap[k].push(t);
  });

  const configMap = {};
  configs.forEach(c => { configMap[`${c.giorno}-${c.turno}`] = c.camerieri_richiesti; });

  // Modificabile solo se non è "in_revisione" (a meno che non sia il super admin)
  const editabile = !(settimana.stato === 'in_revisione' && AppState.profile?.ruolo !== 'super_admin');

  const dayGroups = giorniAttivi.map(g => {
    const dataStr    = DateUtils.getDataGiorno(settimana.settimana, g)
                          .toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
    // Confronto per nome (non per account) così evidenzia il doppio turno anche tra profili diversi
    const mattinaKeys = new Set((turniMap[`${g}-mattina`] || []).map(t => personKey(t.profiles)));
    const seraKeys     = new Set((turniMap[`${g}-sera`]    || []).map(t => personKey(t.profiles)));
    const doppiKeys    = new Set([...mattinaKeys].filter(k => seraKeys.has(k)));

    const renderSlot = turno => {
      const k      = `${g}-${turno}`;
      const membri = (turniMap[k] || []).slice()
        .sort((a, b) => `${a.profiles?.nome}`.localeCompare(`${b.profiles?.nome}`));
      const req    = configMap[k] || 0;
      const emoji  = turno === 'mattina' ? '☀️' : '🌙';
      const cls = req > 0
        ? (membri.length >= req ? 'indicator-ok' : (membri.length > 0 ? 'indicator-warn' : 'indicator-empty'))
        : (membri.length > 0 ? 'indicator-ok' : 'indicator-empty');
      const nomiHtml = membri.length
        ? membri.map(m => {
            const doppioCls = doppiKeys.has(personKey(m.profiles)) ? 'anteprima-chip nome-doppio' : 'anteprima-chip';
            const uid = m.user_id;
            const nomeCompleto = `${m.profiles?.nome || '?'} ${m.profiles?.cognome || ''}`.trim();
            const nomeEsc = nomeCompleto.replace(/'/g, "\\'");
            const turniCount = turniPerUser[uid] || 0;
            const dispCount  = dispPerUser[uid] || 0;
            return `
              <span class="${doppioCls}">
                <span>${nomeCompleto}</span>
                <span class="chip-count" title="Turni assegnati questa settimana">🗓️ ${turniCount}<button type="button" class="chip-info-btn" onclick="event.stopPropagation();apriDettaglioTurniPersona('${uid}','${nomeEsc}')">ⓘ</button></span>
                <span class="chip-count" title="Disponibilità date questa settimana">✋ ${dispCount}<button type="button" class="chip-info-btn" onclick="event.stopPropagation();apriDettaglioDisponibilitaPersona('${uid}','${nomeEsc}')">ⓘ</button></span>
              </span>`;
          }).join('')
        : `<span class="anteprima-vuoto">Nessuno assegnato</span>`;

      return `
        <div class="anteprima-slot" ${editabile ? `onclick="editAnteprimaSlot(${g},'${turno}')"` : ''}>
          <div class="anteprima-slot-header">
            <span class="anteprima-slot-turno">${emoji} ${turno === 'mattina' ? 'Mattina' : 'Sera'}</span>
            <span class="anteprima-slot-count"><span class="card-indicator ${cls}"></span>${req > 0 ? `${membri.length} / ${req}` : membri.length}</span>
          </div>
          <div class="anteprima-slot-nomi">${nomiHtml}</div>
        </div>
      `;
    };

    return `
      <div class="anteprima-day-group">
        <div class="anteprima-day-header">${DateUtils.nomeGiorno(g)} <span class="anteprima-slot-data">${dataStr}</span></div>
        ${renderSlot('mattina')}
        ${renderSlot('sera')}
      </div>
    `;
  }).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalAnteprima';
  overlay.innerHTML = `
    <div class="modal-sheet modal-sheet-tall">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>📊 Anteprima Settimana</h3>
        <p>${DateUtils.rangeSettimana(settimana.settimana, settimana.data_fine)} — tutti i turni, giorno per giorno</p>
      </div>
      <div class="modal-body">
        ${dayGroups || '<p style="color:var(--text-muted)">Nessun turno ancora assegnato.</p>'}
        <p style="font-size:12px;color:var(--text-muted);text-align:center;margin-top:4px">🔴 In rosso chi fa sia mattina che sera lo stesso giorno</p>
        <p style="font-size:12px;color:var(--text-muted);text-align:center;margin-top:4px">🗓️ turni assegnati · ✋ disponibilità date — tocca ⓘ per i dettagli</p>
        ${editabile ? '<p style="font-size:12px;color:var(--text-muted);text-align:center;margin-top:4px">Tocca un turno per modificarlo</p>' : ''}
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary btn-full" onclick="document.getElementById('modalAnteprima')?.remove()">Chiudi</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}

// Chiude l'anteprima e apre il modal di modifica per il turno scelto
function editAnteprimaSlot(giorno, turno) {
  document.getElementById('modalAnteprima')?.remove();
  openTurnoModal(giorno, turno);
}

// Cache dati settimana per i dialog di dettaglio persona aperti dall'anteprima
let _anteprimaData = null;

// Dialog: elenco giorni/turni in cui la persona è stata inserita in turno
function apriDettaglioTurniPersona(userId, nomeCompleto) {
  if (!_anteprimaData) return;
  const { giorniAttivi, turni, settimanaKey } = _anteprimaData;
  const mieiTurni = turni.filter(t => t.user_id === userId);

  const righe = giorniAttivi.map(g => {
    const haMattina = mieiTurni.some(t => t.giorno === g && t.turno === 'mattina');
    const haSera    = mieiTurni.some(t => t.giorno === g && t.turno === 'sera');
    if (!haMattina && !haSera) return '';
    const data  = DateUtils.getDataGiorno(settimanaKey, g).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
    const parti = [];
    if (haMattina) parti.push('☀️ Mattina');
    if (haSera)    parti.push('🌙 Sera');
    return `
      <div class="recap-item">
        <div class="recap-icon icon-ok">✓</div>
        <span class="recap-name">${DateUtils.nomeGiorno(g)} ${data} — ${parti.join(', ')}</span>
      </div>`;
  }).filter(Boolean).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalDettaglioTurniPersona';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>🗓️ ${nomeCompleto}</h3>
        <p>${mieiTurni.length} turni assegnati questa settimana</p>
      </div>
      <div class="modal-body">
        ${righe || '<p style="color:var(--text-muted)">Nessun turno assegnato.</p>'}
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary btn-full" onclick="document.getElementById('modalDettaglioTurniPersona')?.remove()">Chiudi</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}

// Dialog: dettaglio disponibilità date, con le giornate senza alcuna disponibilità evidenziate in rosso
function apriDettaglioDisponibilitaPersona(userId, nomeCompleto) {
  if (!_anteprimaData) return;
  const { giorniAttivi, disponibilita, settimanaKey } = _anteprimaData;
  const mieDisp = new Set(
    disponibilita.filter(d => d.user_id === userId && d.disponibile).map(d => `${d.giorno}-${d.turno}`)
  );

  const righe = giorniAttivi.map(g => {
    const mattina = mieDisp.has(`${g}-mattina`);
    const sera    = mieDisp.has(`${g}-sera`);
    const libero  = !mattina && !sera;
    const data    = DateUtils.getDataGiorno(settimanaKey, g).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
    const parti = [];
    if (mattina) parti.push('☀️ Mattina');
    if (sera)    parti.push('🌙 Sera');
    return `
      <div class="disp-week-row">
        <span class="disp-week-day ${libero ? 'day-libero' : ''}">${DateUtils.nomeGiorno(g)} ${data}</span>
        <span style="font-size:13px;padding-top:10px;${libero ? 'color:var(--error);font-weight:700' : ''}">
          ${libero ? '❌ Nessuna disponibilità' : parti.join(', ')}
        </span>
      </div>`;
  }).join('');

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'modalDettaglioDispPersona';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-handle"></div>
      <div class="modal-header">
        <h3>✋ ${nomeCompleto}</h3>
        <p>${mieDisp.size} disponibilità date questa settimana</p>
      </div>
      <div class="modal-body">${righe}</div>
      <div class="modal-footer">
        <button class="btn btn-secondary btn-full" onclick="document.getElementById('modalDettaglioDispPersona')?.remove()">Chiudi</button>
      </div>
    </div>
  `;
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
  document.body.appendChild(overlay);
}
