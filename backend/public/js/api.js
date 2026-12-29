/* Couche de données : un seul objet `Data` pour toute l'interface.
   - mode « demo » : moteur local (sim.js), utilisé quand le backend ne répond pas ;
   - mode « live » : routes réelles du backend (voir README pour les routes à ajouter). */
(function () {
  'use strict';
  const subs = new Set();
  const notify = k => subs.forEach(f => { try { f(k); } catch (e) { console.error(e); } });
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* stockage indisponible */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignoré */ } }
  };
  window.Store = store;

  const Data = {
    kind: 'demo', sim: null, token: store.get('token', ''), cfg: Object.assign({}, CFG.defaults), lastError: '',
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },

    async boot(forceDemo) {
      const base = store.get('apiBase', CFG.apiBase);
      let live = false;
      if (!forceDemo && store.get('source', 'auto') !== 'demo') {
        try {
          const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 1800);
          const r = await fetch(base + '/health', { signal: ctl.signal }); clearTimeout(to);
          live = r.ok;
        } catch (e) { live = false; }
      }
      if (live) { this.kind = 'live'; this.base = base; this.startLive(); }
      else {
        this.kind = 'demo'; this.sim = window.createSim(); this.cfg = this.sim.cfg;
        Object.assign(this.sim.cfg, JSON.parse(store.get('cfg', '{}')));
        this.sim.subscribe(k => notify(k)); this.sim.start();
      }
      return this.kind;
    },

    /* ----- lectures ----- */
    nowMs() { return this.kind === 'demo' ? this.sim.now : Date.now(); },
    snapshot() { return this.kind === 'demo' ? this.sim.srv.snap : this.live.snap; },
    online() { return this.kind === 'demo' ? this.sim.srv.online : (this.live.snap ? this.live.snap.online : false); },
    alerts() { return this.kind === 'demo' ? this.sim.alerts : this.live.alerts; },
    events() { return this.kind === 'demo' ? this.sim.events : this.live.events; },
    history() { return this.kind === 'demo' ? this.sim.history : this.live.history; },

    /* ----- actions ----- */
    liveId(k) { const d = { pompe1: 'pompe_1', pompe2: 'pompe_2', ev1: 'vanne_1', ev2: 'vanne_2', ev3: 'vanne_3' }; return (this.live && this.live.ids && this.live.ids[k]) || d[k]; },
    async command(target, action) {
      if (this.kind === 'demo') { const r = this.sim.command(target, action); notify('tick'); return r; }
      const isEV = target.startsWith('ev'), id = this.liveId(target);
      return this.post(isEV ? '/api/electrovannes/' + id + '/etat' : '/api/pompes/' + id + '/etat', { etat: action === 'on' ? (isEV ? 'ouverte' : 'ON') : (isEV ? 'fermé' : 'OFF') });
    },
    async setMode(m) {
      if (this.kind === 'demo') { const r = this.sim.setMode(m); notify('tick'); return r; }
      return this.post('/api/mode', { mode: m });
    },
    async forcedDrain() {
      if (this.kind === 'demo') { const r = this.sim.forcedDrain(); notify('tick'); return r; }
      return this.post('/api/commandes', { cible: 'vidage_force', action: 'demarrer' });
    },
    async bottleEmptied() {
      if (this.kind === 'demo') { const r = this.sim.bottleEmptied(); notify('tick'); return r; }
      return this.post('/api/bouteille/videe', {});
    },
    async ackAlert(id) {
      if (this.kind === 'demo') { this.sim.ack(id); notify('tick'); return { ok: true }; }
      return this.post('/api/alertes/' + id + '/acquitter', {});
    },
    async saveConfig(c) {
      Object.assign(this.cfg, c);
      if (this.kind === 'demo') { store.set('cfg', JSON.stringify(this.cfg)); notify('tick'); return { ok: true }; }
      return this.post('/api/configuration', c);
    },
    resetConfig() { Object.keys(this.cfg).forEach(k => delete this.cfg[k]); Object.assign(this.cfg, CFG.defaults); store.del('cfg'); },

    /* ----- mode réel ----- */
    async post(url, body) {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 10000);
      try {
        const r = await fetch(this.base + url, { method: 'POST', signal: ctl.signal, headers: Object.assign({ 'Content-Type': 'application/json' }, this.token ? { Authorization: 'Bearer ' + this.token } : {}), body: JSON.stringify(body) });
        let j = {}; try { j = await r.json(); } catch (e) { /* corps vide */ }
        if (r.status === 401 || r.status === 403) { notify('auth'); return { ok: false, msg: 'Connexion requise : jeton absent ou expiré' }; }
        if (!r.ok) return { ok: false, msg: j.message || ('Erreur ' + r.status + (r.status === 404 ? ' : route absente du backend (voir README)' : '')) };
        this.pollNow(); this.pollAlerts(); return { ok: true, msg: j.message };
      } catch (e) { return { ok: false, msg: 'Backend injoignable' }; } finally { clearTimeout(to); }
    },
    // CORRECTION : toute lecture a un délai maximal ; une requête bloquée ne fige plus la page
    async get(url, delai) {
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), delai || 3000);
      try {
        const r = await fetch(this.base + url, { signal: ctl.signal, headers: this.token ? { Authorization: 'Bearer ' + this.token } : {} });
        if (!r.ok) { const e = new Error(url + ' ' + r.status); e.status = r.status; throw e; } return await r.json();
      } finally { clearTimeout(to); }
    },
    startLive() {
      this.live = { snap: null, alerts: [], events: [], history: [], noEtat: false, ids: {}, lastSig: '', dernierOk: Date.now(), etatEnCours: false, alertesEnCours: false, histoEnCours: false };
      this.get('/api/configuration').then(c => Object.assign(this.cfg, c)).catch(() => { });
      this.loadHistory(); this.pollNow(); this.pollAlerts();
      this.liveTimer = setInterval(() => this.pollNow(), CFG.pollMs); this.histTimer = setInterval(() => this.loadHistory(), 30000);
      this.alertTimer = setInterval(() => this.pollAlerts(), 4000);
    },
    async loadHistory() {
      const L = this.live;
      if (L.noEtat || L.histoEnCours) return;
      L.histoEnCours = true;
      try { const h = await this.get('/api/historique?limite=2000', 15000); if (Array.isArray(h)) L.history = h; } catch (e) { /* historique indisponible */ }
      L.histoEnCours = false;
    },
    // CORRECTION : l'état (en mémoire du serveur) est affiché dès sa réception, sans attendre les alertes (Firestore, plus lent)
    async pollNow() {
      const L = this.live;
      if (L.etatEnCours) return;                                  // jamais deux lectures en même temps
      L.etatEnCours = true;
      try {
        if (!L.noEtat) {
          try { L.snap = fromEtat(await this.get('/api/etat'), this.cfg); }
          catch (e) { if (e.status === 404) L.noEtat = true; else throw e; }
        }
        if (L.noEtat) await this.pollCollections();               // ancien backend sans /api/etat : lecture des collections
        L.dernierOk = Date.now();
      } catch (e) {
        if (L.snap && Date.now() - L.dernierOk > this.cfg.timeoutConnexion * 1000) L.snap.online = false;
      }
      L.etatEnCours = false;
      notify('tick');
    },
    async pollAlerts() {
      const L = this.live;
      if (L.alertesEnCours) return;
      L.alertesEnCours = true;
      try {
        const al = await this.get('/api/alertes', 15000);
        L.alerts = (al || []).map(normAlert).sort((a, b) => b.ts - a.ts); notify('tick');
      } catch (e) { /* on garde les dernières alertes connues */ }
      L.alertesEnCours = false;
    },
    async pollCollections() {
      const L = this.live;
      const [res, pom, ev] = await Promise.all(['/api/reservoirs', '/api/pompes', '/api/electrovannes'].map(u => this.get(u).catch(() => [])));
      L.snap = toSnapshot(res, pom, ev, this.cfg, L.snap, L.ids);
      const s = L.snap, sig = JSON.stringify([s.act, s.mode]);
      if (!L.history.length || Date.now() - L.history[L.history.length - 1].ts >= this.cfg.periodeHistorique * 1000 || sig !== L.lastSig) {
        L.lastSig = sig;
        L.history.push({ ts: s.ts, rpPct: s.rp.pct, rpDist: s.rp.dist, rtPct: s.rt.pct, rtDist: s.rt.dist, rsPlein: s.rs.plein, tds: s.tds.ppm, bad: s.tds.bad,
          pompe1: s.act.pompe1.etat, pompe2: s.act.pompe2.etat, ev1: s.act.ev1.etat, ev2: s.act.ev2.etat, ev3: s.act.ev3.etat, bottle: s.bottle.vol, mode: s.mode });
        if (L.history.length > 5000) L.history.shift();
      }
    }
  };

  /* ---- GET /api/etat (dernière mesure de l'ESP32 tenue en mémoire par le backend) ---- */
  function fromEtat(e, cfg) {
    const z = { dist: 0, pct: 0, xkc: false }, A = k => ({ etat: (e.actionneurs && e.actionneurs[k]) || (k.startsWith('p') ? 'arret' : 'fermee'), bloque: !!(e.bloquees && e.bloquees[k]) });
    const b = e.bouteille || {};
    return {
      ts: e.ts || Date.now(), online: !!e.online, waiting: !e.disponible, mode: e.mode || 'auto', safety: !!e.securite, forced: !!e.vidageForce, phase: e.phase || '', maintUntil: e.maintenanceJusquA || null, verifLeft: e.verifRestante || 0,
      rp: e.rp ? { dist: e.rp.distance, pct: e.rp.niveau, xkc: true } : z, rt: e.rt ? { dist: e.rt.distance, pct: e.rt.niveau, xkc: true } : z,
      rs: { plein: !!(e.rs && e.rs.plein), niveau: e.rs && e.rs.plein ? 1 : 0 }, tds: { ppm: e.tds ? e.tds.ppm : 0, bad: !!(e.tds && e.tds.mauvaise) },
      bottle: { vol: b.volume || 0, cap: b.capacite || cfg.bouteilleCapacite, seuil: b.seuil || cfg.bouteilleSeuil, pleine: !!b.pleine },
      act: { pompe1: A('pompe1'), pompe2: A('pompe2'), ev1: A('ev1'), ev2: A('ev2'), ev3: A('ev3') }
    };
  }

  /* ---- Repli : ancien backend sans /api/etat — conversion des documents Firestore ---- */
  function num(x, d) { const v = parseFloat(x); return isNaN(v) ? d : v; }
  const clean = x => String(x === undefined ? '' : x).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const ALIAS = { rp: ['rp', 'principal'], rt: ['rt', 'toit'], rs: ['rs', 'usage', 'securite'], ev1: ['ev1', 'vanne1', 'electrovanne1'], ev2: ['ev2', 'vanne2', 'electrovanne2'], ev3: ['ev3', 'vanne3', 'electrovanne3'], pompe1: ['pompe1'], pompe2: ['pompe2'] };
  function pick(list, key, idx) {
    list = Array.isArray(list) ? list : [];
    const al = ALIAS[key] || [key];
    return list.find(x => { const id = clean(x.id), nm = clean(x.nom); return al.some(a => id === a || nm === a || id.includes(a) || nm.includes(a)); }) || list[idx] || null;
  }
  function stateOf(doc, onWords, def) {
    if (!doc) return def; const e = clean(doc.etat);
    if (e === 'defaut') return 'defaut';
    return onWords.includes(e) ? 'on' : (e === 'verification' ? 'verification' : 'off');
  }
  function toSnapshot(res, pom, ev, cfg, prev, ids) {
    const rp = pick(res, 'rp', 0) || {}, rt = pick(res, 'rt', 1) || {}, rs = pick(res, 'rs', 2) || {};
    const act = {};
    ['1', '2'].forEach(n => { const d = pick(pom, 'pompe' + n, +n - 1); if (d) ids['pompe' + n] = d.id; const s = stateOf(d, ['on', 'marche', 'true', '1'], 'off'); act['pompe' + n] = { etat: s === 'on' ? 'marche' : s === 'off' ? 'arret' : s, bloque: s === 'defaut' }; });
    ['1', '2', '3'].forEach(n => { const d = pick(ev, 'ev' + n, +n - 1); if (d) ids['ev' + n] = d.id; const s = stateOf(d, ['ouvert', 'ouverte', 'open', 'on', 'true', '1'], 'off'); act['ev' + n] = { etat: s === 'on' ? 'ouverte' : s === 'defaut' ? 'defaut' : 'fermee', bloque: false }; });
    const ppm = num(rt.tds !== undefined ? rt.tds : rt.qualite, 0);
    const bad = clean(rt.qualite).startsWith('mauv') || ppm > cfg.tdsSeuil;
    const pc = d => Math.round(num(d.niveau, 0));
    return {
      ts: Date.now(), online: true, mode: (prev && prev.mode) || 'auto', safety: false, forced: false, phase: '', maintUntil: null, verifLeft: 0,
      rp: { dist: num(rp.distance, 0), pct: pc(rp), xkc: true }, rt: { dist: num(rt.distance, 0), pct: pc(rt), xkc: true },
      rs: { plein: clean(rs.etat).includes('plein') && !clean(rs.etat).includes('non') || num(rs.niveau, 0) >= 100, niveau: num(rs.niveau, 0) / 100 },
      tds: { ppm: Math.round(ppm), bad }, bottle: { vol: num(rt.bouteille, 0), cap: cfg.bouteilleCapacite, seuil: cfg.bouteilleSeuil, pleine: false }, act
    };
  }
  /* Alertes : schéma du rapport (type, gravite, message, horodatage, acquittee) ou schéma historique (dateCreation, resolue) */
  function parseDate(a) {
    const h = a.horodatage || a.dateCreation;
    if (h && h._seconds) return h._seconds * 1000;
    if (typeof h === 'string') { const m = h.match(/^(\d{2})\/(\d{2})\/(\d{4})[ ,]+(\d{2}):(\d{2}):(\d{2})/); if (m) return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]).getTime(); const t = Date.parse(h); if (!isNaN(t)) return t; }
    return Date.now();
  }
  function normAlert(a) {
    const g = clean(a.gravite || a.severite);
    const sev = g.startsWith('crit') ? 'critical' : g.startsWith('aver') || g.startsWith('warn') ? 'warning' : g === 'info' ? 'info' : (String(a.type || '').match(/panne|connexion|bouteille|capteur|debordement/) ? 'critical' : 'warning');
    return { id: a.id, key: a.id, type: a.type || 'alerte', sev, msg: a.message || a.nom || String(a.type), ts: parseDate(a), ack: a.acquittee === true || a.resolue === true, ackTs: null };
  }

  window.Data = Data;
})();
