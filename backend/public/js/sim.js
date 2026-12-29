/* Moteur de démonstration : reproduit côté navigateur la logique de l'ESP32 et du backend décrite dans le rapport.
   Il sert quand aucun backend n'est joignable. Il n'est PAS le programme final : il suit les règles du chapitre 2.10. */
(function () {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const LABEL = { pompe1: 'Pompe 1', pompe2: 'Pompe 2', ev1: 'EV1', ev2: 'EV2', ev3: 'EV3' };
  const EVS = ['ev1', 'ev2', 'ev3'];

  class Sim {
    constructor() { this.cfg = Object.assign({}, CFG.defaults); this.subs = new Set(); this.speed = 1; this.init(); }

    init() {
      this.now = Date.now(); this.sec = 0;
      this.p = { dRP: 8, dRT: 4.2, rs: 0.3, bottle: 0, tds: 430, link: true, obs1: false, obs2: false, sensorFail: false, pump3: false };
      this.act = { pompe1: 'arret', pompe2: 'arret', ev1: 'fermee', ev2: 'fermee', ev3: 'fermee' };
      this.blocked = { pompe1: false, pompe2: false };
      this.c = { mode: 'auto', phase: 'REMPLISSAGE', watch: null, hold: 0, noAck: 0, safety: false, sf: false,
                 badN: 0, goodN: 0, bad: false, maintUntil: null, forced: false, bottleBlocked: false, measIn: 0, lastHist: 0, sig: '' };
      this.srv = { lastMeasure: this.now, online: true, snap: null };
      this.alerts = []; this.events = []; this.history = []; this.keys = new Set(); this.nextId = 1;
      this.srv.snap = this.snapshot();
    }

    /* ---------- grandeurs dérivées ---------- */
    rpPct() { return clamp((this.cfg.rpVide - this.p.dRP) / (this.cfg.rpVide - this.cfg.rpPlein), 0, 1) * 100; }
    rtPct() { return clamp((this.cfg.rtBas - this.p.dRT) / (this.cfg.rtBas - this.cfg.rtHaut), 0, 1) * 100; }
    rtFull() { return this.p.dRT <= this.cfg.rtHaut; }
    rtLow() { return this.p.dRT >= this.cfg.rtBas; }
    rsFull() { return this.p.rs >= 1; }
    bottleFull() { return this.p.bottle >= this.cfg.bouteilleSeuil; }
    running(k) { return this.act[k] === 'marche' || this.act[k] === 'verification'; }
    anyEV() { return EVS.some(e => this.act[e] === 'ouverte'); }

    /* ---------- journal et alertes ---------- */
    event(text) { this.events.unshift({ ts: this.now, text }); if (this.events.length > 300) this.events.pop(); }
    raise(key, type, sev, msg) {
      if (this.keys.has(key)) return;
      this.keys.add(key);
      this.alerts.unshift({ id: this.nextId++, key, type, sev, msg, ts: this.now, ack: false, ackTs: null });
      this.notify('alert');
    }
    clear(key) { this.keys.delete(key); }
    ack(id) {
      const a = this.alerts.find(x => x.id === id); if (!a || a.ack) return;
      a.ack = true; a.ackTs = this.now; this.keys.delete(a.key);
      if (a.type === 'pompe_panne') { this.blocked.pompe1 = false; if (this.act.pompe1 === 'defaut') this.act.pompe1 = 'arret'; this.event('Pompe 1 débloquée après acquittement'); }
      if (a.type === 'absence_ecoulement') { this.blocked.pompe2 = false; if (this.act.pompe2 === 'defaut') this.act.pompe2 = 'arret'; this.event('Pompe 2 débloquée après acquittement'); }
      this.notify('alert');
    }
    bottleEmptied() {
      this.p.bottle = 0; this.c.bottleBlocked = false; this.keys.delete('bouteille');
      this.alerts.forEach(a => { if (a.type === 'bouteille_pleine' && !a.ack) { a.ack = true; a.ackTs = this.now; } });
      this.event('Bouteille vidée : compteur remis à zéro, évacuation de nouveau autorisée'); this.notify('alert');
      return { ok: true };
    }

    /* ---------- actionneurs ---------- */
    setPump(k, s) { this.act[k] = (this.act[k] === 'defaut' && s !== 'defaut') ? 'defaut' : s; }
    startFill(drv) {
      this.setPump('pompe1', 'verification');
      this.c.watch = { src: 'pompe1', t0: this.now, ref: this.p.dRT, drv };
      this.event('Pompe 1 démarrée (RP → RT)');
    }
    startEV(ev, drv) {
      if (this.act.pompe2 !== 'marche') this.setPump('pompe2', 'verification');   // pompe 2 d'abord…
      this.act[ev] = 'ouverte';                                                    // …puis l'électrovanne
      this.c.watch = { src: ev, t0: this.now, ref: this.p.dRT, drv };
      this.event('Pompe 2 puis ' + LABEL[ev] + ' : ' + ({ ev1: 'RT → RP', ev2: 'RT → RS', ev3: 'évacuation vers la bouteille' })[ev]);
    }
    stopTransfer(why) {
      EVS.forEach(e => { this.act[e] = 'fermee'; });          // électrovannes d'abord
      this.setPump('pompe2', 'arret'); this.setPump('pompe1', 'arret');
      if (this.c.watch && why) this.event('Transfert arrêté : ' + why);
      this.c.watch = null;
    }
    stopAll() { this.stopTransfer(); ['pompe1', 'pompe2'].forEach(k => { if (this.act[k] !== 'defaut') this.act[k] = 'arret'; }); this.c.forced = false; }

    /* ---------- cœur : un pas de 1 s ---------- */
    step() {
      this.now += 1000; this.sec++;
      this.phys(); this.ctl(); this.srvTick();
      if (--this.c.measIn <= 0) { this.c.measIn = this.cfg.periodeMesure; this.measure(); }
    }

    phys() {
      const p = this.p, c = this.cfg, run = k => this.running(k);
      if (run('pompe1') && !p.obs1 && p.dRP < c.rpVide - 0.5) { p.dRT -= 0.1; p.dRP += 0.03; }
      const p2 = run('pompe2') && !p.obs2;
      if (p2 && this.act.ev1 === 'ouverte') { p.dRT += 0.1; p.dRP -= 0.05; }
      if (p2 && this.act.ev2 === 'ouverte') { p.dRT += 0.1; p.rs = Math.min(1, p.rs + 0.04); }
      if (p2 && this.act.ev3 === 'ouverte') { p.dRT += 0.1; p.bottle += c.rtSurface * 0.1; }   // volume = surface × baisse de niveau
      if (p.pump3 && p.rs > 0) { p.rs = Math.max(0, p.rs - 0.05); p.dRP -= 0.06; }              // pompe 3 : bouton physique, hors logiciel
      p.dRT = clamp(p.dRT, 2.4, 8); p.dRP = clamp(p.dRP, c.rpPlein - 1, c.rpVide + 5);
      if (p.pump3 && p.rs <= 0) p.pump3 = false;
    }

    ctl() {
      const c = this.c, p = this.p, cfg = this.cfg;
      if (p.sensorFail) {
        if (!c.sf) { c.sf = true; this.stopAll(); this.event('Capteur ultrasonique défaillant : arrêt de tous les actionneurs');
          this.raise('capteur', 'capteur', 'critical', 'Capteur ultrasonique défaillant : tous les actionneurs sont arrêtés'); }
        return;
      } else if (c.sf) { c.sf = false; this.clear('capteur'); }

      if (!p.link) {
        c.noAck++;
        if (c.noAck >= cfg.timeoutConnexion && !c.safety) {
          c.safety = true; this.stopAll(); c.mode = 'manuel'; c.maintUntil = null;
          this.event('Plus de réponse du serveur depuis ' + cfg.timeoutConnexion + ' s : arrêt de sécurité, mode manuel de sécurité');
        }
      } else c.noAck = 0;

      this.watchdog(); this.limits();
      if (c.maintUntil && this.now >= c.maintUntil) {
        c.maintUntil = null;
        if (!this.running('pompe1') && !this.running('pompe2') && !this.anyEV() && p.link) this.setMode('auto', 'délai de maintenance écoulé');
        else c.maintUntil = this.now + 15000;
      }
      if (c.mode === 'auto' && !c.safety) this.auto();
    }

    watchdog() {
      const w = this.c.watch; if (!w) return;
      if (this.now - w.t0 < this.cfg.delaiVerif * 1000) return;
      if (Math.abs(this.p.dRT - w.ref) >= 0.15) {                 // le niveau a varié : tout va bien
        ['pompe1', 'pompe2'].forEach(k => { if (this.act[k] === 'verification') this.act[k] = 'marche'; });
        w.t0 = this.now; w.ref = this.p.dRT; return;
      }
      if (w.src === 'pompe1') {
        this.stopTransfer(); this.act.pompe1 = 'defaut'; this.blocked.pompe1 = true;
        this.event('Pompe 1 en panne : aucune variation de RT pendant ' + this.cfg.delaiVerif + ' s');
        this.raise('panne1', 'pompe_panne', 'critical', 'Pompe 1 en panne : aucune variation du niveau de RT après ' + this.cfg.delaiVerif + ' s. Pompe bloquée jusqu\'à l\'acquittement.');
      } else {
        this.stopTransfer(); this.act.pompe2 = 'defaut'; this.blocked.pompe2 = true;
        this.event('Absence d\'écoulement sur ' + LABEL[w.src]);
        this.raise('ecoul_' + w.src, 'absence_ecoulement', 'critical', 'Absence d\'écoulement sur ' + LABEL[w.src] + ' : aucune variation du niveau de RT après ' + this.cfg.delaiVerif + ' s. Pompe 2 bloquée jusqu\'à l\'acquittement.');
      }
      this.c.forced = false;
    }

    limits() {
      const w = this.c.watch; if (!w) return; const src = w.src, c = this.c;
      const done = (why) => { this.stopTransfer(why); if (c.forced) { c.forced = false; this.event('Vidage forcé terminé : mode manuel conservé'); } };
      if (src === 'pompe1') {
        if (this.rtFull()) done('RT plein');
        else if (this.p.dRP >= this.cfg.rpBas) { done('RP insuffisant'); this.raise('rp_bas', 'niveau_rp_faible', 'warning', 'Niveau RP faible : pompe 1 arrêtée. Remplir RP (pompe 3, bouton physique).'); }
      } else if (src === 'ev1') {
        if (this.rtLow()) done('RT bas');
        else if (this.rpPct() >= this.cfg.rpMaxPct) { done('RP plein'); this.raise('rp_plein', 'rp_plein', 'warning', 'RP plein (' + this.cfg.rpMaxPct + ' % ou plus) : vidage arrêté.'); }
      } else if (src === 'ev2') {
        if (this.rtLow()) done('RT bas'); else if (this.rsFull()) done('RS plein');
      } else if (src === 'ev3') {
        if (this.rtLow()) done('RT bas');
        else if (this.bottleFull()) {
          c.bottleBlocked = true; done('bouteille pleine');
          this.raise('bouteille', 'bouteille_pleine', 'critical', 'Bouteille d\'évacuation pleine (' + Math.round(this.p.bottle) + ' mL) : évacuation bloquée jusqu\'à « Bouteille vidée ».');
        }
      }
    }

    auto() {
      const c = this.c, p = this.p, cfg = this.cfg; if (c.hold > 0) { c.hold--; return; }
      const run = c.watch && c.watch.src;
      if (c.phase === 'REMPLISSAGE') {
        if (this.rtFull()) { this.stopTransfer(); c.phase = 'VIDANGE'; return; }
        if (run && run !== 'pompe1') this.stopTransfer();
        if (!c.watch) {
          if (this.blocked.pompe1) return;
          if (p.dRP >= cfg.rpBas) { this.raise('rp_bas', 'niveau_rp_faible', 'warning', 'Niveau RP faible : pompe 1 interdite. Remplir RP (pompe 3, bouton physique).'); return; }
          this.clear('rp_bas'); this.startFill('auto');
        }
      } else {
        if (this.rtLow()) { this.stopTransfer(); c.phase = 'REMPLISSAGE'; return; }
        let want = c.bad ? 'ev3' : (!this.rsFull() ? 'ev2' : null);
        if (want === 'ev3' && (c.bottleBlocked || this.bottleFull())) want = null;   // évacuation bloquée jusqu'à « Bouteille vidée »
        if (run && run !== want) { this.stopTransfer(); c.hold = 1; return; }
        if (!c.watch && want && !this.blocked.pompe2) this.startEV(want, 'auto');
      }
    }

    /* ---------- mesures envoyées par l'ESP32 toutes les 4 s ---------- */
    measure() {
      const c = this.c, p = this.p, cfg = this.cfg;
      p.tds += (Math.random() - 0.5) * 12; p.tds = Math.max(50, p.tds);
      if (p.tds > cfg.tdsSeuil) { c.badN++; c.goodN = 0; } else { c.goodN++; c.badN = 0; }
      if (!c.bad && c.badN >= cfg.tdsLectures) {
        c.bad = true; this.event('Eau de mauvaise qualité (TDS ' + Math.round(p.tds) + ' ppm)');
        this.raise('qualite', 'qualite', 'warning', 'Qualité de l\'eau mauvaise : TDS ' + Math.round(p.tds) + ' ppm (seuil ' + cfg.tdsSeuil + ' ppm).');
      }
      if (c.bad && c.goodN >= cfg.tdsLectures) { c.bad = false; this.clear('qualite'); this.event('Qualité de l\'eau redevenue acceptable'); }
      if (!p.link) return;                                    // rien n'arrive au serveur
      this.srv.lastMeasure = this.now;
      if (!this.srv.online) { this.srv.online = true; this.keys.delete('conn'); this.event('ESP32 de nouveau en ligne'); this.notify('alert'); }
      this.srv.snap = this.snapshot();
      const sig = JSON.stringify(this.act) + c.mode + c.bad;
      if (this.now - c.lastHist >= cfg.periodeHistorique * 1000 || sig !== c.sig) { c.sig = sig; c.lastHist = this.now; this.record(); }
    }
    record() {
      const s = this.srv.snap;
      this.history.push({ ts: s.ts, rpPct: s.rp.pct, rpDist: s.rp.dist, rtPct: s.rt.pct, rtDist: s.rt.dist, rsPlein: s.rs.plein, tds: s.tds.ppm, bad: s.tds.bad,
        pompe1: s.act.pompe1.etat, pompe2: s.act.pompe2.etat, ev1: s.act.ev1.etat, ev2: s.act.ev2.etat, ev3: s.act.ev3.etat, bottle: s.bottle.vol, mode: s.mode });
      if (this.history.length > 5000) this.history.shift();
    }
    srvTick() {
      const s = this.srv;
      if (s.online && this.now - s.lastMeasure > this.cfg.timeoutConnexion * 1000) {
        s.online = false; this.event('Plus de mesures reçues : ESP32 hors ligne');
        this.raise('conn', 'perte_connexion', 'critical', 'Perte de connexion avec l\'ESP32 : plus de mesures depuis ' + this.cfg.timeoutConnexion + ' s. Le système s\'arrête en sécurité.');
      }
    }

    snapshot() {
      const c = this.c, p = this.p, w = c.watch;
      const verifLeft = (w && (this.act.pompe1 === 'verification' || this.act.pompe2 === 'verification')) ? Math.max(0, Math.ceil(this.cfg.delaiVerif - (this.now - w.t0) / 1000)) : 0;
      const A = k => ({ etat: this.act[k], bloque: !!this.blocked[k] });
      return {
        ts: this.now, online: true, mode: c.mode, safety: c.safety, forced: c.forced, phase: c.phase, maintUntil: c.maintUntil, verifLeft,
        rp: { dist: +p.dRP.toFixed(1), pct: Math.round(this.rpPct()), xkc: p.dRP < this.cfg.rpBas },
        rt: { dist: +p.dRT.toFixed(1), pct: Math.round(this.rtPct()), xkc: !this.rtLow() },
        rs: { plein: this.rsFull(), niveau: p.rs },
        tds: { ppm: Math.round(p.tds), bad: c.bad },
        bottle: { vol: Math.round(p.bottle), cap: this.cfg.bouteilleCapacite, seuil: this.cfg.bouteilleSeuil, pleine: c.bottleBlocked || this.bottleFull() },
        act: { pompe1: A('pompe1'), pompe2: A('pompe2'), ev1: A('ev1'), ev2: A('ev2'), ev3: A('ev3') }
      };
    }

    /* ---------- commandes de l'utilisateur (via backend → ESP32) ---------- */
    refuse(msg) { this.raise('refus_' + this.nextId, 'commande_refusee', 'warning', msg.charAt(0).toUpperCase() + msg.slice(1) + '.'); this.event('Commande refusée : ' + msg); return { ok: false, msg }; }
    offline() { return !this.p.link || !this.srv.online; }

    command(t, a) {
      const c = this.c, p = this.p, cfg = this.cfg;
      if (this.offline()) return { ok: false, msg: 'ESP32 hors ligne : commande impossible' };
      if (c.mode !== 'manuel') return { ok: false, msg: 'Passez en mode manuel pour commander un actionneur' };
      const isEV = EVS.includes(t), L = LABEL[t];
      if (a === 'off') {
        if (t === 'pompe2' && this.anyEV()) return this.refuse('la pompe 2 doit rester en marche tant qu\'une électrovanne est ouverte');
        if (c.watch && (c.watch.src === t || (t === 'pompe2' && isEV))) this.stopTransfer('arrêt manuel');
        else if (isEV) this.act[t] = 'fermee'; else this.setPump(t, 'arret');
        this.event(L + ' arrêtée / fermée (manuel)'); return { ok: true };
      }
      if (this.blocked[t]) return this.refuse(L + ' bloquée : alerte à acquitter');
      if (this.running(t) || this.act[t] === 'ouverte') return { ok: true };
      if (t === 'pompe1') {
        if (this.running('pompe2')) return this.refuse('les pompes 1 et 2 ne fonctionnent jamais ensemble');
        if (this.anyEV()) return this.refuse('une électrovanne est ouverte');
        if (this.rtFull()) return this.refuse('RT est déjà plein');
        if (p.dRP >= cfg.rpBas) return this.refuse('niveau RP insuffisant (pompe à sec)');
        this.startFill('manual'); return { ok: true };
      }
      if (t === 'pompe2') {
        if (this.running('pompe1')) return this.refuse('les pompes 1 et 2 ne fonctionnent jamais ensemble');
        this.act.pompe2 = 'marche'; this.event('Pompe 2 démarrée (manuel)'); return { ok: true };
      }
      if (EVS.some(e => e !== t && this.act[e] === 'ouverte')) return this.refuse('une seule électrovanne peut être ouverte à la fois');
      if (this.running('pompe1')) return this.refuse('les pompes 1 et 2 ne fonctionnent jamais ensemble');
      if (this.rtLow()) return this.refuse('RT est déjà bas : rien à vidanger');
      if (t === 'ev1' && this.rpPct() >= cfg.rpMaxPct) return this.refuse('RP est rempli à ' + cfg.rpMaxPct + ' % ou plus');
      if (t === 'ev2' && c.bad) return this.refuse('eau de mauvaise qualité : EV2 interdite');
      if (t === 'ev2' && this.rsFull()) return this.refuse('RS est plein');
      if (t === 'ev3' && (c.bottleBlocked || this.bottleFull())) return this.refuse('bouteille d\'évacuation pleine : confirmer sa vidange');
      this.startEV(t, 'manual'); return { ok: true };
    }

    setMode(m, why) {
      const c = this.c;
      if (m === 'manuel') {
        if (this.offline()) return { ok: false, msg: 'ESP32 hors ligne' };
        this.stopAll(); c.mode = 'manuel';
        const d = this.cfg.delaiMaintenance; c.maintUntil = d > 0 ? this.now + d * 60000 : null;
        this.event('Mode manuel' + (d > 0 ? ' (retour automatique dans ' + d + ' min)' : '')); return { ok: true };
      }
      if (this.offline()) return { ok: false, msg: 'ESP32 hors ligne : retour au mode automatique impossible' };
      if (this.p.sensorFail) return { ok: false, msg: 'Capteur défaillant : mode automatique impossible' };
      c.mode = 'auto'; c.safety = false; c.maintUntil = null; c.forced = false; c.hold = 0;
      c.phase = this.rtFull() ? 'VIDANGE' : 'REMPLISSAGE';
      this.event('Mode automatique' + (why ? ' (' + why + ')' : '')); return { ok: true };
    }

    forcedDrain() {
      const c = this.c;
      if (this.offline()) return { ok: false, msg: 'ESP32 hors ligne : commande impossible' };
      if (c.sf) return { ok: false, msg: 'Capteur défaillant' };
      this.setMode('manuel'); this.event('Vidage forcé demandé : mode automatique désactivé');
      if (c.bad) {
        if (c.bottleBlocked || this.bottleFull()) { c.bottleBlocked = true; this.raise('bouteille', 'bouteille_pleine', 'critical', 'Bouteille d\'évacuation pleine : évacuation bloquée jusqu\'à « Bouteille vidée ».'); return { ok: false, msg: 'Bouteille pleine : évacuation impossible' }; }
        c.forced = true; this.startEV('ev3', 'forced'); return { ok: true, msg: 'Eau de mauvaise qualité : évacuation par EV3' };
      }
      if (this.rpPct() >= this.cfg.rpMaxPct) return this.refuse('RP est rempli à ' + this.cfg.rpMaxPct + ' % ou plus');
      if (this.rtLow()) return { ok: false, msg: 'RT est déjà bas' };
      c.forced = true; this.startEV('ev1', 'forced'); return { ok: true, msg: 'Vidage forcé RT → RP en cours' };
    }

    /* ---------- boucle temps réel ---------- */
    fast(sec) { for (let i = 0; i < sec; i++) this.step(); }
    start() {
      if (this.timer) return;
      this.timer = setInterval(() => { for (let i = 0; i < this.speed; i++) this.step(); this.notify('tick'); }, 1000);
    }
    subscribe(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
    notify(k) { this.subs.forEach(f => f(k)); }
  }

  /* Démarrage : on « rejoue » 45 min de fonctionnement pour que l'historique ne soit pas vide */
  window.createSim = function () {
    const s = new Sim(); s.now -= 45 * 60 * 1000; s.c.lastHist = s.now;
    for (let t = 0; t < 45 * 60; t++) {                    // scénario rejoué : RS vidé à la main, puis une eau de mauvaise qualité
      if (t === 12 * 60) s.p.pump3 = true;
      if (t === 24 * 60) s.p.tds = 1400;
      if (t === 30 * 60) s.p.tds = 430;
      if (t === 38 * 60) s.p.pump3 = true;
      if (t >= 24 * 60 && t < 30 * 60) s.p.tds = Math.max(s.p.tds, 1300);
      s.step();
    }
    s.alerts = []; s.keys.clear(); s.events = []; s.p.bottle = Math.min(s.p.bottle, 120); s.p.rs = Math.min(s.p.rs, 0.5); s.p.pump3 = false; s.c.bottleBlocked = false;
    s.now = Date.now(); s.srv.lastMeasure = s.now; s.c.maintUntil = null;
    s.event('Démonstration démarrée');
    return s;
  };
})();
