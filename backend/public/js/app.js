(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];

  /* ---------- utilitaires d'interface ---------- */
  const UI = window.UI = {
    toast(msg, kind) {
      const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg; $('#toasts').appendChild(t);
      setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 4200);
    },
    confirm(title, text) {
      return new Promise(res => {
        const d = $('#dlg'); $('#dlgT').textContent = title; $('#dlgP').textContent = text;
        if (!d.showModal) { res(window.confirm(title + '\n\n' + text)); return; }
        d.onclose = () => res(d.returnValue === 'yes'); d.returnValue = 'no'; d.showModal();
      });
    },
    setTheme(t) { if (t) document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); Store.set('theme', t || ''); }
  };

  let current = null;
  function route() {
    const name = (location.hash.replace(/^#\//, '') || 'tableau'), v = Views[name] || Views.tableau, key = Views[name] ? name : 'tableau';
    if (!Views[name]) { history.replaceState(null, '', '#/tableau'); }
    $$('.nav[data-route]').forEach(a => a.classList.toggle('active', a.dataset.route === key));
    const el = $('#view'); el.innerHTML = ''; v.render(el); current = v; v.update(); document.title = ({ tableau: 'Tableau de bord', alertes: 'Alertes', historique: 'Historique', parametres: 'Paramètres' })[key] + ' — Supervision hydraulique';
    window.scrollTo(0, 0);
  }

  /* ---------- barre d'état, bandeau, badge ---------- */
  function chrome() {
    const s = Data.snapshot(); if (!s) return;
    const on = Data.online(), age = Data.nowMs() - s.ts;
    $('#espPill').className = 'pill big ' + (on ? 'ok' : 'bad'); $('#espTxt').textContent = on ? 'ESP32 en ligne · mesure il y a ' + U.ago(Math.max(0, age)) : 'ESP32 hors ligne';
    $('#modePill').className = 'pill big mode ' + (s.mode === 'auto' ? 'auto' : 'man'); $('#modeTxt').textContent = s.safety ? 'Mode manuel de sécurité' : s.mode === 'auto' ? 'Mode automatique' : 'Mode manuel';
    $('#srcBadge').textContent = Data.kind === 'demo' ? 'Démonstration · backend non joint' : 'Backend connecté'; $('#srcBadge').className = 'src ' + Data.kind;
    const b = $('#banner');
    if (s.waiting) { b.hidden = false; b.className = 'banner warn'; b.textContent = 'En attente de la première mesure de l\'ESP32…'; }
    else if (!on) { b.hidden = false; b.className = 'banner bad'; b.textContent = 'ESP32 hors ligne : le système est arrêté en sécurité. Les dernières valeurs connues sont affichées et les commandes sont désactivées.'; }
    else if (s.safety) { b.hidden = false; b.className = 'banner warn'; b.textContent = 'Arrêt de sécurité après une perte de liaison. Le mode automatique ne reprend que sur votre commande.'; }
    else b.hidden = true;
    const n = Data.alerts().filter(a => !a.ack).length, nb = $('#navBadge'); nb.hidden = !n; nb.textContent = n;
  }
  Data.subscribe(k => { if (k === 'auth') { UI.toast('Session expirée : reconnectez-vous'); logout(); return; } chrome(); if (current) current.update(); });

  /* ---------- panneau de simulation (démonstration uniquement) ---------- */
  function simPanel() {
    const sim = Data.sim, p = sim.p, P = $('#simPanel');
    const tog = (id, label, get, set) => `<label class="sw"><input type="checkbox" id="${id}" ${get() ? 'checked' : ''}><span>${label}</span></label>`;
    P.innerHTML = `<h3>Simulation</h3><p class="muted tiny">Provoque les situations décrites dans le rapport pour tester l'interface.</p>
      ${tog('s-link', 'Couper la liaison ESP32 ↔ serveur', () => !p.link, 0)}${tog('s-tds', 'Eau de mauvaise qualité (TDS 1 400 ppm)', () => p.tds > sim.cfg.tdsSeuil, 0)}
      ${tog('s-o1', 'Obstruer la pompe 1 (aucun débit)', () => p.obs1, 0)}${tog('s-o2', 'Obstruer la pompe 2 (aucun écoulement)', () => p.obs2, 0)}${tog('s-sf', 'Capteur ultrasonique défaillant', () => p.sensorFail, 0)}
      <div class="sim-btns"><button class="btn" id="s-p3">Pompe 3 : vider RS vers RP</button><button class="btn" id="s-rp">Remplir RP (apport extérieur)</button><button class="btn" id="s-rpl">Vider RP (niveau faible)</button></div>
      <div class="seg" role="group" aria-label="Vitesse"><button data-sp="1">×1</button><button data-sp="4">×4</button><button data-sp="10">×10</button></div>`;
    $('#s-link').onchange = e => { p.link = !e.target.checked; };
    $('#s-tds').onchange = e => { p.tds = e.target.checked ? 1400 : 430; };
    $('#s-o1').onchange = e => { p.obs1 = e.target.checked; }; $('#s-o2').onchange = e => { p.obs2 = e.target.checked; }; $('#s-sf').onchange = e => { p.sensorFail = e.target.checked; };
    $('#s-p3').onclick = () => { p.pump3 = true; UI.toast('Pompe 3 actionnée (bouton physique)'); };
    $('#s-rp').onclick = () => { p.dRP = 6; }; $('#s-rpl').onclick = () => { p.dRP = sim.cfg.rpBas + 1; };
    $$('[data-sp]', P).forEach(b => { b.setAttribute('aria-pressed', String(+b.dataset.sp === sim.speed)); b.onclick = () => { sim.speed = +b.dataset.sp; $$('[data-sp]', P).forEach(x => x.setAttribute('aria-pressed', String(x === b))); }; });
  }

  /* ---------- connexion ---------- */
  async function login(e) {
    e.preventDefault(); const msg = $('#lMsg'); msg.textContent = '';
    const email = $('#lEmail').value.trim(), pass = $('#lPass').value;
    if (Data.kind === 'live') {
      try {
        const r = await fetch(Data.base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pass }) });
        if (r.status === 401 || r.status === 403) { msg.textContent = 'Identifiants incorrects.'; return; }
        if (r.status === 501) { msg.textContent = 'Connexion non configurée côté serveur (FIREBASE_API_KEY manquante).'; return; }
        if (!r.ok) { msg.textContent = 'Échec de connexion (' + r.status + ').'; return; }
        const j = await r.json(); Data.token = j.token || ''; Store.set('token', Data.token);
      } catch (err) { msg.textContent = 'Backend injoignable.'; return; }
    }
    Store.set('auth', email); enter();
  }
  function enter() {
    $('#login').hidden = true; $('#app').hidden = false; $('#simBtn').hidden = Data.kind !== 'demo';
    if (Data.kind === 'demo') simPanel(); chrome(); route();
  }
  function logout() { Store.del('auth'); Store.del('token'); Data.token = ''; $('#app').hidden = true; $('#login').hidden = false; }

  window.addEventListener('hashchange', () => { if (!$('#app').hidden) route(); });
  document.addEventListener('DOMContentLoaded', async () => {
    $('#themeBtn').addEventListener('click', () => { const dark = matchMedia('(prefers-color-scheme: dark)').matches, cur = document.documentElement.getAttribute('data-theme') || (dark ? 'dark' : 'light'); UI.setTheme(cur === 'dark' ? 'light' : 'dark'); });
    $('#logout').addEventListener('click', logout); $('#loginForm').addEventListener('submit', login);
    $('#simBtn').addEventListener('click', () => { const P = $('#simPanel'); P.hidden = !P.hidden; });
    await Data.boot();
    $('#lHint').textContent = Data.kind === 'demo' ? 'Mode démonstration : le backend n\'a pas répondu, n\'importe quel identifiant est accepté.' : 'Connecté au backend.';
    if (Store.get('auth', '')) enter(); else $('#login').hidden = false;
  });
})();
