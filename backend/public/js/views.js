(function () {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const U = {
    fr: (x, n) => (x == null || isNaN(x) ? '–' : (+x).toFixed(n === undefined ? 1 : n).replace('.', ',')),
    time: t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); },
    date: t => { const d = new Date(t); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); },
    mmss: ms => { const s = Math.max(0, Math.round(ms / 1000)); return pad(Math.floor(s / 60)) + ':' + pad(s % 60); },
    esc: s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    ago: ms => ms < 1500 ? 'à l\'instant' : ms < 60000 ? Math.round(ms / 1000) + ' s' : Math.round(ms / 60000) + ' min'
  };
  window.U = U;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const ST = { arret: ['À l\'arrêt', 'off'], marche: ['En marche', 'ok'], verification: ['En vérification', 'warn'], defaut: ['En défaut', 'bad'], fermee: ['Fermée', 'off'], ouverte: ['Ouverte', 'ok'] };
  const SEV = { critical: ['Critique', 'bad'], warning: ['Avertissement', 'warn'], info: ['Information', 'off'] };
  const TYPE = { niveau_rp_faible: 'Niveau RP faible', rp_plein: 'RP plein', qualite: 'Qualité de l\'eau', bouteille_pleine: 'Bouteille pleine', pompe_panne: 'Pompe en panne', absence_ecoulement: 'Absence d\'écoulement', perte_connexion: 'Perte de connexion', capteur: 'Capteur défaillant', commande_refusee: 'Commande refusée', debordement: 'Débordement', niveau_faible: 'Niveau faible', mauvaise_qualite: 'Qualité de l\'eau' };

  /* ====================== TABLEAU DE BORD ====================== */
  const ACT = [
    ['pompe1', 'Pompe 1', 'RP → RT', 'Marche', 'Arrêt'], ['pompe2', 'Pompe 2', 'pression (avant les EV)', 'Marche', 'Arrêt'],
    ['ev1', 'EV1', 'RT → RP, vidage forcé', 'Ouvrir', 'Fermer'], ['ev2', 'EV2', 'RT → RS', 'Ouvrir', 'Fermer'], ['ev3', 'EV3', 'évacuation, bouteille', 'Ouvrir', 'Fermer']
  ];
  const Dash = {
    render(el) {
      el.innerHTML = `
      <h1 class="ph">Tableau de bord</h1>
      <div class="work">
      <div class="work-main">
      <section class="card syn"><div class="card-h"><h2>Maquette en direct</h2><span class="muted" id="phase"></span></div>
        <div id="synoptic"></div>
        <ul class="key"><li><i class="k-water"></i>Eau transférée</li><li><i class="k-evac"></i>Eau évacuée</li><li><i class="k-ok"></i>En marche</li><li><i class="k-warn"></i>Vérification 15 s</li><li><i class="k-bad"></i>Défaut</li><li><i class="k-off"></i>Arrêt</li></ul></section>
      <div class="grid3 mstrip">
        <section class="card"><div class="card-h"><h2>Niveaux</h2></div>
          <div class="lvl"><div class="lvl-h"><b>RP</b><span class="muted">réservoir principal</span><output id="v-rp"></output></div><div class="bar"><div class="bar-f" id="b-rp"></div><i class="mark" id="m-rp" title="Limite de remplissage"></i></div><small class="muted" id="s-rp"></small></div>
          <div class="lvl"><div class="lvl-h"><b>RT</b><span class="muted">réservoir de toit</span><output id="v-rt"></output></div><div class="bar"><div class="bar-f" id="b-rt"></div></div><small class="muted" id="s-rt"></small></div>
          <div class="lvl"><div class="lvl-h"><b>RS</b><span class="muted">réservoir de sécurité</span><output id="v-rs"></output></div><small class="muted">Capteur XKC_RS : plein ou non plein.</small></div>
        </section>
        <section class="card"><div class="card-h"><h2>Qualité de l'eau</h2><span class="pill" id="q-pill"></span></div>
          <div class="big"><output id="tds"></output><span>ppm</span></div>
          <div class="bar"><div class="bar-f" id="b-tds"></div><i class="mark" id="m-tds" title="Seuil"></i></div>
          <small class="muted" id="q-note"></small></section>
        <section class="card"><div class="card-h"><h2>Bouteille d'évacuation</h2><span class="pill" id="bt-pill"></span></div>
          <div class="big"><output id="bt-v"></output><span>/ <span id="bt-c"></span> mL</span></div>
          <div class="bar"><div class="bar-f evac" id="b-bt"></div><i class="mark" id="m-bt" title="Seuil d'alerte"></i></div>
          <small class="muted" id="bt-note"></small>
          <button class="btn" id="btnBottle">Bouteille vidée</button></section>
      </div>
      </div>
      <aside class="ctrl" aria-label="Commandes">
        <section class="card"><div class="card-h"><h2>Mode de fonctionnement</h2></div>
          <div class="seg wide" role="group" aria-label="Mode"><button id="mAuto">Automatique</button><button id="mMan">Manuel</button></div>
          <p class="muted modeinfo" id="modeInfo"></p>
          <div class="maint" id="maint" hidden><span>Retour automatique dans</span><b id="maintT"></b></div>
          <button class="btn danger" id="btnForce">Vidage forcé de RT</button>
          <small class="muted">Désactive le mode automatique, contrôle la qualité de l'eau et le niveau de RP, puis vide RT. Les garde-fous restent actifs.</small></section>
        <section class="card"><div class="card-h"><h2>Actionneurs</h2><span class="muted" id="act-hint"></span></div>
          <div class="arows">${ACT.map(a => `<div class="arow" data-k="${a[0]}"><div class="aname"><b>${a[1]}</b><small>${a[2]}</small></div><span class="pill" data-st></span>
            <div class="seg" role="group" aria-label="${a[1]}"><button data-act="on">${a[3]}</button><button data-act="off">${a[4]}</button></div></div>`).join('')}
            <div class="arow static"><div class="aname"><b>Pompe 3</b><small>RS → RP, bouton physique</small></div><span class="pill off">Hors système</span></div></div></section>
      </aside></div>
      <section class="card"><div class="card-h"><h2>Alertes actives</h2><a href="#/alertes" class="link">Toutes les alertes</a></div><div id="dashAlerts"></div></section>`;
      Synoptic.mount($('#synoptic', el));
      $$('.arow[data-k] button', el).forEach(b => b.addEventListener('click', async () => {
        const k = b.closest('.arow').dataset.k, r = await Data.command(k, b.dataset.act); if (!r.ok) UI.toast(r.msg, 'warn');
      }));
      $('#mAuto', el).addEventListener('click', async () => { const r = await Data.setMode('auto'); r.ok ? UI.toast(r.msg || 'Mode automatique activé') : UI.toast(r.msg, 'warn'); });
      $('#mMan', el).addEventListener('click', async () => { const r = await Data.setMode('manuel'); r.ok ? UI.toast(r.msg || 'Mode manuel : les actionneurs sont arrêtés') : UI.toast(r.msg, 'warn'); });
      $('#btnForce', el).addEventListener('click', async () => {
        if (!await UI.confirm('Vidage forcé de RT', 'Le mode automatique sera désactivé. Le système vérifie la qualité de l\'eau (mauvaise qualité : évacuation par EV3) et le niveau de RP (80 % ou plus : refus), puis démarre la pompe 2 et ouvre EV1. Le mode manuel est conservé ensuite.')) return;
        const r = await Data.forcedDrain(); UI.toast(r.msg || (r.ok ? 'Vidage forcé lancé' : 'Impossible'), r.ok ? '' : 'warn');
      });
      $('#btnBottle', el).addEventListener('click', async () => {
        if (!await UI.confirm('Bouteille vidée', 'Confirmez que la bouteille d\'évacuation a été physiquement vidée. Le compteur sera remis à zéro et l\'évacuation de nouveau autorisée.')) return;
        const r = await Data.bottleEmptied(); UI.toast(r.ok ? 'Compteur remis à zéro' : r.msg, r.ok ? '' : 'warn');
      });
      this.el = el; this.sig = null;
    },
    update() {
      const el = this.el, s = Data.snapshot(), cfg = Data.cfg; if (!el || !s) return;
      const on = Data.online(), manual = s.mode === 'manuel';
      Synoptic.update(s, cfg);
      $('#phase', el).textContent = s.mode === 'auto' ? (s.phase === 'REMPLISSAGE' ? 'Cycle : remplissage de RT' : s.phase === 'VIDANGE' ? 'Cycle : vidage de RT' : '') : (s.forced ? 'Vidage forcé en cours' : '');
      // niveaux
      $('#v-rp', el).textContent = s.rp.pct + ' %'; $('#b-rp', el).style.width = s.rp.pct + '%'; $('#m-rp', el).style.left = cfg.rpMaxPct + '%';
      $('#s-rp', el).textContent = 'Ultrason_1 : ' + U.fr(s.rp.dist) + ' cm' + (s.rp.dist >= cfg.rpBas ? ' — insuffisant (pompe 1 interdite)' : '') + ' · limite de remplissage ' + cfg.rpMaxPct + ' %';
      $('#v-rt', el).textContent = s.rt.pct + ' %'; $('#b-rt', el).style.width = s.rt.pct + '%';
      $('#s-rt', el).textContent = 'Ultrason_2 : ' + U.fr(s.rt.dist) + ' cm · plein ≤ ' + U.fr(cfg.rtHaut) + ' cm, bas ≥ ' + U.fr(cfg.rtBas) + ' cm';
      $('#v-rs', el).textContent = s.rs.plein ? 'Plein' : 'Non plein';
      $('#b-rp', el).className = 'bar-f' + (s.rp.dist >= cfg.rpBas ? ' bad' : s.rp.pct >= cfg.rpMaxPct ? ' warn' : '');
      // qualité
      const q = $('#q-pill', el); q.className = 'pill ' + (s.tds.bad ? 'bad' : 'ok'); q.textContent = s.tds.bad ? 'Mauvaise' : 'Acceptable';
      $('#tds', el).textContent = s.tds.ppm; const mx = Math.max(cfg.tdsSeuil * 1.5, s.tds.ppm);
      $('#b-tds', el).style.width = Math.min(100, s.tds.ppm / mx * 100) + '%'; $('#b-tds', el).className = 'bar-f' + (s.tds.ppm > cfg.tdsSeuil ? ' bad' : ''); $('#m-tds', el).style.left = cfg.tdsSeuil / mx * 100 + '%';
      $('#q-note', el).textContent = 'Seuil ' + cfg.tdsSeuil + ' ppm · l\'eau n\'est déclarée mauvaise qu\'après ' + cfg.tdsLectures + ' lectures consécutives au-dessus du seuil.';
      // bouteille
      const b = s.bottle, bp = $('#bt-pill', el); bp.className = 'pill ' + (b.pleine ? 'bad' : b.vol >= b.seuil * .75 ? 'warn' : 'ok'); bp.textContent = b.pleine ? 'Pleine' : Math.round(b.vol / b.cap * 100) + ' %';
      $('#bt-v', el).textContent = b.vol; $('#bt-c', el).textContent = b.cap; $('#b-bt', el).style.width = Math.min(100, b.vol / b.cap * 100) + '%'; $('#m-bt', el).style.left = b.seuil / b.cap * 100 + '%';
      $('#bt-note', el).textContent = b.pleine ? 'Évacuation bloquée : videz la bouteille puis confirmez.' : 'Arrêt de l\'évacuation à ' + (b.seuil - 40) + ' mL (seuil ' + b.seuil + ' mL, marge 40 mL).';
      $('#btnBottle', el).disabled = !on || !b.pleine; $('#btnBottle', el).classList.toggle('primary', b.pleine);
      // actionneurs
      $$('.arow[data-k]', el).forEach(r => {
        const k = r.dataset.k, a = s.act[k], st = ST[a.etat] || [a.etat, 'off'], p = $('[data-st]', r);
        p.className = 'pill ' + st[1]; p.textContent = st[0] + (a.etat === 'verification' && s.verifLeft ? ' · ' + s.verifLeft + ' s' : '') + (a.bloque ? ' · bloquée' : '');
        const isOn = a.etat === 'marche' || a.etat === 'ouverte' || a.etat === 'verification';
        $$('button', r).forEach(bt => { bt.setAttribute('aria-pressed', String((bt.dataset.act === 'on') === isOn)); bt.disabled = !on || !manual; });
      });
      $('#act-hint', el).textContent = !on ? 'ESP32 hors ligne : commandes désactivées' : manual ? 'Les garde-fous du système restent actifs' : 'Passez en mode manuel pour commander';
      // mode
      $('#mAuto', el).setAttribute('aria-pressed', String(!manual)); $('#mMan', el).setAttribute('aria-pressed', String(manual));
      $('#mAuto', el).disabled = $('#mMan', el).disabled = !on;
      $('#modeInfo', el).textContent = s.safety ? 'Mode manuel de sécurité : la liaison a été perdue. Le mode automatique reprend uniquement sur votre commande.'
        : manual ? 'L\'ESP32 exécute vos commandes sans jamais dépasser les conditions de sécurité.' : 'L\'ESP32 applique seul les règles du cycle : remplissage de RT, puis vidage selon la qualité et RS.';
      const m = $('#maint', el); m.hidden = !(manual && s.maintUntil); if (!m.hidden) $('#maintT', el).textContent = U.mmss(s.maintUntil - Data.nowMs());
      $('#btnForce', el).disabled = !on;
      // alertes actives
      const act = Data.alerts().filter(a => !a.ack).slice(0, 5), sig = act.map(a => a.id).join();
      if (sig !== this.sig) { this.sig = sig; $('#dashAlerts', el).innerHTML = act.length ? act.map(alertRow).join('') : '<p class="empty ok-empty">Aucune alerte active.</p>'; bindAlertButtons($('#dashAlerts', el)); }
    }
  };

  function alertRow(a) {
    const sv = SEV[a.sev] || SEV.info, canBottle = a.type === 'bouteille_pleine' && !a.ack;
    return `<div class="alert ${sv[1]}${a.ack ? ' done' : ''}"><span class="pill ${sv[1]}">${sv[0]}</span>
      <div class="alert-b"><b>${TYPE[a.type] || U.esc(a.type)}</b><span>${U.esc(a.msg)}</span><small class="muted">${U.date(a.ts)} ${U.time(a.ts)}${a.ack ? ' · acquittée' : ''}</small></div>
      <div class="alert-a">${canBottle ? `<button class="btn primary" data-bottle>Bouteille vidée</button>` : ''}${a.ack ? '' : `<button class="btn" data-ack="${a.id}">Acquitter</button>`}</div></div>`;
  }
  function bindAlertButtons(root) {
    $$('[data-ack]', root).forEach(b => b.addEventListener('click', async () => { await Data.ackAlert(isNaN(+b.dataset.ack) ? b.dataset.ack : +b.dataset.ack); UI.toast('Alerte acquittée'); }));
    $$('[data-bottle]', root).forEach(b => b.addEventListener('click', async () => { const r = await Data.bottleEmptied(); UI.toast(r.ok ? 'Compteur remis à zéro' : r.msg, r.ok ? '' : 'warn'); }));
  }

  /* ====================== ALERTES ====================== */
  const Alerts = {
    filter: { st: 'actives', sev: 'all' },
    render(el) {
      el.innerHTML = `<h1 class="ph">Alertes</h1>
      <div class="filters"><div class="seg" role="group" aria-label="Statut" id="fSt"><button data-v="actives">Actives</button><button data-v="acquittees">Acquittées</button><button data-v="toutes">Toutes</button></div>
        <div class="seg" role="group" aria-label="Gravité" id="fSev"><button data-v="all">Toutes gravités</button><button data-v="critical">Critiques</button><button data-v="warning">Avertissements</button></div></div>
      <section class="card"><div id="alist"></div></section>
      <p class="muted note">Une seule alerte est créée par événement. Une pompe en panne reste bloquée tant que son alerte n'est pas acquittée ; la bouteille pleine se règle avec « Bouteille vidée ».</p>`;
      $$('#fSt button', el).forEach(b => b.addEventListener('click', () => { this.filter.st = b.dataset.v; this.sig = ''; this.update(); }));
      $$('#fSev button', el).forEach(b => b.addEventListener('click', () => { this.filter.sev = b.dataset.v; this.sig = ''; this.update(); }));
      this.el = el; this.sig = '';
    },
    update() {
      const el = this.el, f = this.filter; $$('#fSt button', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === f.st))); $$('#fSev button', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === f.sev)));
      const list = Data.alerts().filter(a => (f.st === 'toutes' || (f.st === 'actives') === !a.ack) && (f.sev === 'all' || a.sev === f.sev));
      const sig = f.st + f.sev + list.map(a => a.id + (a.ack ? 'a' : '')).join();
      if (sig === this.sig) return; this.sig = sig;
      $('#alist', el).innerHTML = list.length ? list.map(alertRow).join('') : '<p class="empty">Aucune alerte pour ce filtre.</p>'; bindAlertButtons($('#alist', el));
    }
  };

  /* ====================== HISTORIQUE ====================== */
  const Hist = {
    range: 60,
    render(el) {
      const now = new Date(), loc = d => { const x = new Date(d - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 16); };
      el.innerHTML = `<h1 class="ph">Historique</h1>
      <div class="filters"><div class="seg" role="group" aria-label="Période" id="fR">${[[15, '15 min'], [60, '1 h'], [360, '6 h'], [0, 'Tout']].map(r => `<button data-v="${r[0]}">${r[1]}</button>`).join('')}</div>
        <label class="inl">Du <input type="datetime-local" id="dFrom"></label><label class="inl">au <input type="datetime-local" id="dTo"></label>
        <button class="btn" id="dApply">Filtrer</button><div class="grow"></div><button class="btn" id="dCsv">Exporter en CSV</button></div>
      <section class="card"><div class="card-h"><h2>Niveaux des réservoirs</h2></div><div class="chart" id="chLvl"></div></section>
      <section class="card"><div class="card-h"><h2>Qualité de l'eau (TDS)</h2></div><div class="chart" id="chTds"></div></section>
      <section class="card"><div class="card-h"><h2>Mesures enregistrées</h2><span class="muted" id="hCount"></span></div><div class="tablewrap"><table class="tbl"><thead><tr><th>Date</th><th>Heure</th><th>RP</th><th>RT</th><th>RS</th><th>TDS</th><th>Qualité</th><th>Pompe 1</th><th>Pompe 2</th><th>EV1</th><th>EV2</th><th>EV3</th><th>Bouteille</th></tr></thead><tbody id="hBody"></tbody></table></div>
        <button class="btn" id="hMore" hidden>Afficher plus</button></section>
      <section class="card"><div class="card-h"><h2>Journal des événements</h2></div><ul class="journal" id="jrn"></ul></section>`;
      $('#dFrom', el).value = ''; $('#dTo', el).value = '';
      $$('#fR button', el).forEach(b => b.addEventListener('click', () => { this.range = +b.dataset.v; $('#dFrom', el).value = ''; $('#dTo', el).value = ''; this.custom = null; this.limit = 40; this.draw(); }));
      $('#dApply', el).addEventListener('click', () => { const f = $('#dFrom', el).value, t = $('#dTo', el).value; this.custom = (f || t) ? [f ? Date.parse(f) : 0, t ? Date.parse(t) : Infinity] : null; this.limit = 40; this.draw(); });
      $('#dCsv', el).addEventListener('click', () => this.csv());
      $('#hMore', el).addEventListener('click', () => { this.limit += 60; this.draw(); });
      this.el = el; this.limit = 40; this.custom = null; this.draw(); this.last = Date.now();
    },
    data() {
      const h = Data.history(); const now = Data.nowMs();
      if (this.custom) return h.filter(x => x.ts >= this.custom[0] && x.ts <= this.custom[1]);
      return this.range ? h.filter(x => x.ts >= now - this.range * 60000) : h;
    },
    draw() {
      const el = this.el, d = this.data(), cfg = Data.cfg;
      $$('#fR button', el).forEach(b => b.setAttribute('aria-pressed', String(!this.custom && +b.dataset.v === this.range)));
      const nw = Data.nowMs(), from = this.custom ? undefined : (this.range ? nw - this.range * 60000 : undefined), to = this.custom ? undefined : nw;
      LineChart($('#chLvl', el), { label: 'Niveaux de RP et RT en pourcentage', series: [{ name: 'RP (%)', color: 'var(--c-rp)', points: d.map(x => [x.ts, x.rpPct]) }, { name: 'RT (%)', color: 'var(--c-rt)', points: d.map(x => [x.ts, x.rtPct]) }], yMin: 0, yMax: 100, unit: '%', from, to, thresholds: [{ v: cfg.rpMaxPct, label: 'RP limite ' + cfg.rpMaxPct + ' %', color: 'var(--warn)' }] });
      LineChart($('#chTds', el), { label: 'Valeur TDS en ppm', height: 200, series: [{ name: 'TDS (ppm)', color: 'var(--c-tds)', points: d.map(x => [x.ts, x.tds]) }], yMin: 0, yMax: Math.max(1500, ...d.map(x => x.tds)) , unit: 'ppm', from, to, thresholds: [{ v: cfg.tdsSeuil, label: 'Seuil ' + cfg.tdsSeuil + ' ppm', color: 'var(--bad)' }] });
      const rows = d.slice().reverse(), shown = rows.slice(0, this.limit), S = k => (ST[k] || [k])[0];
      $('#hBody', el).innerHTML = shown.map(x => `<tr><td>${U.date(x.ts)}</td><td>${U.time(x.ts)}</td><td>${x.rpPct} % <small>${U.fr(x.rpDist)} cm</small></td><td>${x.rtPct} % <small>${U.fr(x.rtDist)} cm</small></td><td>${x.rsPlein ? 'Plein' : 'Non plein'}</td><td>${x.tds}</td><td>${x.bad ? '<span class="pill bad">Mauvaise</span>' : '<span class="pill ok">Acceptable</span>'}</td><td>${S(x.pompe1)}</td><td>${S(x.pompe2)}</td><td>${S(x.ev1)}</td><td>${S(x.ev2)}</td><td>${S(x.ev3)}</td><td>${x.bottle} mL</td></tr>`).join('') || '<tr><td colspan="13" class="empty">Aucune mesure.</td></tr>';
      $('#hCount', el).textContent = rows.length + ' enregistrement(s) · un point toutes les ' + cfg.periodeHistorique + ' s ou à chaque changement d\'état';
      $('#hMore', el).hidden = rows.length <= this.limit;
      $('#jrn', el).innerHTML = Data.events().slice(0, 40).map(e => `<li><time>${U.date(e.ts)} ${U.time(e.ts)}</time>${U.esc(e.text)}</li>`).join('') || '<li class="empty">Aucun événement.</li>';
    },
    update() { if (Date.now() - this.last > 5000) { this.last = Date.now(); this.draw(); } },
    csv() {
      const d = this.data(); const head = ['Date', 'Heure', 'RP_%', 'RP_cm', 'RT_%', 'RT_cm', 'RS_plein', 'TDS_ppm', 'Qualite', 'Pompe1', 'Pompe2', 'EV1', 'EV2', 'EV3', 'Bouteille_mL'];
      const lines = [head.join(';')].concat(d.map(x => [U.date(x.ts), U.time(x.ts), x.rpPct, x.rpDist, x.rtPct, x.rtDist, x.rsPlein ? 1 : 0, x.tds, x.bad ? 'mauvaise' : 'acceptable', x.pompe1, x.pompe2, x.ev1, x.ev2, x.ev3, x.bottle].join(';')));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })); a.download = 'historique.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  };

  /* ====================== PARAMÈTRES ====================== */
  // CORRECTION : le 5e élément « true » marque une constante du programme de l'ESP32, affichée en lecture seule
  const FIELDS = [
    ['Réservoir de toit (RT)', [['rtHaut', 'RT plein si distance ≤', 'cm', .1], ['rtBas', 'RT bas si distance ≥', 'cm', .1]]],
    ['Réservoir principal (RP)', [['rpBas', 'RP insuffisant si distance ≥', 'cm', .1], ['rpMaxPct', 'Remplissage maximal (vidage forcé refusé au-delà)', '%', 1], ['rpVide', 'Distance au fond (0 %)', 'cm', .1], ['rpPlein', 'Distance du niveau plein', 'cm', .1, true]]],
    ['Qualité de l\'eau', [['tdsSeuil', 'Seuil TDS', 'ppm', 10], ['tdsLectures', 'Lectures consécutives avant « mauvaise »', '', 1, true]]],
    ['Bouteille d\'évacuation', [['bouteilleCapacite', 'Capacité', 'mL', 10, true], ['bouteilleSeuil', 'Seuil d\'arrêt de l\'évacuation', 'mL', 10, true], ['rtSurface', 'Surface du fond de RT', 'cm²', 1, true]]],
    ['Temporisations', [['periodeMesure', 'Envoi des mesures', 's', 1, true], ['delaiVerif', 'Vérification d\'une variation de niveau', 's', 1, true], ['timeoutConnexion', 'Arrêt de sécurité sans réponse du serveur', 's', 1, true], ['expirationCommande', 'Expiration d\'une commande en attente', 's', 1], ['delaiMaintenance', 'Délai de maintenance avant retour automatique', 'min', 1], ['periodeHistorique', 'Enregistrement de l\'historique', 's', 1]]]
  ];
  const Params = {
    render(el) {
      const c = Data.cfg;
      el.innerHTML = `<h1 class="ph">Paramètres</h1>
      <form id="pf" class="pform">${FIELDS.map(g => `<fieldset class="card"><legend>${g[0]}</legend>${g[1].map(f => f[4] ? `<div class="fld"><span>${f[1]}</span><span class="inp fixe"><b>${String(c[f[0]]).replace('.', ',')}${f[2] ? ' ' + f[2] : ''}</b><em>fixe</em></span></div>` : `<label class="fld"><span>${f[1]}</span><span class="inp"><input type="number" name="${f[0]}" step="${f[3]}" min="${f[0] === 'delaiMaintenance' || f[0] === 'expirationCommande' ? 1 : 0}" value="${c[f[0]]}" required>${f[2] ? `<em>${f[2]}</em>` : ''}</span></label>`).join('')}</fieldset>`).join('')}
        <fieldset class="card"><legend>Interface</legend>
          <label class="fld"><span>Thème</span><span class="inp"><select id="pTheme"><option value="">Automatique</option><option value="light">Clair</option><option value="dark">Sombre</option></select></span></label>
          <label class="fld"><span>Source des données</span><span class="inp"><select id="pSrc"><option value="auto">Automatique (backend si disponible)</option><option value="demo">Toujours la démonstration</option></select></span></label>
          <label class="fld"><span>Adresse du backend</span><span class="inp"><input id="pApi" type="text" placeholder="(même origine)"></span></label></fieldset>
        <div class="actions"><button class="btn primary" type="submit">Enregistrer</button><button class="btn" type="button" id="pReset">Valeurs par défaut</button><span id="pMsg" class="muted" role="status"></span></div></form>
      <p class="muted note">Les distances sont mesurées par les capteurs ultrasoniques : une petite distance correspond à un niveau d'eau élevé. Les seuils de RT et de RP, le seuil TDS et le délai de maintenance sont relus par l'ESP32 toutes les 60 s. Les valeurs « fixe » sont des constantes du programme de l'ESP32 : elles sont affichées pour information.</p>`;
      $('#pTheme', el).value = Store.get('theme', ''); $('#pSrc', el).value = Store.get('source', 'auto'); $('#pApi', el).value = Store.get('apiBase', '');
      $('#pf', el).addEventListener('submit', async e => {
        e.preventDefault(); const v = {}; $$('input[type=number]', el).forEach(i => v[i.name] = parseFloat(i.value));
        if (v.rtHaut >= v.rtBas) return UI.toast('RT plein doit être inférieur à RT bas (en cm).', 'warn');
        if (Data.cfg.rpPlein >= v.rpBas || v.rpBas >= v.rpVide) return UI.toast('Il faut : niveau plein de RP < RP insuffisant < distance au fond (en cm).', 'warn');
        const r = await Data.saveConfig(v);
        Store.set('source', $('#pSrc', el).value); Store.set('apiBase', $('#pApi', el).value.trim()); UI.setTheme($('#pTheme', el).value);
        $('#pMsg', el).textContent = r.ok ? 'Paramètres enregistrés.' : r.msg; UI.toast(r.ok ? 'Paramètres enregistrés' : r.msg, r.ok ? '' : 'warn');
      });
      $('#pReset', el).addEventListener('click', () => { Data.resetConfig(); this.render(el); UI.toast('Valeurs par défaut affichées : cliquez sur Enregistrer pour les appliquer'); });
      this.el = el;
    },
    update() { }
  };

  window.Views = { tableau: Dash, alertes: Alerts, historique: Hist, parametres: Params };
})();
