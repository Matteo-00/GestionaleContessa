// ===================================
// CALENDARIO.JS - Calendario Sala (pagina unica, versione facile)
// Storico turni, ferie/malattie, extra, chi lavora, riepilogo e numeri.
// Accesso: solo manager_turni e super_admin.
// ===================================

const Calendario = (() => {

  const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
  const MESI_BREVI = ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'];
  const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  const GIORNI_INIZ = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
  const COL_PRANZO = '#257de0';
  const COL_CENA = '#f47230';
  const NOTE_IMPORT = 'import file TURNI FERIE 2026';

  const oggiISO = () => DateUtils.oggi();

  const state = {
    profile: null,
    anno: Number(oggiISO().slice(0, 4)),
    mese: Number(oggiISO().slice(5, 7)),
    settimana: null,            // lunedì della settimana in "Chi lavora"
    giornoSel: null,            // giorno cliccato nel calendario
    persona: '',                // '' = tutte
    periodo: 'mese',            // numeri: 'mese' | 'anno' | 'sempre'
    sortAnno: { key: 'giorni', dir: -1 },
    setupError: null,
    caricato: false,
    data: { turni: [], assenze: [], extra: [] },
    idx: null
  };

  // ---------------------------------------------------------------
  // Utility
  // ---------------------------------------------------------------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
  const fromDate = (d) => d.toISOString().slice(0, 10);
  const addDays = (s, n) => { const d = toDate(s); d.setUTCDate(d.getUTCDate() + n); return fromDate(d); };
  const dow = (s) => { const g = toDate(s).getUTCDay(); return g === 0 ? 7 : g; };   // 1 = lunedì
  const monday = (s) => addDays(s, 1 - dow(s));
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const fmtLong = (s) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const fmtDM = (s) => `${Number(s.slice(8))} ${MESI[Number(s.slice(5, 7)) - 1].toLowerCase()}`;
  const fmtGiorno = (s) => `${GIORNI[dow(s) - 1]} ${fmtDM(s)}`;
  const fmtEuro = (n) => (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
  const fmtNum = (n, dec = 0) => (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const isAdmin = (p) => p && (p.ruolo === 'manager_turni' || p.ruolo === 'super_admin');
  const ym = (s) => s.slice(0, 7);                                       // 'YYYY-MM'
  const ymOf = (y, m) => `${y}-${pad(m)}`;
  const dateMese = (y, m) => Array.from({ length: daysInMonth(y, m) }, (_, i) => iso(y, m, i + 1));
  const dateAnno = (y) => { const o = []; for (let m = 1; m <= 12; m++) o.push(...dateMese(y, m)); return o; };
  const dateTra = (a, b) => { const o = []; for (let d = a; d <= b; d = addDays(d, 1)) o.push(d); return o; };
  const mesiTra = (a, b) => { const o = []; let [y, m] = a.split('-').map(Number); const fine = b.slice(0, 7); while (ymOf(y, m) <= fine) { o.push(ymOf(y, m)); m++; if (m > 12) { m = 1; y++; } } return o; };
  const fmtAgg = (ts) => {
    const d = new Date(ts);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) + ' alle ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  };
  const lavora = (c) => c === 'M' || c === 'S' || c === 'MS';

  // Pagina di caricamento
  const avvio = Date.now();
  function passoCaricamento(testo) {
    const el = document.getElementById('calLoaderStep');
    if (el) el.textContent = testo;
  }
  function nascondiCaricamento() {
    const el = document.getElementById('calLoader');
    if (!el || el.classList.contains('hide')) return;
    // resta visibile almeno un attimo, così non "lampeggia"
    const attesa = Math.max(0, 700 - (Date.now() - avvio));
    setTimeout(() => {
      el.classList.add('hide');
      setTimeout(() => el.remove(), 500);
    }, attesa);
  }

  function toast(msg, type = 'info') {
    if (typeof showToast === 'function') showToast(msg, type); else alert(msg);
  }

  function isSetupError(err) {
    const m = String(err?.message || err || '');
    return /(storico_turni_sala|assenze_sala|extra_sala|is_turni_admin)/.test(m) && /(exist|find|schema cache|function)/i.test(m);
  }

  // Supabase restituisce al massimo 1000 righe per volta: le leggiamo a blocchi
  async function fetchAll(build) {
    const out = [];
    const step = 1000;
    for (let from = 0; ; from += step) {
      const { data, error } = await build().range(from, from + step - 1);
      if (error) throw new Error(error.message);
      out.push(...(data || []));
      if (!data || data.length < step) break;
    }
    return out;
  }

  // ---------------------------------------------------------------
  // Avvio e accesso
  // ---------------------------------------------------------------
  async function init() {
    passoCaricamento('Controllo l\'accesso…');
    const { data } = await sb.auth.getSession();
    const user = data.session?.user;
    if (!user) {
      location.replace('index.html?next=calendario.html');
      return;
    }
    let profile = null;
    try { profile = await DB.getProfile(user.id); } catch (e) { /* gestito sotto */ }
    if (!isAdmin(profile)) {
      document.getElementById('app').innerHTML = `
        ${navbar()}
        <div class="cal-page">
          <div class="cal-banner error">
            <b>Accesso riservato.</b> Il Calendario Sala è visibile solo ai responsabili turni e al Super Admin.
            <br><br><a class="cal-back" href="index.html">← Torna ai Turni</a>
          </div>
        </div>`;
      nascondiCaricamento();
      return;
    }
    state.profile = profile;
    state.settimana = monday(oggiISO());

    document.getElementById('app').innerHTML = `
      ${navbar()}
      <div class="cal-root cal-page" id="calPage"></div>
      <div class="cal-tooltip" id="calTooltip"></div>`;
    document.addEventListener('mousemove', moveTooltip);
    window.addEventListener('resize', () => { misuraBarra(); evidenziaSezione(); });
    window.addEventListener('scroll', evidenziaSezione, { passive: true });
    // al tocco (telefono) la "i" mostra la spiegazione
    document.addEventListener('click', (e) => {
      const tt = document.getElementById('calTooltip');
      if (!tt) return;
      const el = e.target.closest('.info');
      if (!el) { tt.classList.remove('show'); return; }
      const r = el.getBoundingClientRect();
      tt.innerHTML = el.getAttribute('data-tip');
      tt.classList.add('show');
      tt.style.left = Math.max(8, Math.min(r.left, window.innerWidth - tt.offsetWidth - 8)) + 'px';
      tt.style.top = (r.bottom + 8 + tt.offsetHeight > window.innerHeight ? r.top - tt.offsetHeight - 8 : r.bottom + 8) + 'px';
    });

    passoCaricamento('Aggiorno i turni pubblicati…');
    await sincronizza(true);
    passoCaricamento('Carico lo storico della sala…');
    await carica();
    nascondiCaricamento();
  }

  function navbar() {
    const nome = esc(state.profile?.nome || '');
    return `
      <nav class="navbar cal-navbar">
        <div class="navbar-brand">
          <a class="cal-back" href="index.html" title="Torna ai Turni">← Turni</a>
          <span class="navbar-title cal-title">Calendario Sala</span>
        </div>
        <div class="navbar-right">
          <span class="navbar-user">${nome}</span>
          <button class="btn-icon" onclick="Calendario.logout()" title="Esci">
            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </button>
        </div>
      </nav>`;
  }

  async function logout() {
    try { await Auth.logout(); } catch (e) { /* ignora */ }
    location.replace('index.html');
  }

  const caricamentoHtml = () => `<div class="cal-card cal-loading"><div class="cal-spin"></div><p>Caricamento…</p></div>`;

  // ---------------------------------------------------------------
  // Dati (tutti gli anni, caricati una volta)
  // ---------------------------------------------------------------
  async function sincronizza(silenziosa) {
    if (state.setupError) return;
    try {
      await StoricoSala.sincronizzaPubblicate((n, tot) => passoCaricamento(`Aggiorno i turni pubblicati (${n} di ${tot})…`));
      if (!silenziosa) toast('Calendario aggiornato con i turni pubblicati.', 'success');
    } catch (err) {
      if (isSetupError(err)) state.setupError = err.message;
      else if (!silenziosa) toast('Aggiornamento non riuscito: ' + err.message, 'error');
      console.warn('[Calendario] sync:', err);
    }
  }

  async function carica() {
    const page = document.getElementById('calPage');
    if (state.setupError) { page.innerHTML = bannerSetup(); return; }
    try {
      const [turni, assenze, extra] = await Promise.all([
        fetchAll(() => sb.from('storico_turni_sala').select('id,data,turno,nome,created_at').order('data').order('id')),
        fetchAll(() => sb.from('assenze_sala').select('*').order('dal').order('id')),
        fetchAll(() => sb.from('extra_sala').select('*').order('anno').order('mese'))
      ]);
      state.data = { turni, assenze, extra };
      state.caricato = true;
      passoCaricamento('Preparo il calendario…');
      costruisciIndici();
      render();
    } catch (err) {
      if (isSetupError(err)) { state.setupError = err.message; page.innerHTML = bannerSetup(); return; }
      page.innerHTML = `<div class="cal-banner error">Errore nel caricamento: ${esc(err.message)}<br><br>
        <button class="cal-btn" onclick="Calendario.aggiorna()">Riprova</button></div>`;
    }
  }

  function bannerSetup() {
    return `<div class="cal-banner error">
      <b>Il calendario non è ancora attivo.</b> Mancano le tabelle nel database.<br>
      Su Supabase apri <b>SQL Editor</b>, incolla il contenuto del file <code>Turni/SQL_CALENDARIO_SALA.sql</code> e premi <b>Run</b>. Poi ricarica questa pagina.<br>
      <span class="cal-muted">Dettaglio: ${esc(state.setupError)}</span></div>`;
  }

  function costruisciIndici() {
    const { turni, assenze, extra } = state.data;
    const shifts = new Map();          // data|nome -> {p, c}
    const byDate = new Map();          // data -> {pranzo:[], cena:[]}
    const pubblicate = new Set();      // lunedì delle settimane con turni
    const attivi = new Set();          // YYYY-MM|nome con turni o assenze
    const visti = new Set();
    let primo = null, ultimo = null;
    const estendi = (a, b) => { if (!primo || a < primo) primo = a; if (!ultimo || b > ultimo) ultimo = b; };

    for (const t of turni) {
      visti.add(t.nome);
      const k = `${t.data}|${t.nome}`;
      const s = shifts.get(k) || { p: false, c: false };
      if (t.turno === 'pranzo') s.p = true; else s.c = true;
      shifts.set(k, s);
      const d = byDate.get(t.data) || { pranzo: [], cena: [] };
      d[t.turno].push(t.nome);
      byDate.set(t.data, d);
      pubblicate.add(monday(t.data));
      attivi.add(`${ym(t.data)}|${t.nome}`);
      estendi(t.data, t.data);
    }
    const assByName = new Map();
    for (const a of assenze) {
      visti.add(a.nome);
      const l = assByName.get(a.nome) || [];
      l.push(a);
      assByName.set(a.nome, l);
      for (const x of mesiTra(a.dal, a.al)) attivi.add(`${x}|${a.nome}`);
      estendi(a.dal, a.al);
    }
    const extraMap = new Map();        // YYYY-MM|nome -> importo
    for (const e of extra) {
      visti.add(e.nome);
      extraMap.set(`${ymOf(e.anno, e.mese)}|${e.nome}`, Number(e.importo) || 0);
      estendi(iso(e.anno, e.mese, 1), iso(e.anno, e.mese, daysInMonth(e.anno, e.mese)));
    }

    // data dell'ultimo salvataggio (turni pubblicati, ferie o extra)
    let agg = null;
    const piuRecente = (v) => { if (v && (!agg || v > agg)) agg = v; };
    turni.forEach(t => piuRecente(t.created_at));
    assenze.forEach(a => piuRecente(a.created_at));
    extra.forEach(e => piuRecente(e.updated_at));
    state.aggiornato = agg;

    const persone = [...visti].sort((a, b) => a.localeCompare(b, 'it'));
    state.idx = { shifts, byDate, pubblicate, attivi, assByName, extraMap, persone, primo, ultimo };
    if (state.persona && !visti.has(state.persona)) state.persona = '';
  }

  function codice(data, nome) {
    const I = state.idx;
    const s = I.shifts.get(`${data}|${nome}`);
    if (s) return s.p && s.c ? 'MS' : (s.p ? 'M' : 'S');
    const ass = I.assByName.get(nome);
    if (ass) for (const a of ass) if (a.dal <= data && a.al >= data) return String(a.codice || '').toUpperCase();
    if (I.pubblicate.has(monday(data)) && I.attivi.has(`${ym(data)}|${nome}`)) return 'R';
    return '';
  }

  const NOMI_CODICI = { M: 'Pranzo', S: 'Cena', MS: 'Pranzo e cena', R: 'Riposo', F: 'Ferie', B: 'Malattia' };
  const descrCodice = (k) => NOMI_CODICI[k] || (k ? `Assenza (${k})` : '');
  const codeClass = (c) => ['M', 'S', 'MS', 'R', 'F', 'B'].includes(c) ? `c-${c}` : (c ? 'c-X' : '');

  // Statistiche di una persona su un elenco di date (e mesi per gli extra)
  function statsPersona(nome, date, mesi) {
    const s = { nome, giorni: 0, pranzi: 0, cene: 0, punta: 0, riposi: 0, ferie: 0, malattia: 0, altro: 0, extra: 0, mesi: Array(12).fill(0) };
    for (const d of date) {
      const c = codice(d, nome);
      if (lavora(c)) {
        s.giorni++;
        s.mesi[Number(d.slice(5, 7)) - 1]++;
        if (c !== 'S') s.pranzi++;
        if (c !== 'M') s.cene++;
        if (dow(d) >= 5) s.punta++;
      } else if (c === 'R') s.riposi++;
      else if (c === 'F') s.ferie++;
      else if (c === 'B') s.malattia++;
      else if (c) s.altro++;
    }
    for (const x of mesi) s.extra += state.idx.extraMap.get(`${x}|${nome}`) || 0;
    return s;
  }

  // Persone da mostrare nel mese: chi ha turni, assenze o extra.
  // Prima chi ha lavorato di più, poi in ordine alfabetico.
  function personeMese(y, m) {
    const I = state.idx;
    const k = ymOf(y, m);
    let p = I.persone.filter(n => I.attivi.has(`${k}|${n}`) || I.extraMap.has(`${k}|${n}`));
    if (state.persona) p = p.filter(n => n === state.persona);
    const date = dateMese(y, m);
    const g = new Map(p.map(n => [n, date.reduce((s, d) => s + (lavora(codice(d, n)) ? 1 : 0), 0)]));
    return p.sort((a, b) => g.get(b) - g.get(a) || a.localeCompare(b, 'it'));
  }

  // ---------------------------------------------------------------
  // Pagina unica
  // ---------------------------------------------------------------
  // Piccola "i" con spiegazione (al passaggio del mouse o al tocco)
  const info = (testo) => `<span class="info" tabindex="0" role="button" aria-label="Informazioni" data-tip="${esc(testo)}">i</span>`;

  const SEZIONI = [
    ['sez-mese', 'Mese'],
    ['sez-settimana', 'Settimana'],
    ['sez-assenze', 'Ferie e malattie'],
    ['sez-anno', 'Anno'],
    ['sez-numeri', 'Statistiche']
  ];

  function anniDisponibili() {
    const I = state.idx;
    const oggiY = Number(oggiISO().slice(0, 4));
    const da = Math.min(I.primo ? Number(I.primo.slice(0, 4)) : oggiY, state.anno, oggiY);
    const a = Math.max(I.ultimo ? Number(I.ultimo.slice(0, 4)) : oggiY, state.anno, oggiY + 1);
    const out = [];
    for (let y = da; y <= a; y++) out.push(y);
    return out;
  }

  function render() {
    const page = document.getElementById('calPage');
    if (!page || !state.idx) return;
    const y = state.anno, m = state.mese;
    const oggi = oggiISO();
    const meseOggi = ym(oggi) === ymOf(y, m);

    page.innerHTML = `
      <div class="cal-sticky no-print" id="calSticky">
        <div class="cal-bar">
          <div class="cal-box cal-box-period">
            <span class="cal-box-label">Periodo</span>
            <div class="cal-period" role="group" aria-label="Mese mostrato">
              <button class="cal-arrow" onclick="Calendario.spostaMese(-1)" title="Mese precedente" aria-label="Mese precedente">‹</button>
              <select class="cal-sel cal-sel-month" onchange="Calendario.setMese(this.value)" aria-label="Mese">
                ${MESI.map((n, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${n}</option>`).join('')}
              </select>
              <select class="cal-sel" onchange="Calendario.setAnno(this.value)" aria-label="Anno">
                ${anniDisponibili().map(a => `<option value="${a}" ${a === y ? 'selected' : ''}>${a}</option>`).join('')}
              </select>
              <button class="cal-arrow" onclick="Calendario.spostaMese(1)" title="Mese successivo" aria-label="Mese successivo">›</button>
              <button class="cal-btn ghost" onclick="Calendario.vaiOggi()" ${meseOggi && state.settimana === monday(oggi) ? 'disabled' : ''} title="Torna al mese e alla settimana di oggi">Oggi</button>
            </div>
          </div>
          <div class="cal-box cal-box-person">
            <span class="cal-box-label">Persona ${info('Scegli una persona per vedere solo i suoi dati in tutte le sezioni della pagina.')}</span>
            <select class="cal-sel" onchange="Calendario.setPersona(this.value)" aria-label="Persona">
              <option value="">Tutte le persone</option>
              ${state.idx.persone.map(n => `<option value="${esc(n)}" ${n === state.persona ? 'selected' : ''}>${esc(n)}</option>`).join('')}
            </select>
          </div>
          <div class="cal-box cal-box-data">
            <span class="cal-box-label">Dati ${info("L'ultima volta che sono stati salvati turni, ferie o extra. I turni si salvano da soli quando vengono pubblicati nell'app Turni; Aggiorna li riprende subito.")}</span>
            <div class="cal-data-row">
              <span class="cal-agg"><span class="cal-agg-dot"></span>${state.aggiornato ? `Aggiornati il <b>${esc(fmtAgg(state.aggiornato))}</b>` : 'Nessun dato salvato'}</span>
              <button class="cal-btn" onclick="Calendario.aggiorna()" title="Riprende dall'app Turni le settimane pubblicate">Aggiorna</button>
            </div>
          </div>
        </div>
        <nav class="cal-tabs" id="calTabs" aria-label="Sezioni">
          ${SEZIONI.map(([id, l]) => `<a href="#${id}" data-sez="${id}" onclick="Calendario.vai(event,'${id}')">${l}</a>`).join('')}
        </nav>
      </div>

      ${state.persona ? `<div class="cal-filter-note no-print">Stai vedendo solo <b>${esc(state.persona)}</b>. <button class="cal-link" onclick="Calendario.setPersona('')">Mostra tutte le persone</button></div>` : ''}

      ${sezioneMese()}
      ${sezioneSettimana()}
      ${sezioneAssenze()}
      ${sezioneAnno()}
      ${sezioneNumeri()}

      <p class="cal-foot no-print">Dati della sala salvati nel gestionale. I turni arrivano dall'app Turni quando vengono pubblicati; ferie, malattie ed extra si inseriscono in questa pagina.</p>`;
    bindTooltips(page);
    misuraBarra();
    evidenziaSezione();
  }

  // altezza della barra fissa, per far fermare le sezioni subito sotto
  function misuraBarra() {
    const el = document.getElementById('calSticky');
    if (el) document.documentElement.style.setProperty('--cal-sticky-h', el.offsetHeight + 'px');
  }

  // sottolinea nella barra la sezione che si sta guardando
  function evidenziaSezione() {
    const bar = document.getElementById('calSticky');
    if (!bar) return;
    const limite = bar.getBoundingClientRect().bottom + 40;
    let attiva = SEZIONI[0][0];
    for (const [id] of SEZIONI) {
      const el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top <= limite) attiva = id;
    }
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) attiva = SEZIONI[SEZIONI.length - 1][0];
    document.querySelectorAll('#calTabs a').forEach(a => a.classList.toggle('active', a.dataset.sez === attiva));
  }

  function vaiA(id, smooth) {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  }

  function sezHead(id, titolo, sotto, azioni = '', infoTesto = '') {
    return `<header class="sec-head">
        <div class="sec-title">
          <h2>${titolo}${infoTesto ? ' ' + info(infoTesto) : ''}</h2>
          ${sotto ? `<p class="sec-sub">${sotto}</p>` : ''}
        </div>
        ${azioni ? `<div class="sec-actions no-print">${azioni}</div>` : ''}
      </header>`;
  }

  function legenda() {
    const item = (c, testo) => `<span class="leg-item"><span class="leg-box ${codeClass(c)}">${c}</span>${testo}</span>`;
    return `<div class="cal-legend">
      ${item('M', 'Pranzo')}${item('S', 'Cena')}${item('MS', 'Pranzo e cena')}${item('R', 'Riposo')}${item('F', 'Ferie')}${item('B', 'Malattia')}
      <span class="leg-item"><span class="leg-box today-box"></span>Oggi</span>
      <span class="leg-item"><span class="leg-box empty"></span>Non ancora pubblicato ${info('Le celle restano vuote finché i turni di quella settimana non vengono pubblicati nell\'app Turni. La R (riposo) compare solo nelle settimane pubblicate.')}</span>
    </div>`;
  }

  // --- 1. Calendario del mese (come il file TURNI FERIE) ---
  function sezioneMese() {
    const y = state.anno, m = state.mese;
    const date = dateMese(y, m);
    const oggi = oggiISO();
    const I = state.idx;
    const persone = personeMese(y, m);
    const k = ymOf(y, m);

    const cls = (d) => [dow(d) === 1 ? 'mon' : '', dow(d) >= 6 ? 'we' : '', d === oggi ? 'today' : '', d === state.giornoSel && d !== oggi ? 'sel' : ''].join(' ');
    const head = date.map(d => `<th class="day ${cls(d)}" onclick="Calendario.scegliGiorno('${d}')" title="${esc(fmtGiorno(d))}: apri la settimana">
        <span class="dnum">${Number(d.slice(8))}</span><span class="dow">${GIORNI_INIZ[dow(d) - 1]}</span></th>`).join('');

    const quanti = (tipo, label, color) => `<tr class="count-row"><td class="name"><i class="dot" style="background:${color}"></i>${label}</td>${date.map(d => {
      const n = I.pubblicate.has(monday(d)) ? (I.byDate.get(d)?.[tipo]?.length || 0) : '';
      return `<td class="${cls(d)}">${n}</td>`;
    }).join('')}<td colspan="7" class="tot-blank"></td></tr>`;

    const tot = { pr: 0, ce: 0, gl: 0, r: 0, f: 0, b: 0, ex: 0 };
    const righe = persone.map(n => {
      const c = { M: 0, S: 0, MS: 0, R: 0, B: 0, F: 0 };
      const celle = date.map(d => {
        const kk = codice(d, n);
        if (kk in c) c[kk]++;
        const tip = kk ? `<b>${esc(n)}</b><br>${esc(fmtGiorno(d))}<br>${esc(descrCodice(kk))}` : '';
        return `<td class="${cls(d)} ${codeClass(kk)}" ${tip ? `data-tip="${esc(tip)}"` : ''}>${esc(kk)}</td>`;
      }).join('');
      const pr = c.M + c.MS, ce = c.S + c.MS, gl = c.M + c.S + c.MS;
      const ex = I.extraMap.get(`${k}|${n}`);
      tot.pr += pr; tot.ce += ce; tot.gl += gl; tot.r += c.R; tot.f += c.F; tot.b += c.B; tot.ex += ex || 0;
      return `<tr>
        <td class="name person-link" data-nome="${esc(n)}" onclick="Calendario.apriPersona(this.dataset.nome)" title="Apri la scheda di ${esc(n)}">${esc(n)}</td>${celle}
        <td class="tot">${pr}</td><td class="tot">${ce}</td><td class="tot glav">${gl}</td>
        <td class="tot">${c.R}</td><td class="tot">${c.F || ''}</td><td class="tot">${c.B || ''}</td>
        <td class="tot extra"><input class="extra-input" inputmode="decimal" value="${ex != null ? esc(String(ex).replace('.', ',')) : ''}"
             data-nome="${esc(n)}" onchange="Calendario.salvaExtra(${y}, ${m}, this.dataset.nome, this)" placeholder="—" title="Scrivi l'importo e premi Invio"></td>
      </tr>`;
    }).join('');

    const th = (label, cls, tip) => `<th class="tot ${cls}"><span class="th-wrap">${label}${tip ? info(tip) : ''}</span></th>`;
    return `
      <section class="cal-card cal-section" id="sez-mese">
        ${sezHead('sez-mese', `Turni di ${MESI[m - 1].toLowerCase()} ${y}`,
          'Una riga per persona, una colonna per giorno. Clicca un giorno per aprire la sua settimana, o un nome per la scheda della persona.',
          `<button class="cal-btn" onclick="Calendario.esportaMese()">Scarica Excel</button><button class="cal-btn" onclick="Calendario.stampa()">Stampa</button>`)}
        ${legenda()}
        ${persone.length ? `
        <div class="cal-scroll">
          <table class="cal-table month-table">
            <colgroup><col class="c-name">${date.map(() => '<col>').join('')}<col class="c-tot"><col class="c-tot"><col class="c-tot"><col class="c-tot"><col class="c-tot"><col class="c-tot"><col class="c-extra"></colgroup>
            <thead><tr><th class="name">Nome</th>${head}
              ${th('Pranzi', '', 'Giorni con turno a pranzo (M + MS).')}${th('Cene', '', 'Giorni con turno a cena (S + MS).')}
              ${th('Giorni lavorati', 'glav', 'Giorni con almeno un turno. Pranzo e cena nello stesso giorno contano come 1.')}
              ${th('Riposi', '', 'Giorni senza turno nelle settimane già pubblicate.')}${th('Ferie', '', '')}${th('Malattia', '', '')}
              ${th('Extra €', 'extra', 'Importo extra del mese per la persona. Scrivi il numero e premi Invio: si salva da solo. Lascia vuoto per cancellarlo.')}</tr></thead>
            <tbody>${quanti('pranzo', 'A pranzo', COL_PRANZO)}${quanti('cena', 'A cena', COL_CENA)}${righe}</tbody>
            <tfoot><tr><td class="name">Totale</td><td colspan="${date.length}"></td>
              <td>${tot.pr}</td><td>${tot.ce}</td><td class="glav">${tot.gl}</td><td>${tot.r}</td><td>${tot.f}</td><td>${tot.b}</td>
              <td class="extra">${fmtEuro(tot.ex)}</td></tr></tfoot>
          </table>
        </div>` : `<p class="cal-empty">Nessun turno salvato per ${MESI[m - 1].toLowerCase()} ${y}${state.persona ? ` per ${esc(state.persona)}` : ''}.</p>`}
      </section>`;
  }

  // --- 2. Chi lavora nella settimana ---
  function sezioneSettimana() {
    const lun = state.settimana;
    const giorni = Array.from({ length: 7 }, (_, i) => addDays(lun, i));
    const oggi = oggiISO();
    const I = state.idx;
    const corrente = lun === monday(oggi);
    const pubblicata = I.pubblicate.has(lun);
    const titolo = corrente ? 'Questa settimana'
      : lun === addDays(monday(oggi), 7) ? 'La settimana prossima'
      : lun === addDays(monday(oggi), -7) ? 'La settimana scorsa'
      : 'Settimana';
    const periodo = `Da lunedì ${fmtDM(lun)} a domenica ${fmtDM(giorni[6])} ${giorni[6].slice(0, 4)}`;

    const nomi = (arr) => arr.length
      ? arr.slice().sort((a, b) => a.localeCompare(b, 'it')).map(n => `<div class="wk-name ${n === state.persona ? 'hl' : ''}">${esc(n)}</div>`).join('')
      : `<div class="wk-none">—</div>`;

    const assenti = giorni.map(d => {
      const out = [];
      for (const [n, list] of I.assByName) for (const a of list) if (a.dal <= d && a.al >= d) out.push(`${n} · ${NOMI_CODICI[String(a.codice).toUpperCase()] || a.codice}`);
      return out.sort();
    });
    const ciSonoAssenti = assenti.some(a => a.length);

    const thCls = (d) => [d === oggi ? 'today' : '', d === state.giornoSel && d !== oggi ? 'sel' : '', dow(d) >= 6 ? 'we' : ''].join(' ');
    const head = giorni.map(d => `<th class="${thCls(d)}">
        ${d === oggi ? '<span class="oggi-badge">Oggi</span>' : ''}
        <span class="wk-dow">${GIORNI[dow(d) - 1]}</span><span class="wk-date">${fmtDM(d)}</span></th>`).join('');
    const riga = (label, color, tipo) => `<tr><th class="wk-row"><i class="dot" style="background:${color}"></i>${label}</th>${giorni.map(d => {
      const x = I.byDate.get(d);
      const arr = x ? x[tipo] : [];
      return `<td class="${thCls(d)}">${x ? `<div class="wk-count">${arr.length} ${arr.length === 1 ? 'persona' : 'persone'}</div>${nomi(arr)}` : `<div class="wk-none">Nessun turno</div>`}</td>`;
    }).join('')}</tr>`;

    let fraseOggi = '';
    if (corrente) {
      const x = I.byDate.get(oggi);
      fraseOggi = `<div class="wk-oggi"><span class="wk-oggi-dot"></span><div><b>Oggi, ${esc(fmtGiorno(oggi).toLowerCase())}</b> — ${x
        ? `a pranzo lavorano <b>${x.pranzo.length}</b> persone, a cena <b>${x.cena.length}</b>.`
        : (pubblicata ? 'nessun turno.' : 'i turni non sono ancora pubblicati.')}</div></div>`;
    }

    return `
      <section class="cal-card cal-section" id="sez-settimana">
        ${sezHead('sez-settimana', titolo, periodo,
          `<button class="cal-btn" onclick="Calendario.spostaSettimana(-7)">‹ Precedente</button>
           ${corrente ? '' : `<button class="cal-btn" onclick="Calendario.questaSettimana()">Questa settimana</button>`}
           <button class="cal-btn" onclick="Calendario.spostaSettimana(7)">Successiva ›</button>`,
          'Chi lavora a pranzo e a cena, giorno per giorno, secondo i turni pubblicati. La colonna evidenziata in giallo è oggi.')}
        ${fraseOggi}
        ${pubblicata ? `
        <div class="cal-scroll wk-desktop">
          <table class="cal-table week-table">
            <colgroup><col class="c-row">${giorni.map(() => '<col>').join('')}</colgroup>
            <thead><tr><th class="wk-row"></th>${head}</tr></thead>
            <tbody>
              ${riga('Pranzo', COL_PRANZO, 'pranzo')}
              ${riga('Cena', COL_CENA, 'cena')}
              ${ciSonoAssenti ? `<tr class="wk-ass"><th class="wk-row">Ferie o malattia</th>${giorni.map((d, i) => `<td class="${thCls(d)}">${assenti[i].map(t => `<div class="wk-name off">${esc(t)}</div>`).join('') || '<div class="wk-none">—</div>'}</td>`).join('')}</tr>` : ''}
            </tbody>
          </table>
        </div>
        <div class="wk-mobile">${giorni.map((d, i) => {
          const x = I.byDate.get(d);
          const lista = (arr) => arr.length ? arr.slice().sort((a, b) => a.localeCompare(b, 'it')).map(n => `<span class="wk-name ${n === state.persona ? 'hl' : ''}">${esc(n)}</span>`).join('') : '<span class="wk-none">—</span>';
          return `<div class="wk-card ${thCls(d)}">
            <div class="wk-card-head">${d === oggi ? '<span class="oggi-badge">Oggi</span> ' : ''}<b>${GIORNI[dow(d) - 1]}</b> ${fmtDM(d)}</div>
            ${x ? `<div class="wk-card-row"><span class="wk-card-lbl"><i class="dot" style="background:${COL_PRANZO}"></i>Pranzo · ${x.pranzo.length}</span><div class="wk-card-names">${lista(x.pranzo)}</div></div>
                   <div class="wk-card-row"><span class="wk-card-lbl"><i class="dot" style="background:${COL_CENA}"></i>Cena · ${x.cena.length}</span><div class="wk-card-names">${lista(x.cena)}</div></div>`
                : '<div class="wk-none">Nessun turno</div>'}
            ${assenti[i].length ? `<div class="wk-card-row"><span class="wk-card-lbl">Ferie o malattia</span><div class="wk-card-names">${assenti[i].map(t => `<span class="wk-name off">${esc(t)}</span>`).join('')}</div></div>` : ''}
          </div>`;
        }).join('')}</div>` : `<p class="cal-empty">I turni di questa settimana non sono ancora stati pubblicati.</p>`}
      </section>`;
  }

  // --- 3. Ferie e malattie ---
  function sezioneAssenze() {
    const y = state.anno, m = state.mese;
    const ini = iso(y, m, 1), fin = iso(y, m, daysInMonth(y, m));
    const lista = state.data.assenze
      .filter(a => a.dal <= fin && a.al >= ini)
      .filter(a => !state.persona || a.nome === state.persona)
      .sort((a, b) => a.dal.localeCompare(b.dal) || a.nome.localeCompare(b.nome, 'it'));
    const giorni = (a) => Math.round((toDate(a.al) - toDate(a.dal)) / 86400000) + 1;
    const tipo = (c) => { c = String(c).toUpperCase(); return `<span class="leg-box ${codeClass(c)}">${esc(c)}</span> ${esc(NOMI_CODICI[c] || 'Altro')}`; };
    const oggi = oggiISO();
    const def = state.giornoSel && ym(state.giornoSel) === ymOf(y, m) ? state.giornoSel : (ym(oggi) === ymOf(y, m) ? oggi : ini);
    return `
      <section class="cal-card cal-section" id="sez-assenze">
        ${sezHead('sez-assenze', `Ferie e malattie · ${MESI[m - 1].toLowerCase()} ${y}`,
          'Le assenze del mese mostrato. Compaiono anche nel calendario (F e B) e nelle statistiche.', '',
          'L\'app Turni non registra ferie e malattie: vanno inserite qui. Se una persona ha un turno salvato nello stesso giorno, nel calendario vale il turno.')}
        ${lista.length ? `<div class="cal-scroll"><table class="cal-table list-table">
          <thead><tr><th class="name">Nome</th><th>Tipo</th><th>Dal</th><th>Al</th><th>Giorni</th><th>Note</th><th class="no-print"></th></tr></thead>
          <tbody>${lista.map(a => `<tr>
            <td class="name">${esc(a.nome)}</td><td class="left">${tipo(a.codice)}</td>
            <td>${fmtLong(a.dal)}</td><td>${fmtLong(a.al)}</td><td>${giorni(a)}</td>
            <td class="left">${a.note && a.note !== NOTE_IMPORT ? esc(a.note) : ''}</td>
            <td class="no-print"><button class="cal-btn small danger" onclick="Calendario.eliminaAssenza(${Number(a.id)})">Elimina</button></td></tr>`).join('')}</tbody>
        </table></div>` : `<p class="cal-empty">Nessuna ferie o malattia in questo mese.</p>`}

        <div class="ass-add no-print">
          <h3>Aggiungi ferie o malattia</h3>
          <div class="ass-form">
            <label class="cal-field"><span>Persona</span>
              <select id="assNome">
                <option value="">Scegli…</option>
                ${state.idx.persone.map(n => `<option value="${esc(n)}" ${n === state.persona ? 'selected' : ''}>${esc(n)}</option>`).join('')}
                <option value="__nuova">Altra persona…</option>
              </select></label>
            <label class="cal-field"><span>Tipo</span>
              <select id="assCodice"><option value="F">Ferie</option><option value="B">Malattia</option></select></label>
            <label class="cal-field"><span>Dal</span><input type="date" id="assDal" value="${def}"></label>
            <label class="cal-field"><span>Al</span><input type="date" id="assAl" value="${def}"></label>
            <label class="cal-field wide"><span>Note (facoltative)</span><input id="assNote"></label>
            <button class="cal-btn primary" onclick="Calendario.aggiungiAssenza()">Salva</button>
          </div>
        </div>
      </section>`;
  }

  // --- 4. Tutto l'anno ---
  function righeAnno() {
    const y = state.anno;
    const date = dateAnno(y);
    const mesi = Array.from({ length: 12 }, (_, i) => ymOf(y, i + 1));
    let righe = state.idx.persone.filter(n => !state.persona || n === state.persona).map(n => statsPersona(n, date, mesi));
    righe = righe.filter(r => r.giorni || r.ferie || r.malattia || r.altro || r.extra);
    const { key, dir } = state.sortAnno;
    const val = (r) => /^m\d+$/.test(key) ? r.mesi[Number(key.slice(1))] : r[key];
    righe.sort((a, b) => {
      const va = val(a), vb = val(b);
      if (typeof va === 'string') return dir * va.localeCompare(vb, 'it');
      return dir * ((va || 0) - (vb || 0)) || a.nome.localeCompare(b.nome, 'it');
    });
    return righe;
  }

  function sezioneAnno() {
    const righe = righeAnno();
    const col = (key, label, cls = '') => {
      const on = state.sortAnno.key === key;
      return `<th class="sortable ${cls}" onclick="Calendario.ordina('${key}')" title="Ordina per questa colonna">${label}<span class="sort">${on ? (state.sortAnno.dir > 0 ? '▲' : '▼') : ''}</span></th>`;
    };
    const T = { giorni: 0, pranzi: 0, cene: 0, ferie: 0, malattia: 0, extra: 0, mesi: Array(12).fill(0) };
    const body = righe.map(r => {
      r.mesi.forEach((v, i) => T.mesi[i] += v);
      ['giorni', 'pranzi', 'cene', 'ferie', 'malattia', 'extra'].forEach(k => T[k] += r[k]);
      return `<tr>
        <td class="name person-link" data-nome="${esc(r.nome)}" onclick="Calendario.apriPersona(this.dataset.nome)">${esc(r.nome)}</td>
        ${r.mesi.map((v, i) => `<td class="${i + 1 === state.mese ? 'cur' : ''}">${v || ''}</td>`).join('')}
        <td class="tot glav">${r.giorni}</td><td>${r.pranzi}</td><td>${r.cene}</td>
        <td>${r.ferie || ''}</td><td>${r.malattia || ''}</td><td class="extra">${r.extra ? fmtEuro(r.extra) : ''}</td>
      </tr>`;
    }).join('');
    return `
      <section class="cal-card cal-section" id="sez-anno">
        ${sezHead('sez-anno', `Anno ${state.anno}`, 'Giorni lavorati da ogni persona, mese per mese. Clicca sul titolo di una colonna per ordinare.',
          `<button class="cal-btn" onclick="Calendario.esportaAnno()">Scarica Excel</button>`,
          'I numeri dei mesi sono giorni lavorati (pranzo e cena nello stesso giorno contano 1). Pranzi e Cene contano i singoli servizi. Il mese evidenziato è quello scelto in alto.')}
        ${righe.length ? `<div class="cal-scroll"><table class="cal-table year-table">
          <thead><tr>${col('nome', 'Nome', 'name')}${MESI_BREVI.map((mm, i) => col('m' + i, mm, i + 1 === state.mese ? 'cur' : '')).join('')}
            ${col('giorni', 'Totale giorni', 'glav')}${col('pranzi', 'Pranzi')}${col('cene', 'Cene')}${col('ferie', 'Ferie')}${col('malattia', 'Malattia')}${col('extra', 'Extra €', 'extra')}</tr></thead>
          <tbody>${body}</tbody>
          <tfoot><tr><td class="name">Totale</td>${T.mesi.map((v, i) => `<td class="${i + 1 === state.mese ? 'cur' : ''}">${v}</td>`).join('')}
            <td class="glav">${T.giorni}</td><td>${T.pranzi}</td><td>${T.cene}</td><td>${T.ferie}</td><td>${T.malattia}</td><td class="extra">${fmtEuro(T.extra)}</td></tr></tfoot>
        </table></div>` : `<p class="cal-empty">Nessun dato per il ${state.anno}.</p>`}
      </section>`;
  }

  // --- 5. Statistiche: del mese, dell'anno o da sempre ---
  function periodoNumeri() {
    const y = state.anno, m = state.mese, I = state.idx;
    if (state.periodo === 'anno') {
      return { date: dateAnno(y), mesi: Array.from({ length: 12 }, (_, i) => ymOf(y, i + 1)), nome: `anno ${y}` };
    }
    if (state.periodo === 'sempre' && I.primo) {
      const fine = I.ultimo > oggiISO() ? I.ultimo : oggiISO();
      return { date: dateTra(I.primo, fine), mesi: mesiTra(I.primo, fine), nome: `dal ${fmtLong(I.primo)} a oggi` };
    }
    return { date: dateMese(y, m), mesi: [ymOf(y, m)], nome: `${MESI[m - 1].toLowerCase()} ${y}` };
  }

  function sezioneNumeri() {
    const I = state.idx;
    const P = periodoNumeri();
    const filtro = (arr) => state.persona ? arr.filter(n => n === state.persona) : arr;
    const candidati = I.persone.filter(n => !state.persona || n === state.persona);
    const stats = candidati.map(n => statsPersona(n, P.date, P.mesi)).filter(s => s.giorni || s.ferie || s.malattia || s.extra);
    const lav = stats.filter(s => s.giorni > 0);

    const giorniDati = P.date.filter(d => I.byDate.has(d));
    let giorniP = 0, totP = 0, giorniC = 0, totC = 0, maxG = null;
    for (const d of giorniDati) {
      const x = I.byDate.get(d);
      const p = filtro(x.pranzo).length, c = filtro(x.cena).length;
      if (x.pranzo.length) { giorniP++; totP += p; }
      if (x.cena.length) { giorniC++; totC += c; }
      if (!maxG || p + c > maxG.n) maxG = { d, n: p + c };
    }
    const somma = (k) => stats.reduce((s, x) => s + x[k], 0);
    const kpi = (label, value, note, tip) => `<div class="kpi"><div class="kpi-label">${label}${tip ? info(tip) : ''}</div><div class="kpi-value">${value}</div>${note ? `<div class="kpi-note">${note}</div>` : ''}</div>`;

    let ch1, titolo1;
    if (state.periodo === 'mese') {
      const vp = P.date.map(d => filtro(I.byDate.get(d)?.pranzo || []).length);
      const vc = P.date.map(d => filtro(I.byDate.get(d)?.cena || []).length);
      ch1 = barChart({ categories: P.date.map(d => String(Number(d.slice(8)))), series: [{ name: 'Pranzo', color: COL_PRANZO, values: vp }, { name: 'Cena', color: COL_CENA, values: vc }], stacked: true, tipLabel: (i) => fmtGiorno(P.date[i]), labelEvery: 2 });
      titolo1 = 'Persone in servizio, giorno per giorno';
    } else {
      const idx = new Map(P.mesi.map((x, i) => [x, i]));
      const vp = P.mesi.map(() => 0), vc = P.mesi.map(() => 0);
      for (const d of giorniDati) {
        const x = I.byDate.get(d), i = idx.get(ym(d));
        if (i == null) continue;
        vp[i] += filtro(x.pranzo).length; vc[i] += filtro(x.cena).length;
      }
      const etichetta = (x) => state.periodo === 'anno' ? MESI_BREVI[Number(x.slice(5)) - 1] : `${MESI_BREVI[Number(x.slice(5)) - 1]} ${x.slice(2, 4)}`;
      ch1 = barChart({ categories: P.mesi.map(etichetta), series: [{ name: 'Pranzo', color: COL_PRANZO, values: vp }, { name: 'Cena', color: COL_CENA, values: vc }], stacked: true, tipLabel: (i) => `${MESI[Number(P.mesi[i].slice(5)) - 1]} ${P.mesi[i].slice(0, 4)}`, labelEvery: Math.max(1, Math.ceil(P.mesi.length / 14)) });
      titolo1 = 'Turni coperti, mese per mese';
    }

    const sp = Array(7).fill(0), np = Array(7).fill(0), sc = Array(7).fill(0), nc = Array(7).fill(0);
    for (const d of giorniDati) {
      const x = I.byDate.get(d), g = dow(d) - 1;
      if (x.pranzo.length) { np[g]++; sp[g] += filtro(x.pranzo).length; }
      if (x.cena.length) { nc[g]++; sc[g] += filtro(x.cena).length; }
    }
    const ap = sp.map((v, i) => np[i] ? +(v / np[i]).toFixed(1) : 0);
    const ac = sc.map((v, i) => nc[i] ? +(v / nc[i]).toFixed(1) : 0);
    const ch2 = barChart({ categories: GIORNI.map(g => g.slice(0, 3)), series: [{ name: 'Pranzo', color: COL_PRANZO, values: ap }, { name: 'Cena', color: COL_CENA, values: ac }], stacked: false, decimals: 1, tipLabel: (i) => `${GIORNI[i]} · media` });

    const ch3 = hBarChart(lav.slice().sort((a, b) => b.giorni - a.giorni).map(s => ({
      label: s.nome, value: s.giorni,
      tip: `<b>${esc(s.nome)}</b><br>${s.giorni} giorni lavorati<br>${s.pranzi} pranzi · ${s.cene} cene<br>${s.punta} di venerdì, sabato o domenica`
    })), COL_PRANZO, (v) => `${fmtNum(v)} giorni`);

    const opz = [['mese', `Mese (${MESI[state.mese - 1].toLowerCase()} ${state.anno})`], ['anno', `Anno ${state.anno}`], ['sempre', 'Da sempre']];
    const scelta = `<div class="cal-seg" role="tablist" aria-label="Periodo">${opz.map(([v, l]) => `<button class="${state.periodo === v ? 'on' : ''}" onclick="Calendario.setPeriodo('${v}')">${esc(l)}</button>`).join('')}</div>`;
    return `
      <section class="cal-card cal-section" id="sez-numeri">
        ${sezHead('sez-numeri', 'Statistiche', `Periodo: ${esc(P.nome)}${state.persona ? ` · solo ${esc(state.persona)}` : ''}`, scelta,
          'Scegli il periodo a destra: il mese mostrato in alto, l\'anno intero oppure tutti i dati salvati. Il filtro Persona in alto vale anche qui.')}
        <div class="kpi-grid">
          ${kpi('Giorni lavorati', fmtNum(somma('giorni')), state.persona ? esc(state.persona) : 'somma di tutte le persone', 'Giorni con almeno un turno, sommati per tutte le persone. Pranzo e cena nello stesso giorno contano 1.')}
          ${kpi('Pranzi / Cene', `${fmtNum(somma('pranzi'))} / ${fmtNum(somma('cene'))}`, 'servizi coperti', 'Numero di turni a pranzo e a cena fatti nel periodo.')}
          ${state.persona ? '' : kpi('Persone attive', fmtNum(lav.length), 'con almeno un turno', '')}
          ${kpi('Media a pranzo', fmtNum(giorniP ? totP / giorniP : 0, 1), `su ${fmtNum(giorniP)} pranzi aperti`, 'Quante persone in media a pranzo, contando solo i giorni in cui il pranzo era aperto.')}
          ${kpi('Media a cena', fmtNum(giorniC ? totC / giorniC : 0, 1), `su ${fmtNum(giorniC)} cene aperte`, 'Quante persone in media a cena, contando solo i giorni in cui la cena era aperta.')}
          ${kpi('Giorno più pieno', maxG ? `${maxG.n}` : '—', maxG ? esc(`${fmtGiorno(maxG.d)} ${maxG.d.slice(0, 4)}`) : '', 'Il giorno con più persone in servizio (pranzo + cena).')}
          ${kpi('Ferie / Malattia', `${fmtNum(somma('ferie'))} / ${fmtNum(somma('malattia'))}`, 'giorni', 'Giorni di ferie e di malattia registrati nella sezione Ferie e malattie.')}
          ${kpi('Extra', '€ ' + fmtEuro(somma('extra')), esc(P.nome), 'Somma degli importi scritti nella colonna Extra € del calendario.')}
        </div>
        <div class="charts-grid">
          <div class="chart"><h3>${titolo1} ${info('Barre blu: persone a pranzo. Barre arancioni: persone a cena. Passa sopra una barra per i numeri.')}</h3>${ch1}</div>
          <div class="chart"><h3>Media persone per giorno della settimana ${info('Per ogni giorno della settimana, quante persone ci sono in media a pranzo e a cena.')}</h3>${ch2}</div>
          <div class="chart wide"><h3>Giorni lavorati per persona ${info('Ordinati dal più alto. Passa sopra una riga per vedere pranzi, cene e weekend.')}</h3>${ch3}</div>
        </div>
      </section>`;
  }

  // ---------------------------------------------------------------
  // Grafici
  // ---------------------------------------------------------------
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }
  function topRounded(x, y, w, h, r) {
    if (h <= 0) return '';
    r = Math.min(r, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  function barChart({ categories, series, stacked, decimals = 0, tipLabel, labelEvery = 1 }) {
    const W = 640, H = 260, L = 40, R = 8, T = 10, B = 26;
    const n = categories.length || 1;
    const totals = categories.map((_, i) => stacked ? series.reduce((s, se) => s + se.values[i], 0) : Math.max(...series.map(se => se.values[i])));
    const max = niceMax(Math.max(...totals, 0));
    const pw = W - L - R, ph = H - T - B;
    const band = pw / n;
    const gap = Math.min(8, band * 0.25);
    const y = (v) => T + ph - (v / max) * ph;
    let g = '';
    for (let k = 0; k <= 4; k++) {
      const v = max * k / 4, yy = y(v);
      g += `<line class="${k === 0 ? 'baseline' : 'gridline'}" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`;
      g += `<text x="${L - 6}" y="${yy + 4}" text-anchor="end">${fmtNum(v, max < 4 ? 1 : 0)}</text>`;
    }
    let bars = '';
    categories.forEach((c, i) => {
      const x0 = L + i * band + gap / 2, bw = band - gap;
      const tip = `<b>${esc(tipLabel ? tipLabel(i) : c)}</b><br>` + series.map(se => `${se.name}: ${fmtNum(se.values[i], decimals)}`).join('<br>') + (stacked ? `<br>Totale: ${fmtNum(totals[i], decimals)}` : '');
      if (stacked) {
        let acc = 0;
        series.forEach((se, si) => {
          const v = se.values[i]; if (!v) return;
          const yTop = y(acc + v), yBot = y(acc);
          const last = series.slice(si + 1).every(s2 => !s2.values[i]);
          const h = Math.max(0, yBot - yTop - (acc > 0 ? 2 : 0));
          bars += last ? `<path class="bar" d="${topRounded(x0, yTop, bw, h, 4)}" fill="${se.color}"/>` : `<rect class="bar" x="${x0}" y="${yTop}" width="${bw}" height="${h}" fill="${se.color}"/>`;
          acc += v;
        });
      } else {
        const sw = (bw - 2 * (series.length - 1)) / series.length;
        series.forEach((se, si) => {
          const v = se.values[i]; if (!v) return;
          const xx = x0 + si * (sw + 2);
          bars += `<path class="bar" d="${topRounded(xx, y(v), sw, y(0) - y(v), 4)}" fill="${se.color}"/>`;
        });
      }
      bars += `<rect class="hit" x="${L + i * band}" y="${T}" width="${band}" height="${ph}" data-tip="${esc(tip)}"/>`;
      if (i % labelEvery === 0) g += `<text x="${L + i * band + band / 2}" y="${H - 8}" text-anchor="middle">${esc(c)}</text>`;
    });
    const legend = series.length > 1 ? `<div class="chart-legend">${series.map(se => `<span><i style="background:${se.color}"></i>${se.name}</span>`).join('')}</div>` : '';
    return `${legend}<svg viewBox="0 0 ${W} ${H}" role="img"><g class="axis">${g}</g>${bars}</svg>`;
  }

  function hBarChart(items, color, fmt) {
    if (!items.length) return `<p class="cal-empty">Nessun dato.</p>`;
    const max = niceMax(Math.max(...items.map(i => i.value)));
    return `<div class="hbars">${items.map(it => `
      <div class="hbar-row" data-tip="${esc(it.tip || '')}">
        <span class="hbar-label">${esc(it.label)}</span>
        <span class="hbar-track"><span class="hbar-fill" style="width:${Math.max(0, it.value / max * 100)}%;background:${color}"></span><span class="hbar-val">${esc(fmt(it.value))}</span></span>
      </div>`).join('')}</div>`;
  }

  // Tooltip
  function bindTooltips(root) {
    const tt = document.getElementById('calTooltip');
    if (!tt || !root) return;
    root.querySelectorAll('[data-tip]').forEach(el => {
      el.addEventListener('mouseenter', () => { tt.innerHTML = el.getAttribute('data-tip'); tt.classList.add('show'); });
      el.addEventListener('mouseleave', () => tt.classList.remove('show'));
    });
  }
  function moveTooltip(e) {
    const tt = document.getElementById('calTooltip');
    if (!tt || !tt.classList.contains('show')) return;
    const x = Math.min(e.clientX + 14, window.innerWidth - tt.offsetWidth - 8);
    const y = e.clientY + 14 + tt.offsetHeight > window.innerHeight ? e.clientY - tt.offsetHeight - 10 : e.clientY + 14;
    tt.style.left = x + 'px'; tt.style.top = y + 'px';
  }

  // ---------------------------------------------------------------
  // Ferie, malattie ed extra
  // ---------------------------------------------------------------
  async function aggiungiAssenza() {
    let nome = document.getElementById('assNome').value;
    if (nome === '__nuova') nome = prompt('Nome della persona:') || '';
    nome = StoricoSala.normalizza(nome);
    const dal = document.getElementById('assDal').value;
    const al = document.getElementById('assAl').value;
    const codice = document.getElementById('assCodice').value;
    const note = document.getElementById('assNote').value.trim();
    if (!nome) return toast('Scegli la persona.', 'error');
    if (!dal || !al) return toast('Scegli le date.', 'error');
    if (al < dal) return toast('Il giorno "Al" deve essere uguale o dopo il giorno "Dal".', 'error');
    const { error } = await sb.from('assenze_sala').insert({ nome, dal, al, codice, note: note || null });
    if (error) return toast('Errore: ' + error.message, 'error');
    toast(`${codice === 'F' ? 'Ferie' : 'Malattia'} salvata per ${nome}.`, 'success');
    await ricarica('sez-assenze');
  }

  async function eliminaAssenza(id) {
    const a = state.data.assenze.find(x => Number(x.id) === id);
    const testo = a ? `${a.nome}: ${NOMI_CODICI[String(a.codice).toUpperCase()] || a.codice} dal ${fmtLong(a.dal)} al ${fmtLong(a.al)}` : 'questa assenza';
    if (!confirm(`Vuoi eliminare ${testo}?`)) return;
    const { error } = await sb.from('assenze_sala').delete().eq('id', id);
    if (error) return toast('Errore: ' + error.message, 'error');
    toast('Eliminata.', 'success');
    await ricarica('sez-assenze');
  }

  // Ricarica i dati e torna alla stessa sezione
  async function ricarica(sezione) {
    await carica();
    vaiA(sezione);
  }

  async function salvaExtra(anno, mese, nome, input) {
    const raw = input.value.trim().replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
    const key = `${ymOf(anno, mese)}|${nome}`;
    try {
      if (raw === '') {
        const { error } = await sb.from('extra_sala').delete().match({ anno, mese, nome });
        if (error) throw error;
        state.idx.extraMap.delete(key);
        state.data.extra = state.data.extra.filter(e => !(e.anno === anno && e.mese === mese && e.nome === nome));
      } else {
        const importo = Number(raw);
        if (!Number.isFinite(importo)) { toast('Importo non valido: scrivi solo il numero, es. 150', 'error'); return; }
        const { error } = await sb.from('extra_sala').upsert({ anno, mese, nome, importo, updated_at: new Date().toISOString() }, { onConflict: 'anno,mese,nome' });
        if (error) throw error;
        state.idx.extraMap.set(key, importo);
        state.data.extra = state.data.extra.filter(e => !(e.anno === anno && e.mese === mese && e.nome === nome)).concat({ anno, mese, nome, importo });
      }
      input.classList.add('saved');
      toast(`Extra di ${nome} salvato.`, 'success');
      setTimeout(() => input.classList.remove('saved'), 1500);
    } catch (err) {
      toast('Extra non salvato: ' + err.message, 'error');
    }
  }

  // ---------------------------------------------------------------
  // Scheda persona
  // ---------------------------------------------------------------
  function apriPersona(nome) {
    const y = state.anno;
    const s = statsPersona(nome, dateAnno(y), Array.from({ length: 12 }, (_, i) => ymOf(y, i + 1)));
    const ch = barChart({ categories: MESI_BREVI, series: [{ name: 'Giorni lavorati', color: COL_PRANZO, values: s.mesi }], stacked: false, tipLabel: (i) => `${MESI[i]} ${y}` });
    const ass = (state.idx.assByName.get(nome) || []).slice().sort((a, b) => b.dal.localeCompare(a.dal));
    const kpi = (l, v) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-value">${v}</div></div>`;
    const bg = document.createElement('div');
    bg.className = 'cal-modal-bg cal-root';
    bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
    bg.innerHTML = `<div class="cal-modal">
      <div class="cal-modal-head"><h2>${esc(nome)} · anno ${y}</h2><button class="cal-btn" onclick="this.closest('.cal-modal-bg').remove()">Chiudi</button></div>
      <div class="kpi-grid">
        ${kpi('Giorni lavorati', s.giorni)}${kpi('Pranzi', s.pranzi)}${kpi('Cene', s.cene)}
        ${kpi('Ferie (giorni)', s.ferie)}${kpi('Malattia (giorni)', s.malattia)}${kpi('Extra', '€ ' + fmtEuro(s.extra))}
      </div>
      <div class="chart"><h3>Giorni lavorati mese per mese</h3>${ch}</div>
      <h3 style="margin-top:16px">Ferie e malattie</h3>
      ${ass.length ? ass.map(a => `<p class="day-other"><span class="leg-box ${codeClass(String(a.codice).toUpperCase())}">${esc(String(a.codice).toUpperCase())}</span> dal ${fmtLong(a.dal)} al ${fmtLong(a.al)} ${a.note && a.note !== NOTE_IMPORT ? '· ' + esc(a.note) : ''}</p>`).join('') : '<p class="cal-empty">Nessuna.</p>'}
    </div>`;
    document.body.appendChild(bg);
    bindTooltips(bg);
  }

  // ---------------------------------------------------------------
  // Excel e stampa
  // ---------------------------------------------------------------
  function scaricaExcel(nomeFile, foglio, righe) {
    if (typeof XLSX === 'undefined') return toast('Download Excel non disponibile.', 'error');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(righe), foglio.slice(0, 31));
    XLSX.writeFile(wb, nomeFile);
  }

  function esportaMese() {
    const m = state.mese, y = state.anno;
    const date = dateMese(y, m);
    const righe = [[MESI[m - 1].toUpperCase(), ...date.map(d => Number(d.slice(8))), 'PRANZI', 'CENE', 'GIORNI LAVORATI', 'RIPOSI', 'FERIE', 'MALATTIA', 'EXTRA']];
    for (const n of personeMese(y, m)) {
      const codes = date.map(d => codice(d, n));
      const c = (k) => codes.filter(x => x === k).length;
      righe.push([n, ...codes, c('M') + c('MS'), c('S') + c('MS'), c('M') + c('S') + c('MS'), c('R'), c('F'), c('B'), state.idx.extraMap.get(`${ymOf(y, m)}|${n}`) ?? '']);
    }
    scaricaExcel(`Sala ${MESI[m - 1]} ${y}.xlsx`, `${MESI[m - 1]} ${y}`, righe);
  }

  function esportaAnno() {
    const righe = [['NOME', ...MESI_BREVI, 'TOTALE GIORNI', 'PRANZI', 'CENE', 'FERIE', 'MALATTIA', 'EXTRA']];
    for (const r of righeAnno()) righe.push([r.nome, ...r.mesi, r.giorni, r.pranzi, r.cene, r.ferie, r.malattia, r.extra]);
    scaricaExcel(`Sala anno ${state.anno}.xlsx`, `Anno ${state.anno}`, righe);
  }

  // Stampa solo il calendario del mese, su un foglio orizzontale
  function stampa() {
    document.body.classList.add('print-mese');
    const fine = () => { document.body.classList.remove('print-mese'); window.removeEventListener('afterprint', fine); };
    window.addEventListener('afterprint', fine);
    window.print();
  }

  // ---------------------------------------------------------------
  // Navigazione
  // ---------------------------------------------------------------
  return {
    init, logout, apriPersona, salvaExtra, aggiungiAssenza, eliminaAssenza, esportaMese, esportaAnno, stampa,
    spostaMese(d) {
      let y = state.anno, m = state.mese + d;
      if (m < 1) { m = 12; y--; } else if (m > 12) { m = 1; y++; }
      state.anno = y; state.mese = m; render();
    },
    vaiOggi() {
      const o = oggiISO();
      state.anno = Number(o.slice(0, 4)); state.mese = Number(o.slice(5, 7));
      state.settimana = monday(o); state.giornoSel = null; render();
    },
    setPersona(v) { state.persona = v; render(); },
    setMese(v) { state.mese = Number(v); render(); },
    setAnno(v) { state.anno = Number(v); render(); },
    vai(e, id) { e.preventDefault(); vaiA(id, true); },
    setPeriodo(v) { state.periodo = v; render(); vaiA('sez-numeri'); },
    scegliGiorno(d) {
      state.giornoSel = d; state.settimana = monday(d); render();
      vaiA('sez-settimana', true);
    },
    spostaSettimana(n) { state.settimana = addDays(state.settimana, n); render(); vaiA('sez-settimana'); },
    questaSettimana() { state.settimana = monday(oggiISO()); render(); vaiA('sez-settimana'); },
    ordina(k) {
      state.sortAnno = { key: k, dir: state.sortAnno.key === k ? -state.sortAnno.dir : (k === 'nome' ? 1 : -1) };
      render(); vaiA('sez-anno');
    },
    async aggiorna() { state.setupError = null; await sincronizza(false); await carica(); }
  };
})();
