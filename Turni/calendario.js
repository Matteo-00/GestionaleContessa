// ===================================
// CALENDARIO.JS - Calendario Sala
// Storico turni, assenze, extra, riepiloghi e statistiche della sala.
// Accesso: solo manager_turni e super_admin.
// ===================================

const Calendario = (() => {

  const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
  const MESI_BREVI = ['GEN', 'FEB', 'MAR', 'APR', 'MAG', 'GIU', 'LUG', 'AGO', 'SET', 'OTT', 'NOV', 'DIC'];
  const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
  const GIORNI_INIZ = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
  const CODICI_NOTI = { F: 'Ferie', B: 'Malattia' };
  const COL_PRANZO = '#257de0';
  const COL_CENA = '#f47230';

  const state = {
    profile: null,
    anno: new Date().getFullYear(),
    mese: new Date().getMonth() + 1,   // 0 = tutto l'anno
    vista: 'mese',
    sel: new Set(),                     // persone selezionate (vuoto = tutte)
    soloAttivi: true,
    settimana: null,                    // lunedì (YYYY-MM-DD) per la vista settimana
    sortRiep: { key: 'giorni', dir: -1 },
    anni: [],
    syncInfo: '',
    setupError: null,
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
  const fmtShort = (s) => { const [, m, d] = s.split('-'); return `${d}/${m}`; };
  const fmtLong = (s) => { const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
  const todayISO = () => DateUtils.oggi();
  const fmtEuro = (n) => (Number(n) || 0).toLocaleString('it-IT', { maximumFractionDigits: 2 });
  const fmtNum = (n, dec = 0) => (Number(n) || 0).toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const isAdmin = (p) => p && (p.ruolo === 'manager_turni' || p.ruolo === 'super_admin');

  function toast(msg, type = 'info') {
    if (typeof showToast === 'function') showToast(msg, type); else alert(msg);
  }

  function isSetupError(err) {
    const m = String(err?.message || err || '');
    return /(storico_turni_sala|assenze_sala|extra_sala|is_turni_admin)/.test(m) && /(exist|find|schema cache|function)/i.test(m);
  }

  // Lettura di TUTTE le righe (Supabase restituisce al massimo 1000 righe per volta)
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
      return;
    }
    state.profile = profile;
    if (typeof AppState !== 'undefined') { AppState.user = user; AppState.profile = profile; }

    renderShell();
    await caricaAnni();
    await sincronizza(true);
    await caricaAnno();
  }

  function navbar() {
    const nome = esc(state.profile?.nome || '');
    return `
      <nav class="navbar cal-navbar">
        <div class="navbar-brand">
          <a class="cal-back" href="index.html" title="Torna ai Turni">←<span> Turni</span></a>
          <span class="navbar-title" style="margin-left:6px">📅 Calendario Sala</span>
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

  function renderShell() {
    document.getElementById('app').innerHTML = `
      ${navbar()}
      <div class="cal-root cal-page">
        <div id="calBanner"></div>
        <div class="cal-filters" id="calFilters"></div>
        <div class="cal-people" id="calPeople"></div>
        <div class="cal-tabs" id="calTabs"></div>
        <div id="calView">${loadingHtml()}</div>
      </div>
      <div class="cal-tooltip" id="calTooltip"></div>`;
    document.addEventListener('mousemove', moveTooltip);
  }

  const loadingHtml = () => `<div class="cal-card" style="text-align:center;padding:40px"><div style="width:32px;height:32px;margin:0 auto;border:3px solid #E0D8C8;border-top-color:#C4B89B;border-radius:50%;animation:spin .8s linear infinite"></div><p class="cal-muted" style="margin-top:10px">Caricamento…</p></div>`;

  // ---------------------------------------------------------------
  // Dati
  // ---------------------------------------------------------------
  async function caricaAnni() {
    const corrente = new Date().getFullYear();
    let primo = corrente, ultimo = corrente;
    try {
      const a = await sb.from('storico_turni_sala').select('data').order('data', { ascending: true }).limit(1);
      const b = await sb.from('storico_turni_sala').select('data').order('data', { ascending: false }).limit(1);
      if (a.error) throw a.error;
      if (a.data?.[0]) primo = Number(a.data[0].data.slice(0, 4));
      if (b.data?.[0]) ultimo = Number(b.data[0].data.slice(0, 4));
    } catch (err) {
      if (isSetupError(err)) state.setupError = err.message;
    }
    state.anni = [];
    for (let y = Math.min(primo, corrente); y <= Math.max(ultimo, corrente); y++) state.anni.push(y);
  }

  async function sincronizza(silenziosa) {
    if (state.setupError) return;
    try {
      const r = await StoricoSala.sincronizzaPubblicate();
      state.syncInfo = r.sessioni ? `Turni pubblicati dall'app aggiornati (${r.sessioni} settimane).` : '';
      if (!silenziosa) toast('Calendario aggiornato con i turni pubblicati.', 'success');
    } catch (err) {
      if (isSetupError(err)) state.setupError = err.message;
      else if (!silenziosa) toast('Sincronizzazione non riuscita: ' + err.message, 'error');
      console.warn('[Calendario] sync:', err);
    }
  }

  async function caricaAnno() {
    const v = document.getElementById('calView');
    if (v) v.innerHTML = loadingHtml();
    renderBanner();
    if (state.setupError) {
      renderFilters(); renderTabs();
      v.innerHTML = '';
      return;
    }
    const a = state.anno;
    const ini = `${a}-01-01`, fin = `${a}-12-31`;
    try {
      const [turni, assenze, extra] = await Promise.all([
        fetchAll(() => sb.from('storico_turni_sala').select('id,data,turno,nome').gte('data', ini).lte('data', fin).order('data').order('id')),
        fetchAll(() => sb.from('assenze_sala').select('*').lte('dal', fin).gte('al', ini).order('dal')),
        fetchAll(() => sb.from('extra_sala').select('*').eq('anno', a))
      ]);
      state.data = { turni, assenze, extra };
      costruisciIndici();
      if (!state.settimana || state.settimana.slice(0, 4) != a) state.settimana = settimanaDefault();
      render();
    } catch (err) {
      if (isSetupError(err)) { state.setupError = err.message; renderBanner(); v.innerHTML = ''; return; }
      v.innerHTML = `<div class="cal-banner error">Errore nel caricamento: ${esc(err.message)}</div>`;
    }
  }

  function costruisciIndici() {
    const { turni, assenze, extra } = state.data;
    const shifts = new Map();          // data|nome -> {p, c}
    const byDate = new Map();          // data -> {pranzo:[], cena:[]}
    const pubblicate = new Set();      // lunedì delle settimane con turni
    const attivi = new Set();          // mese|nome con turni o assenze
    const ordine = [];
    const visti = new Set();
    const add = (n) => { if (!visti.has(n)) { visti.add(n); ordine.push(n); } };

    for (const t of turni) {
      add(t.nome);
      const k = `${t.data}|${t.nome}`;
      const s = shifts.get(k) || { p: false, c: false };
      if (t.turno === 'pranzo') s.p = true; else s.c = true;
      shifts.set(k, s);
      const d = byDate.get(t.data) || { pranzo: [], cena: [] };
      d[t.turno].push(t.nome);
      byDate.set(t.data, d);
      pubblicate.add(monday(t.data));
      attivi.add(`${Number(t.data.slice(5, 7))}|${t.nome}`);
    }
    const assByName = new Map();
    for (const a of assenze) {
      add(a.nome);
      const l = assByName.get(a.nome) || [];
      l.push(a);
      assByName.set(a.nome, l);
      // mesi toccati dall'assenza (nell'anno visualizzato)
      for (let m = 1; m <= 12; m++) {
        const mi = iso(state.anno, m, 1), mf = iso(state.anno, m, daysInMonth(state.anno, m));
        if (a.dal <= mf && a.al >= mi) attivi.add(`${m}|${a.nome}`);
      }
    }
    const extraMap = new Map();
    for (const e of extra) { add(e.nome); extraMap.set(`${e.mese}|${e.nome}`, Number(e.importo) || 0); }

    state.idx = { shifts, byDate, pubblicate, attivi, assByName, extraMap, persone: ordine };
    // rimuove dalla selezione nomi che non esistono più
    for (const n of [...state.sel]) if (!visti.has(n)) state.sel.delete(n);
  }

  function codice(data, nome) {
    const I = state.idx;
    const s = I.shifts.get(`${data}|${nome}`);
    if (s) return s.p && s.c ? 'MS' : (s.p ? 'M' : 'S');
    const ass = I.assByName.get(nome);
    if (ass) for (const a of ass) if (a.dal <= data && a.al >= data) return String(a.codice || '').toUpperCase();
    if (I.pubblicate.has(monday(data)) && I.attivi.has(`${Number(data.slice(5, 7))}|${nome}`)) return 'R';
    return '';
  }

  const codeClass = (c) => ['M', 'S', 'MS', 'R', 'F', 'B'].includes(c) ? `code-${c}` : (c ? 'code-X' : '');
  const codeHtml = (c) => c ? `<span class="code ${codeClass(c)}">${esc(c)}</span>` : '';

  // Date del periodo selezionato (anno intero o mese)
  function datePeriodo() {
    const out = [];
    const mesi = state.mese ? [state.mese] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    for (const m of mesi) for (let d = 1; d <= daysInMonth(state.anno, m); d++) out.push(iso(state.anno, m, d));
    return out;
  }

  const personeFiltrate = () => state.idx.persone.filter(n => state.sel.size === 0 || state.sel.has(n));

  // Statistiche di una persona su un elenco di date
  function statsPersona(nome, date) {
    const s = { nome, giorni: 0, pranzi: 0, cene: 0, doppi: 0, punta: 0, riposi: 0, ferie: 0, malattia: 0, altro: 0, extra: 0, mesi: Array(12).fill(0) };
    for (const d of date) {
      const c = codice(d, nome);
      if (c === 'M' || c === 'S' || c === 'MS') {
        s.giorni++;
        s.mesi[Number(d.slice(5, 7)) - 1]++;
        if (c !== 'S') s.pranzi++;
        if (c !== 'M') s.cene++;
        if (c === 'MS') s.doppi++;
        if (dow(d) >= 5) s.punta++;
      } else if (c === 'R') s.riposi++;
      else if (c === 'F') s.ferie++;
      else if (c === 'B') s.malattia++;
      else if (c) s.altro++;
    }
    const mesi = state.mese ? [state.mese] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    for (const m of mesi) s.extra += state.idx.extraMap.get(`${m}|${nome}`) || 0;
    return s;
  }

  function settimanaDefault() {
    const oggi = todayISO();
    const lun = [...state.idx.pubblicate].sort();
    if (!lun.length) return monday(oggi.slice(0, 4) == state.anno ? oggi : iso(state.anno, 1, 1));
    const passate = lun.filter(l => l <= oggi);
    return passate.length ? passate[passate.length - 1] : lun[0];
  }

  // ---------------------------------------------------------------
  // Render generale
  // ---------------------------------------------------------------
  function render() {
    renderBanner();
    renderFilters();
    renderPeople();
    renderTabs();
    const v = document.getElementById('calView');
    if (!state.idx) return;
    if (state.vista === 'mese') v.innerHTML = vistaMese();
    else if (state.vista === 'settimana') v.innerHTML = vistaSettimana();
    else if (state.vista === 'riepilogo') v.innerHTML = vistaRiepilogo();
    else if (state.vista === 'statistiche') v.innerHTML = vistaStatistiche();
    else if (state.vista === 'assenze') v.innerHTML = vistaAssenze();
    bindTooltips(v);
  }

  function renderBanner() {
    const el = document.getElementById('calBanner');
    if (!el) return;
    if (state.setupError) {
      el.innerHTML = `<div class="cal-banner error">
        <b>Il calendario non è ancora attivo.</b> Mancano le tabelle nel database.<br>
        Su Supabase apri <b>SQL Editor</b>, incolla il contenuto del file <code>Turni/SQL_CALENDARIO_SALA.sql</code> e premi <b>Run</b>. Poi ricarica questa pagina.<br>
        <span class="cal-muted">Dettaglio: ${esc(state.setupError)}</span></div>`;
    } else el.innerHTML = '';
  }

  function renderFilters() {
    const el = document.getElementById('calFilters');
    if (!el) return;
    const anni = (state.anni.length ? state.anni : [state.anno]).map(y => `<option value="${y}" ${y === state.anno ? 'selected' : ''}>${y}</option>`).join('');
    const mesi = [`<option value="0" ${state.mese === 0 ? 'selected' : ''}>Tutto l'anno</option>`]
      .concat(MESI.map((m, i) => `<option value="${i + 1}" ${state.mese === i + 1 ? 'selected' : ''}>${m}</option>`)).join('');
    el.innerHTML = `
      <div class="cal-field"><label>Anno</label><select onchange="Calendario.setAnno(this.value)">${anni}</select></div>
      <div class="cal-field"><label>Mese</label><select onchange="Calendario.setMese(this.value)">${mesi}</select></div>
      <div class="cal-field"><label>Mostra</label>
        <select onchange="Calendario.setSoloAttivi(this.value)">
          <option value="1" ${state.soloAttivi ? 'selected' : ''}>Solo chi ha lavorato</option>
          <option value="0" ${!state.soloAttivi ? 'selected' : ''}>Tutte le persone</option>
        </select></div>
      <div class="cal-spacer"></div>
      <button class="cal-btn" onclick="Calendario.aggiorna()" title="Riprende i turni pubblicati dall'app e ricarica">🔄 Aggiorna</button>
      <span class="cal-muted" style="align-self:center">${esc(state.syncInfo)}</span>`;
  }

  function renderPeople() {
    const el = document.getElementById('calPeople');
    if (!el || !state.idx) return;
    const chips = state.idx.persone.map(n =>
      `<button class="cal-chip ${state.sel.has(n) ? 'on' : ''}" onclick="Calendario.togglePersona('${esc(n).replace(/'/g, "\\'")}')">${esc(n)}</button>`).join('');
    el.innerHTML = `<span class="cal-people-label">Persone:</span>
      <button class="cal-chip ghost ${state.sel.size === 0 ? 'on' : ''}" onclick="Calendario.tuttePersone()">Tutte</button>${chips}`;
  }

  function renderTabs() {
    const el = document.getElementById('calTabs');
    if (!el) return;
    const tabs = [['mese', '📅 Mese'], ['settimana', '🗓️ Settimana'], ['riepilogo', '📋 Riepilogo'], ['statistiche', '📈 Statistiche'], ['assenze', '🏖️ Ferie e assenze']];
    el.innerHTML = tabs.map(([k, l]) => `<button class="cal-tab ${state.vista === k ? 'active' : ''}" onclick="Calendario.setVista('${k}')">${l}</button>`).join('');
  }

  // ---------------------------------------------------------------
  // Vista MESE (griglia come il file TURNI FERIE)
  // ---------------------------------------------------------------
  function meseCorrenteVista() {
    if (state.mese) return state.mese;
    const oggi = todayISO();
    return Number(oggi.slice(0, 4)) === state.anno ? Number(oggi.slice(5, 7)) : 1;
  }

  function vistaMese() {
    const m = meseCorrenteVista();
    const y = state.anno;
    const nd = daysInMonth(y, m);
    const date = Array.from({ length: nd }, (_, i) => iso(y, m, i + 1));
    const oggi = todayISO();
    const I = state.idx;

    let persone = personeFiltrate();
    if (state.soloAttivi) persone = persone.filter(n => I.attivi.has(`${m}|${n}`) || I.extraMap.has(`${m}|${n}`));

    const head = date.map(d => {
      const g = dow(d);
      return `<th class="day ${g === 1 ? 'mon' : ''} ${d === oggi ? 'today' : ''}">${Number(d.slice(8))}<span class="dow">${GIORNI_INIZ[g - 1]}</span></th>`;
    }).join('');

    const countRow = (tipo, label) => `<tr class="count-row"><td class="sticky-col">${label}</td>${date.map(d => {
      const pub = I.pubblicate.has(monday(d));
      const n = pub ? (I.byDate.get(d)?.[tipo]?.length || 0) : '';
      return `<td class="${dow(d) === 1 ? 'mon' : ''}">${n}</td>`;
    }).join('')}<td colspan="8"></td></tr>`;

    const tot = { M: 0, S: 0, MS: 0, R: 0, B: 0, F: 0, gl: 0, extra: 0 };
    const righe = persone.map(n => {
      const c = { M: 0, S: 0, MS: 0, R: 0, B: 0, F: 0 };
      const celle = date.map(d => {
        const k = codice(d, n);
        if (k in c) c[k]++;
        const tip = k ? `<b>${esc(n)}</b><br>${GIORNI[dow(d) - 1]} ${fmtLong(d)}<br>${descrCodice(k)}` : '';
        return `<td class="${dow(d) === 1 ? 'mon' : ''}" ${tip ? `data-tip="${esc(tip)}"` : ''}>${codeHtml(k)}</td>`;
      }).join('');
      const gl = c.M + c.S + c.MS;
      const ex = I.extraMap.get(`${m}|${n}`);
      Object.keys(c).forEach(k => tot[k] += c[k]); tot.gl += gl; tot.extra += ex || 0;
      return `<tr>
        <td class="sticky-col person-link" onclick="Calendario.apriPersona('${esc(n).replace(/'/g, "\\'")}')">${esc(n)}</td>${celle}
        <td class="tot">${c.M}</td><td class="tot">${c.S}</td><td class="tot">${c.MS}</td><td class="tot">${c.R}</td>
        <td class="tot">${c.B}</td><td class="tot">${c.F}</td><td class="tot tot-glav">${gl}</td>
        <td class="tot tot-extra"><input class="extra-input" inputmode="decimal" value="${ex != null ? esc(String(ex).replace('.', ',')) : ''}"
             onchange="Calendario.salvaExtra(${m}, '${esc(n).replace(/'/g, "\\'")}', this)" placeholder="—"></td>
      </tr>`;
    }).join('');

    const nav = `
      <button class="cal-btn small" onclick="Calendario.spostaMese(-1)" ${m === 1 ? 'disabled' : ''}>‹</button>
      <h2>${MESI[m - 1]} ${y}</h2>
      <button class="cal-btn small" onclick="Calendario.spostaMese(1)" ${m === 12 ? 'disabled' : ''}>›</button>`;

    return `
      <div class="cal-card">
        <div class="cal-head">${nav}<div class="cal-spacer"></div>
          <button class="cal-btn small" onclick="Calendario.esportaMese()">⬇️ Excel</button>
          <button class="cal-btn small" onclick="window.print()">🖨️ Stampa</button>
        </div>
        ${persone.length ? `
        <div class="cal-scroll">
          <table class="cal-table">
            <thead><tr><th class="sticky-col">${MESI[m - 1].toUpperCase()}</th>${head}
              <th class="tot">M</th><th class="tot">S</th><th class="tot">MS</th><th class="tot">R</th><th class="tot">B</th><th class="tot">F</th>
              <th class="tot tot-glav">G.LAV.</th><th class="tot tot-extra">EXTRA €</th></tr></thead>
            <tbody>${countRow('pranzo', 'N. Pranzo')}${countRow('cena', 'N. Cena')}${righe}</tbody>
            <tfoot><tr><td class="sticky-col">TOTALE</td><td colspan="${nd}"></td>
              <td>${tot.M}</td><td>${tot.S}</td><td>${tot.MS}</td><td>${tot.R}</td><td>${tot.B}</td><td>${tot.F}</td>
              <td class="tot-glav">${tot.gl}</td><td class="tot-extra num">${fmtEuro(tot.extra)}</td></tr></tfoot>
          </table>
        </div>` : `<p class="cal-muted">Nessun dato per ${MESI[m - 1]} ${y}${state.sel.size ? ' con le persone selezionate' : ''}.</p>`}
        ${legenda()}
        <p class="cal-muted" style="margin-top:6px">Clicca un nome per la sua scheda. La colonna EXTRA si modifica direttamente (si salva da sola).</p>
      </div>`;
  }

  function descrCodice(k) {
    return ({ M: 'Pranzo', S: 'Cena', MS: 'Pranzo e cena', R: 'Riposo', F: 'Ferie', B: 'Malattia' })[k] || (k ? `Assenza (${esc(k)})` : '');
  }

  function legenda() {
    return `<div class="cal-legend">
      <span>${codeHtml('M')}Pranzo</span><span>${codeHtml('S')}Cena</span><span>${codeHtml('MS')}Pranzo e cena</span>
      <span>${codeHtml('R')}Riposo</span><span>${codeHtml('F')}Ferie</span><span>${codeHtml('B')}Malattia</span>
      <span class="cal-muted">R compare solo nelle settimane già pubblicate.</span></div>`;
  }

  // ---------------------------------------------------------------
  // Vista SETTIMANA (come il foglio SALA)
  // ---------------------------------------------------------------
  function vistaSettimana() {
    const lun = state.settimana;
    const dom = addDays(lun, 6);
    const I = state.idx;
    const sel = state.sel;
    const giorni = Array.from({ length: 7 }, (_, i) => addDays(lun, i));
    const pub = I.pubblicate.has(lun);
    const nomi = (arr) => arr && arr.length
      ? `<div class="week-names">${arr.map(n => `<span class="week-name ${sel.has(n) ? 'hl' : ''}">${esc(n)}</span>`).join('')}</div>`
      : `<div class="week-empty">—</div>`;
    const cards = giorni.map((d, i) => {
      const x = I.byDate.get(d);
      const chiuso = !x;
      return `<div class="week-day ${chiuso ? 'closed' : ''}">
        <h4>${GIORNI[i]} <small>${fmtShort(d)}</small></h4>
        <div class="week-shift"><div class="week-shift-title"><i style="background:${COL_PRANZO}"></i>Pranzo · ${x?.pranzo.length || 0}</div>${nomi(x?.pranzo)}</div>
        <div class="week-shift"><div class="week-shift-title"><i style="background:${COL_CENA}"></i>Cena · ${x?.cena.length || 0}</div>${nomi(x?.cena)}</div>
      </div>`;
    }).join('');
    return `
      <div class="cal-card">
        <div class="cal-head">
          <button class="cal-btn small" onclick="Calendario.spostaSettimana(-7)">‹</button>
          <h2>${fmtShort(lun)} – ${fmtLong(dom)}</h2>
          <button class="cal-btn small" onclick="Calendario.spostaSettimana(7)">›</button>
          <div class="cal-field" style="margin-left:6px"><input type="date" value="${lun}" onchange="Calendario.vaiSettimana(this.value)"></div>
          <div class="cal-spacer"></div>
          <button class="cal-btn small" onclick="window.print()">🖨️ Stampa</button>
        </div>
        ${pub ? '' : `<p class="cal-muted" style="margin-bottom:10px">Nessun turno salvato per questa settimana.</p>`}
        <div class="week-grid">${cards}</div>
        ${sel.size ? `<p class="cal-muted" style="margin-top:10px">Evidenziate in nero le persone selezionate.</p>` : ''}
      </div>`;
  }

  // ---------------------------------------------------------------
  // Vista RIEPILOGO (per persona)
  // ---------------------------------------------------------------
  function righeRiepilogo() {
    const date = datePeriodo();
    let righe = personeFiltrate().map(n => statsPersona(n, date));
    if (state.soloAttivi) righe = righe.filter(r => r.giorni || r.ferie || r.malattia || r.altro || r.extra);
    const { key, dir } = state.sortRiep;
    righe.sort((a, b) => {
      const va = key.startsWith('m') && key !== 'malattia' ? a.mesi[Number(key.slice(1))] : a[key];
      const vb = key.startsWith('m') && key !== 'malattia' ? b.mesi[Number(key.slice(1))] : b[key];
      if (typeof va === 'string') return dir * va.localeCompare(vb, 'it');
      return dir * ((va || 0) - (vb || 0)) || a.nome.localeCompare(b.nome, 'it');
    });
    return righe;
  }

  function vistaRiepilogo() {
    const righe = righeRiepilogo();
    const anno = !state.mese;
    const col = (key, label, cls = '') => {
      const on = state.sortRiep.key === key;
      return `<th class="sortable ${cls}" onclick="Calendario.ordina('${key}')">${label}${on ? (state.sortRiep.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    };
    const mesiHead = anno ? MESI_BREVI.map((m, i) => col('m' + i, m)).join('') : '';
    const T = { giorni: 0, pranzi: 0, cene: 0, doppi: 0, punta: 0, riposi: 0, ferie: 0, malattia: 0, altro: 0, extra: 0, mesi: Array(12).fill(0) };
    const body = righe.map(r => {
      Object.keys(T).forEach(k => { if (k === 'mesi') r.mesi.forEach((v, i) => T.mesi[i] += v); else T[k] += r[k]; });
      const pct = r.giorni ? Math.round(r.punta / r.giorni * 100) + '%' : '—';
      return `<tr>
        <td class="sticky-col person-link" onclick="Calendario.apriPersona('${esc(r.nome).replace(/'/g, "\\'")}')">${esc(r.nome)}</td>
        ${anno ? r.mesi.map(v => `<td>${v || ''}</td>`).join('') : ''}
        <td class="tot tot-glav">${r.giorni}</td><td>${r.pranzi}</td><td>${r.cene}</td><td>${r.doppi}</td>
        <td>${r.punta} <span class="cal-muted">(${pct})</span></td><td>${r.riposi}</td>
        <td>${r.ferie || ''}</td><td>${r.malattia || ''}</td><td>${r.altro || ''}</td>
        <td class="tot-extra num">${r.extra ? fmtEuro(r.extra) : ''}</td>
      </tr>`;
    }).join('');
    const periodo = state.mese ? `${MESI[state.mese - 1]} ${state.anno}` : `Anno ${state.anno}`;
    return `
      <div class="cal-card">
        <div class="cal-head"><h2>Riepilogo · ${periodo}</h2><div class="cal-spacer"></div>
          <button class="cal-btn small" onclick="Calendario.esportaRiepilogo()">⬇️ Excel</button>
          <button class="cal-btn small" onclick="window.print()">🖨️ Stampa</button></div>
        ${righe.length ? `<div class="cal-scroll"><table class="cal-table">
          <thead><tr>${col('nome', 'NOME', 'sticky-col')}${mesiHead}
            ${col('giorni', 'GIORNI LAV.', 'tot-glav')}${col('pranzi', 'PRANZI')}${col('cene', 'CENE')}${col('doppi', 'DOPPI')}
            ${col('punta', 'VEN-DOM')}${col('riposi', 'RIPOSI')}${col('ferie', 'FERIE')}${col('malattia', 'MALATTIA')}${col('altro', 'ALTRO')}
            ${col('extra', 'EXTRA €', 'tot-extra')}</tr></thead>
          <tbody>${body}</tbody>
          <tfoot><tr><td class="sticky-col">TOTALE</td>${anno ? T.mesi.map(v => `<td>${v}</td>`).join('') : ''}
            <td class="tot-glav">${T.giorni}</td><td>${T.pranzi}</td><td>${T.cene}</td><td>${T.doppi}</td><td>${T.punta}</td><td>${T.riposi}</td>
            <td>${T.ferie}</td><td>${T.malattia}</td><td>${T.altro}</td><td class="tot-extra num">${fmtEuro(T.extra)}</td></tr></tfoot>
        </table></div>` : `<p class="cal-muted">Nessun dato nel periodo.</p>`}
        <p class="cal-muted" style="margin-top:8px">Giorni lavorati = giorni con almeno un turno (pranzo e cena nello stesso giorno contano 1, e sono nei DOPPI). VEN-DOM = giorni lavorati di venerdì, sabato o domenica. Clicca sulle intestazioni per ordinare.</p>
      </div>`;
  }

  // ---------------------------------------------------------------
  // Vista STATISTICHE
  // ---------------------------------------------------------------
  function vistaStatistiche() {
    const date = datePeriodo();
    const I = state.idx;
    const persone = personeFiltrate();
    const setP = new Set(persone);
    const tutte = state.sel.size === 0;
    const stats = persone.map(n => statsPersona(n, date)).filter(s => s.giorni || s.ferie || s.malattia || s.extra);
    const lavorato = stats.filter(s => s.giorni > 0);

    let pranzi = 0, cene = 0, giorniPers = 0, ferie = 0, malattia = 0, extra = 0;
    stats.forEach(s => { pranzi += s.pranzi; cene += s.cene; giorniPers += s.giorni; ferie += s.ferie; malattia += s.malattia; extra += s.extra; });

    // Media persone per servizio (sui giorni con quel servizio aperto)
    let giorniP = 0, totP = 0, giorniC = 0, totC = 0, maxG = null;
    for (const d of date) {
      const x = I.byDate.get(d);
      if (!x) continue;
      const p = tutte ? x.pranzo.length : x.pranzo.filter(n => setP.has(n)).length;
      const c = tutte ? x.cena.length : x.cena.filter(n => setP.has(n)).length;
      if (x.pranzo.length) { giorniP++; totP += p; }
      if (x.cena.length) { giorniC++; totC += c; }
      if (!maxG || p + c > maxG.n) maxG = { d, n: p + c };
    }

    const kpi = (label, value, note = '') => `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${note ? `<div class="kpi-note">${note}</div>` : ''}</div>`;
    const periodo = state.mese ? `${MESI[state.mese - 1]} ${state.anno}` : `anno ${state.anno}`;
    const chi = tutte ? 'tutta la sala' : `${persone.length} ${persone.length === 1 ? 'persona' : 'persone'} selezionate`;

    // Grafico 1: servizi per mese (o per giorno se è selezionato un mese)
    let cat, vp, vc, titolo1;
    if (state.mese) {
      cat = date.map(d => String(Number(d.slice(8))));
      vp = date.map(d => { const x = I.byDate.get(d); return x ? (tutte ? x.pranzo.length : x.pranzo.filter(n => setP.has(n)).length) : 0; });
      vc = date.map(d => { const x = I.byDate.get(d); return x ? (tutte ? x.cena.length : x.cena.filter(n => setP.has(n)).length) : 0; });
      titolo1 = `Persone in servizio per giorno · ${MESI[state.mese - 1]}`;
    } else {
      cat = MESI_BREVI.slice();
      vp = Array(12).fill(0); vc = Array(12).fill(0);
      for (const d of date) {
        const x = I.byDate.get(d); if (!x) continue;
        const m = Number(d.slice(5, 7)) - 1;
        vp[m] += tutte ? x.pranzo.length : x.pranzo.filter(n => setP.has(n)).length;
        vc[m] += tutte ? x.cena.length : x.cena.filter(n => setP.has(n)).length;
      }
      titolo1 = `Turni per mese (persone × servizi) · ${state.anno}`;
    }
    const tipLabel1 = state.mese ? (i) => `${GIORNI[dow(date[i]) - 1]} ${fmtLong(date[i])}` : (i) => `${MESI[i]} ${state.anno}`;
    const ch1 = barChart({ categories: cat, series: [{ name: 'Pranzo', color: COL_PRANZO, values: vp }, { name: 'Cena', color: COL_CENA, values: vc }], stacked: true, tipLabel: tipLabel1, labelEvery: state.mese ? 2 : 1 });

    // Grafico 2: media persone per giorno della settimana
    const sp = Array(7).fill(0), np = Array(7).fill(0), sc = Array(7).fill(0), nc = Array(7).fill(0);
    for (const d of date) {
      const x = I.byDate.get(d); if (!x) continue;
      const g = dow(d) - 1;
      if (x.pranzo.length) { np[g]++; sp[g] += tutte ? x.pranzo.length : x.pranzo.filter(n => setP.has(n)).length; }
      if (x.cena.length) { nc[g]++; sc[g] += tutte ? x.cena.length : x.cena.filter(n => setP.has(n)).length; }
    }
    const ap = sp.map((v, i) => np[i] ? +(v / np[i]).toFixed(1) : 0);
    const ac = sc.map((v, i) => nc[i] ? +(v / nc[i]).toFixed(1) : 0);
    const ch2 = barChart({ categories: GIORNI.map(g => g.slice(0, 3)), series: [{ name: 'Pranzo', color: COL_PRANZO, values: ap }, { name: 'Cena', color: COL_CENA, values: ac }], stacked: false, decimals: 1, tipLabel: (i) => `${GIORNI[i]} · media sui giorni aperti` });

    // Grafico 3: giorni lavorati per persona
    const perGiorni = lavorato.slice().sort((a, b) => b.giorni - a.giorni);
    const ch3 = hBarChart(perGiorni.map(s => ({ label: s.nome, value: s.giorni, tip: `<b>${esc(s.nome)}</b><br>${s.giorni} giorni lavorati<br>${s.pranzi} pranzi · ${s.cene} cene · ${s.doppi} doppi` })), COL_PRANZO, (v) => fmtNum(v));

    // Grafico 4: quota ven-sab-dom
    const perPunta = lavorato.filter(s => s.giorni >= 3).map(s => ({ ...s, q: s.punta / s.giorni })).sort((a, b) => b.q - a.q);
    const ch4 = hBarChart(perPunta.map(s => ({ label: s.nome, value: Math.round(s.q * 100), tip: `<b>${esc(s.nome)}</b><br>${s.punta} giorni su ${s.giorni} di venerdì, sabato o domenica (${Math.round(s.q * 100)}%)` })), COL_PRANZO, (v) => v + '%', 100);

    return `
      <div class="kpi-grid">
        ${kpi('Giorni lavorati', fmtNum(giorniPers), `${chi} · ${periodo}`)}
        ${kpi('Pranzi / Cene', `${fmtNum(pranzi)} / ${fmtNum(cene)}`, 'turni coperti')}
        ${kpi('Persone che hanno lavorato', fmtNum(lavorato.length))}
        ${kpi('Media a pranzo', fmtNum(giorniP ? totP / giorniP : 0, 1), `su ${giorniP} pranzi aperti`)}
        ${kpi('Media a cena', fmtNum(giorniC ? totC / giorniC : 0, 1), `su ${giorniC} cene aperte`)}
        ${kpi('Giorno più pieno', maxG ? `${maxG.n}` : '—', maxG ? `${GIORNI[dow(maxG.d) - 1]} ${fmtLong(maxG.d)}` : '')}
        ${kpi('Ferie / Malattia', `${fmtNum(ferie)} / ${fmtNum(malattia)}`, 'giorni')}
        ${kpi('Extra', '€ ' + fmtEuro(extra), periodo)}
      </div>
      <div class="charts-grid">
        <div class="cal-card chart"><h3>${titolo1}</h3><div class="cal-sub">Quante persone hanno coperto pranzo e cena.</div>${ch1}</div>
        <div class="cal-card chart"><h3>Media persone per giorno della settimana</h3><div class="cal-sub">Solo i giorni in cui il servizio era aperto.</div>${ch2}</div>
        <div class="cal-card chart"><h3>Giorni lavorati per persona</h3><div class="cal-sub">${periodo}</div>${ch3}</div>
        <div class="cal-card chart"><h3>Quota di venerdì, sabato e domenica</h3><div class="cal-sub">Su 100 giorni lavorati, quanti nei giorni di punta (chi ha almeno 3 giorni).</div>${ch4}</div>
      </div>`;
  }

  // ---------------------------------------------------------------
  // Grafici SVG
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
  function rightRounded(x, y, w, h, r) {
    if (w <= 0) return '';
    r = Math.min(r, h / 2, w);
    return `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`;
  }

  function barChart({ categories, series, stacked, decimals = 0, tipLabel, labelEvery = 1 }) {
    const W = 640, H = 260, L = 36, R = 8, T = 10, B = 26;
    const n = categories.length;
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
    const legend = `<div class="chart-legend">${series.map(se => `<span><i style="background:${se.color}"></i>${se.name}</span>`).join('')}</div>`;
    const table = `<details><summary class="chart-table-toggle">Mostra i numeri</summary><div class="cal-scroll" style="max-height:240px;margin-top:6px"><table class="cal-table"><thead><tr><th class="sticky-col"></th>${series.map(se => `<th>${se.name}</th>`).join('')}</tr></thead><tbody>${categories.map((c, i) => `<tr><td class="sticky-col">${esc(tipLabel ? tipLabel(i) : c)}</td>${series.map(se => `<td>${fmtNum(se.values[i], decimals)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    return `${legend}<svg viewBox="0 0 ${W} ${H}" role="img"><g class="axis">${g}</g>${bars}</svg>${table}`;
  }

  function hBarChart(items, color, fmt, fixedMax) {
    if (!items.length) return `<p class="cal-muted">Nessun dato.</p>`;
    const max = fixedMax || niceMax(Math.max(...items.map(i => i.value)));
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
  // Vista ASSENZE
  // ---------------------------------------------------------------
  function vistaAssenze() {
    const persone = state.idx.persone;
    const lista = state.data.assenze
      .filter(a => state.sel.size === 0 || state.sel.has(a.nome))
      .filter(a => !state.mese || (a.dal <= iso(state.anno, state.mese, daysInMonth(state.anno, state.mese)) && a.al >= iso(state.anno, state.mese, 1)))
      .sort((a, b) => b.dal.localeCompare(a.dal));
    const giorni = (a) => Math.round((toDate(a.al) - toDate(a.dal)) / 86400000) + 1;
    const oggi = todayISO();
    return `
      <div class="cal-card">
        <h3>Aggiungi ferie, malattia o altra assenza</h3>
        <div class="cal-sub">Compare da sola nel mese, nel riepilogo e nelle statistiche.</div>
        <div class="ass-form">
          <div class="cal-field"><label>Persona</label>
            <input list="calPersoneList" id="assNome" placeholder="Nome" autocomplete="off">
            <datalist id="calPersoneList">${persone.map(n => `<option value="${esc(n)}">`).join('')}</datalist></div>
          <div class="cal-field"><label>Dal</label><input type="date" id="assDal" value="${oggi}"></div>
          <div class="cal-field"><label>Al</label><input type="date" id="assAl" value="${oggi}"></div>
          <div class="cal-field"><label>Tipo</label>
            <select id="assCodice"><option value="F">F · Ferie</option><option value="B">B · Malattia</option><option value="BO">BO</option><option value="ALTRO">Altro…</option></select></div>
          <div class="cal-field note"><label>Note</label><input id="assNote" placeholder="facoltativo"></div>
          <button class="cal-btn primary" onclick="Calendario.aggiungiAssenza()">➕ Aggiungi</button>
        </div>
      </div>
      <div class="cal-card">
        <h3>Assenze ${state.mese ? `· ${MESI[state.mese - 1]} ` : ''}${state.anno}</h3>
        ${lista.length ? `<div class="cal-scroll"><table class="cal-table">
          <thead><tr><th class="sticky-col">NOME</th><th>TIPO</th><th>DAL</th><th>AL</th><th>GIORNI</th><th>NOTE</th><th></th></tr></thead>
          <tbody>${lista.map(a => `<tr>
            <td class="sticky-col">${esc(a.nome)}</td><td>${codeHtml(String(a.codice).toUpperCase())} ${esc(CODICI_NOTI[String(a.codice).toUpperCase()] || '')}</td>
            <td>${fmtLong(a.dal)}</td><td>${fmtLong(a.al)}</td><td>${giorni(a)}</td>
            <td style="text-align:left">${esc(a.note || '')}</td>
            <td><button class="cal-btn small danger" onclick="Calendario.eliminaAssenza(${Number(a.id)})">Elimina</button></td></tr>`).join('')}</tbody>
        </table></div>` : `<p class="cal-muted">Nessuna assenza registrata nel periodo.</p>`}
      </div>`;
  }

  async function aggiungiAssenza() {
    const nome = StoricoSala.normalizza(document.getElementById('assNome').value);
    const dal = document.getElementById('assDal').value;
    const al = document.getElementById('assAl').value;
    let codice = document.getElementById('assCodice').value;
    const note = document.getElementById('assNote').value.trim();
    if (codice === 'ALTRO') {
      codice = (prompt('Codice da usare (es. P = permesso):') || '').trim().toUpperCase();
      if (!codice) return;
    }
    if (!nome || !dal || !al) return toast('Compila persona e date.', 'error');
    if (al < dal) return toast('La data "Al" deve essere uguale o dopo "Dal".', 'error');
    const { error } = await sb.from('assenze_sala').insert({ nome, dal, al, codice, note: note || null });
    if (error) return toast('Errore: ' + error.message, 'error');
    toast('Assenza aggiunta.', 'success');
    await caricaAnno();
  }

  async function eliminaAssenza(id) {
    if (!confirm('Eliminare questa assenza?')) return;
    const { error } = await sb.from('assenze_sala').delete().eq('id', id);
    if (error) return toast('Errore: ' + error.message, 'error');
    toast('Assenza eliminata.', 'success');
    await caricaAnno();
  }

  async function salvaExtra(mese, nome, input) {
    const raw = input.value.trim().replace(/\./g, '').replace(',', '.');
    const key = `${mese}|${nome}`;
    try {
      if (raw === '') {
        const { error } = await sb.from('extra_sala').delete().match({ anno: state.anno, mese, nome });
        if (error) throw error;
        state.idx.extraMap.delete(key);
        state.data.extra = state.data.extra.filter(e => !(e.mese === mese && e.nome === nome));
      } else {
        const importo = Number(raw);
        if (!Number.isFinite(importo)) { toast('Importo non valido.', 'error'); return; }
        const { error } = await sb.from('extra_sala').upsert({ anno: state.anno, mese, nome, importo, updated_at: new Date().toISOString() }, { onConflict: 'anno,mese,nome' });
        if (error) throw error;
        state.idx.extraMap.set(key, importo);
        state.data.extra = state.data.extra.filter(e => !(e.mese === mese && e.nome === nome)).concat({ anno: state.anno, mese, nome, importo });
      }
      input.classList.add('saved');
      setTimeout(() => input.classList.remove('saved'), 1200);
    } catch (err) {
      toast('Extra non salvato: ' + err.message, 'error');
    }
  }

  // ---------------------------------------------------------------
  // Scheda persona
  // ---------------------------------------------------------------
  function apriPersona(nome) {
    const date = [];
    for (let m = 1; m <= 12; m++) for (let d = 1; d <= daysInMonth(state.anno, m); d++) date.push(iso(state.anno, m, d));
    const s = statsPersona(nome, date);
    let extraAnno = 0;
    for (let m = 1; m <= 12; m++) extraAnno += state.idx.extraMap.get(`${m}|${nome}`) || 0;
    const ch = barChart({ categories: MESI_BREVI, series: [{ name: 'Giorni lavorati', color: COL_PRANZO, values: s.mesi }], stacked: false, tipLabel: (i) => `${MESI[i]} ${state.anno}` });
    const ass = (state.idx.assByName.get(nome) || []).slice().sort((a, b) => b.dal.localeCompare(a.dal));
    const ultimi = state.data.turni.filter(t => t.nome === nome).slice(-12).reverse();
    const kpi = (l, v) => `<div class="kpi"><div class="kpi-label">${l}</div><div class="kpi-value">${v}</div></div>`;
    const bg = document.createElement('div');
    bg.className = 'cal-modal-bg cal-root';
    bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
    bg.innerHTML = `<div class="cal-modal">
      <div class="cal-modal-head"><h2>${esc(nome)} · ${state.anno}</h2><button class="cal-btn small" onclick="this.closest('.cal-modal-bg').remove()">Chiudi</button></div>
      <div class="kpi-grid">
        ${kpi('Giorni lavorati', s.giorni)}${kpi('Pranzi / Cene', `${s.pranzi} / ${s.cene}`)}${kpi('Doppi', s.doppi)}
        ${kpi('Ven-Dom', s.giorni ? `${s.punta} (${Math.round(s.punta / s.giorni * 100)}%)` : '0')}
        ${kpi('Ferie / Malattia', `${s.ferie} / ${s.malattia}`)}${kpi('Extra', '€ ' + fmtEuro(extraAnno))}
      </div>
      <div class="cal-card chart"><h3>Giorni lavorati per mese</h3>${ch}</div>
      <div class="cal-card"><h3>Ultimi turni</h3>${ultimi.length ? `<div class="week-names">${ultimi.map(t => `<span class="week-name">${GIORNI[dow(t.data) - 1].slice(0, 3)} ${fmtShort(t.data)} · ${t.turno}</span>`).join('')}</div>` : '<p class="cal-muted">Nessun turno.</p>'}</div>
      <div class="cal-card"><h3>Assenze</h3>${ass.length ? ass.map(a => `<div style="font-size:13px;margin:4px 0">${codeHtml(String(a.codice).toUpperCase())} ${fmtLong(a.dal)} → ${fmtLong(a.al)} ${a.note ? '· ' + esc(a.note) : ''}</div>`).join('') : '<p class="cal-muted">Nessuna.</p>'}</div>
    </div>`;
    document.body.appendChild(bg);
    bindTooltips(bg);
  }

  // ---------------------------------------------------------------
  // Export Excel
  // ---------------------------------------------------------------
  function scaricaExcel(nomeFile, foglio, righe) {
    if (typeof XLSX === 'undefined') return toast('Export Excel non disponibile.', 'error');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(righe), foglio.slice(0, 31));
    XLSX.writeFile(wb, nomeFile);
  }

  function esportaMese() {
    const m = meseCorrenteVista(), y = state.anno;
    const nd = daysInMonth(y, m);
    const date = Array.from({ length: nd }, (_, i) => iso(y, m, i + 1));
    let persone = personeFiltrate();
    if (state.soloAttivi) persone = persone.filter(n => state.idx.attivi.has(`${m}|${n}`) || state.idx.extraMap.has(`${m}|${n}`));
    const righe = [[MESI[m - 1].toUpperCase(), ...date.map(d => Number(d.slice(8))), 'M', 'S', 'MS', 'R', 'B', 'F', 'G.LAV.', 'EXTRA']];
    for (const n of persone) {
      const codes = date.map(d => codice(d, n));
      const c = (k) => codes.filter(x => x === k).length;
      righe.push([n, ...codes, c('M'), c('S'), c('MS'), c('R'), c('B'), c('F'), c('M') + c('S') + c('MS'), state.idx.extraMap.get(`${m}|${n}`) ?? '']);
    }
    scaricaExcel(`Sala ${MESI[m - 1]} ${y}.xlsx`, `${MESI[m - 1]} ${y}`, righe);
  }

  function esportaRiepilogo() {
    const anno = !state.mese;
    const righe = [['NOME', ...(anno ? MESI_BREVI : []), 'GIORNI LAV.', 'PRANZI', 'CENE', 'DOPPI', 'VEN-DOM', 'RIPOSI', 'FERIE', 'MALATTIA', 'ALTRO', 'EXTRA']];
    for (const r of righeRiepilogo()) righe.push([r.nome, ...(anno ? r.mesi : []), r.giorni, r.pranzi, r.cene, r.doppi, r.punta, r.riposi, r.ferie, r.malattia, r.altro, r.extra]);
    const p = state.mese ? `${MESI[state.mese - 1]} ${state.anno}` : `${state.anno}`;
    scaricaExcel(`Riepilogo sala ${p}.xlsx`, `Riepilogo ${p}`, righe);
  }

  // ---------------------------------------------------------------
  // Azioni (chiamate dall'HTML)
  // ---------------------------------------------------------------
  return {
    init, logout, apriPersona, salvaExtra, aggiungiAssenza, eliminaAssenza, esportaMese, esportaRiepilogo,
    setAnno(v) { state.anno = Number(v); state.settimana = null; caricaAnno(); },
    setMese(v) { state.mese = Number(v); render(); },
    setSoloAttivi(v) { state.soloAttivi = v === '1'; render(); },
    setVista(v) { state.vista = v; render(); },
    togglePersona(n) { state.sel.has(n) ? state.sel.delete(n) : state.sel.add(n); render(); },
    tuttePersone() { state.sel.clear(); render(); },
    spostaMese(d) { state.mese = Math.min(12, Math.max(1, meseCorrenteVista() + d)); render(); },
    spostaSettimana(d) {
      const nuova = addDays(state.settimana, d);
      if (Number(nuova.slice(0, 4)) !== state.anno && Number(addDays(nuova, 6).slice(0, 4)) !== state.anno) {
        state.anno = Number(nuova.slice(0, 4)); state.settimana = nuova;
        if (!state.anni.includes(state.anno)) state.anni.push(state.anno), state.anni.sort();
        caricaAnno(); return;
      }
      state.settimana = nuova; render();
    },
    vaiSettimana(v) { if (!v) return; state.settimana = monday(v); if (Number(v.slice(0, 4)) !== state.anno) { state.anno = Number(v.slice(0, 4)); caricaAnno(); } else render(); },
    ordina(k) { state.sortRiep = { key: k, dir: state.sortRiep.key === k ? -state.sortRiep.dir : (k === 'nome' ? 1 : -1) }; render(); },
    async aggiorna() { await sincronizza(false); await caricaAnni(); await caricaAnno(); }
  };
})();
