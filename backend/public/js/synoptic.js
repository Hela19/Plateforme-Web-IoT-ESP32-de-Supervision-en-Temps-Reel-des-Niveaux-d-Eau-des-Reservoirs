/* Synoptique de la maquette (même topologie que la maquette : RT en haut, RP en bas à gauche, RS en bas, bouteille à droite) */
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const $ = (r, id) => r.querySelector('#' + id);
  const fr = (x, n) => (x == null ? '–' : x.toFixed(n === undefined ? 1 : n).replace('.', ','));

  const P = {
    pump1: 'M70,480 H28 V100 H335',
    ev1: 'M450,160 V300 H190 V420',
    ev2: 'M450,160 V300 H520 V420',
    ev3: 'M450,160 V300 H790 V350'
  };
  const bow = (x, y, rot, id) => `<g id="${id}" class="valve st-off" transform="translate(${x} ${y}) rotate(${rot})"><path d="M-16,-12 L0,0 L-16,12 Z M16,-12 L0,0 L16,12 Z"/><circle r="3.2" class="hub"/></g>`;
  const pump = (x, y, id) => `<g id="${id}" class="pump st-off" transform="translate(${x} ${y})"><circle r="20" class="body"/><g class="rotor"><path d="M0,0 L0,-13 M0,0 L11.3,6.5 M0,0 L-11.3,6.5"/></g><circle r="3.4" class="hub"/></g>`;
  const tank = (id, x, y, w, h, name, sub) => `
    <text class="tname" x="${x}" y="${y - 10}">${name}</text><text class="tsub" x="${x + w}" y="${y - 10}" text-anchor="end">${sub}</text>
    <rect class="tank" x="${x}" y="${y}" width="${w}" height="${h}" rx="6"/>
    <rect id="${id}-fill" class="fill" x="${x + 2}" y="${y + h - 2}" width="${w - 4}" height="0" rx="3"/>`;

  window.Synoptic = {
    mount(el) {
      el.innerHTML = `<svg viewBox="0 0 900 560" role="img" aria-label="Synoptique de la maquette : réservoirs RP, RT, RS, pompes, électrovannes et bouteille d'évacuation">
      <defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" class="hatch-bg"/><line x1="0" y1="0" x2="0" y2="8" class="hatch-ln"/></pattern></defs>
      <g class="pipes">
        <path class="pipe" d="${P.pump1}"/><path class="pipe" d="M450,160 V300"/><path class="pipe" d="M190,300 H790"/>
        <path class="pipe" d="M190,300 V420"/><path class="pipe" d="M520,300 V420"/><path class="pipe" d="M790,300 V350"/>
        <path class="pipe pipe-manual" d="M400,490 H310"/>
      </g>
      <g class="flows">
        <path id="fl-pump1" class="flow" d="${P.pump1}"/><path id="fl-ev1" class="flow" d="${P.ev1}"/><path id="fl-ev2" class="flow" d="${P.ev2}"/><path id="fl-ev3" class="flow evac" d="${P.ev3}"/>
      </g>
      ${tank('rt', 335, 40, 230, 120, 'RT', 'toit')}
      ${tank('rp', 70, 420, 240, 120, 'RP', 'principal')}
      ${tank('rs', 400, 420, 240, 120, 'RS', 'sécurité')}
      <line id="rp-limit" class="limit" x1="70" x2="310" y1="0" y2="0"/><text id="rp-limit-t" class="limit-t" x="306" y="0" text-anchor="end">80 %</text>
      <text id="rt-pct" class="tval" x="450" y="104" text-anchor="middle">–</text><text id="rt-dist" class="tdist" x="450" y="126" text-anchor="middle">–</text>
      <text id="rp-pct" class="tval" x="190" y="484" text-anchor="middle">–</text><text id="rp-dist" class="tdist" x="190" y="506" text-anchor="middle">–</text>
      <text id="rs-pct" class="tval" x="520" y="488" text-anchor="middle">–</text><text id="rs-dist" class="tdist" x="520" y="510" text-anchor="middle">capteur XKC_RS</text>
      <!-- bouteille -->
      <path class="tank bottle" d="M772,372 h36 v12 q14,8 14,24 v62 q0,10 -10,10 h-44 q-10,0 -10,-10 v-62 q0,-16 14,-24 z"/>
      <rect id="bt-fill" class="fill evac" x="760" y="470" width="62" height="0"/>
      <line id="bt-limit" class="limit" x1="754" x2="828" y1="0" y2="0"/>
      <text class="tname" x="790" y="498" text-anchor="middle">Bouteille 0,5 L</text><text id="bt-val" class="tsub" x="790" y="516" text-anchor="middle">–</text>
      ${pump(28, 290, 'a-pompe1')}<text class="alabel" x="56" y="286">Pompe 1</text><text id="t-pompe1" class="astate" x="56" y="302">à l'arrêt</text>
      ${pump(450, 232, 'a-pompe2')}<text class="alabel" x="482" y="228">Pompe 2 · pression</text><text id="t-pompe2" class="astate" x="482" y="244">à l'arrêt</text>
      ${bow(190, 360, 90, 'a-ev1')}<text class="alabel" x="212" y="358">EV1</text><text id="t-ev1" class="astate" x="212" y="374">fermée</text>
      ${bow(520, 360, 90, 'a-ev2')}<text class="alabel" x="542" y="358">EV2</text><text id="t-ev2" class="astate" x="542" y="374">fermée</text>
      ${bow(650, 300, 0, 'a-ev3')}<text class="alabel" x="650" y="276" text-anchor="middle">EV3</text><text id="t-ev3" class="astate" x="650" y="334" text-anchor="middle">fermée</text>
      <g class="p3"><rect x="343" y="476" width="24" height="28" rx="5"/><circle cx="355" cy="488" r="6"/></g>
      <text class="astate" x="355" y="470" text-anchor="middle">Pompe 3</text><text class="astate" x="355" y="520" text-anchor="middle">manuelle</text>
      </svg>`;
      this.root = el;
    },
    update(s, cfg) {
      const r = this.root; if (!r || !s) return;
      const set = (id, t) => { const n = $(r, id); if (n) n.textContent = t; };
      // niveaux
      $(r, 'rt-fill').setAttribute('y', 40 + 120 - 2 - Math.max(0, 116 * s.rt.pct / 100)); $(r, 'rt-fill').setAttribute('height', Math.max(0, 116 * s.rt.pct / 100));
      $(r, 'rp-fill').setAttribute('y', 420 + 120 - 2 - Math.max(0, 116 * s.rp.pct / 100)); $(r, 'rp-fill').setAttribute('height', Math.max(0, 116 * s.rp.pct / 100));
      const rsH = s.rs.plein ? 116 : 46, rsf = $(r, 'rs-fill'); rsf.setAttribute('y', 420 + 120 - 2 - rsH); rsf.setAttribute('height', rsH); rsf.classList.toggle('hatched', !s.rs.plein);
      set('rt-pct', s.rt.pct + ' %'); set('rt-dist', fr(s.rt.dist) + ' cm');
      set('rp-pct', s.rp.pct + ' %'); set('rp-dist', fr(s.rp.dist) + ' cm');
      set('rs-pct', s.rs.plein ? 'Plein' : 'Non plein');
      const ly = 420 + 120 - 2 - 116 * cfg.rpMaxPct / 100; const lim = $(r, 'rp-limit'); lim.setAttribute('y1', ly); lim.setAttribute('y2', ly); $(r, 'rp-limit-t').setAttribute('y', ly - 4); set('rp-limit-t', cfg.rpMaxPct + ' %');
      const bh = 100 * Math.min(1, s.bottle.vol / s.bottle.cap); const bf = $(r, 'bt-fill'); bf.setAttribute('y', 470 - bh); bf.setAttribute('height', bh);
      const bl = 470 - 100 * s.bottle.seuil / s.bottle.cap; $(r, 'bt-limit').setAttribute('y1', bl); $(r, 'bt-limit').setAttribute('y2', bl);
      set('bt-val', s.bottle.vol + ' / ' + s.bottle.cap + ' mL');
      // actionneurs
      const A = s.act, cls = (e) => ({ marche: 'st-on', ouverte: 'st-on', verification: 'st-verif', defaut: 'st-def' })[e] || 'st-off';
      const txt = (k, e) => ({ marche: 'en marche', ouverte: 'ouverte', verification: 'vérification ' + (s.verifLeft ? s.verifLeft + ' s' : ''), defaut: 'en défaut', arret: 'à l\'arrêt', fermee: 'fermée' })[e] || e;
      ['pompe1', 'pompe2', 'ev1', 'ev2', 'ev3'].forEach(k => {
        const g = $(r, 'a-' + k); g.setAttribute('class', (k.startsWith('p') ? 'pump ' : 'valve ') + cls(A[k].etat)); set('t-' + k, txt(k, A[k].etat));
      });
      const p2 = A.pompe2.etat === 'marche' || A.pompe2.etat === 'verification', p1 = A.pompe1.etat === 'marche' || A.pompe1.etat === 'verification';
      $(r, 'fl-pump1').classList.toggle('on', p1);
      ['ev1', 'ev2', 'ev3'].forEach(k => $(r, 'fl-' + k).classList.toggle('on', p2 && A[k].etat === 'ouverte'));
    }
  };
})();
