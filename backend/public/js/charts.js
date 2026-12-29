/* Graphique en courbes SVG minimal (axes temps, seuils, infobulle) — aucune bibliothèque externe */
(function () {
  'use strict';
  const pad2 = n => String(n).padStart(2, '0');
  const hm = t => { const d = new Date(t); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const hms = t => { const d = new Date(t); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()); };

  window.LineChart = function (el, o) {
    // o: {series:[{name,color,points:[[t,v]]}], yMin,yMax, unit, thresholds:[{v,label,color}], from,to, step:boolean}
    const W = 860, H = o.height || 260, m = { l: 46, r: 14, t: 12, b: 28 };
    const pts = o.series.flatMap(s => s.points);
    if (!pts.length) { el.innerHTML = '<p class="empty">Aucune mesure dans cette période.</p>'; return; }
    const t0 = o.from || Math.min(...pts.map(p => p[0])), t1 = o.to || Math.max(...pts.map(p => p[0]));
    const span = Math.max(1, t1 - t0), yMin = o.yMin, yMax = o.yMax;
    const X = t => m.l + (t - t0) / span * (W - m.l - m.r), Y = v => m.t + (1 - (v - yMin) / (yMax - yMin)) * (H - m.t - m.b);
    let g = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) { const v = yMin + (yMax - yMin) * i / ticks, y = Y(v); g += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text class="ax" x="${m.l - 8}" y="${y + 4}" text-anchor="end">${Math.round(v)}</text>`; }
    for (let i = 0; i <= 5; i++) { const t = t0 + span * i / 5; g += `<text class="ax" x="${X(t)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === 5 ? 'end' : 'middle'}">${span > 864e5 ? new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ' ' : ''}${hm(t)}</text>`; }
    (o.thresholds || []).forEach(th => { const y = Y(th.v); g += `<line class="thr" style="stroke:${th.color}" x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}"/><text class="thr-t" style="fill:${th.color}" x="${W - m.r - 4}" y="${y - 5}" text-anchor="end">${th.label}</text>`; });
    o.series.forEach(s => {
      if (!s.points.length) return; let d = '';
      s.points.forEach((p, i) => { const x = X(p[0]), y = Y(p[1]); d += i ? (o.step ? `H${x}V${y}` : `L${x},${y}`) : `M${x},${y}`; });
      g += `<path class="ln" style="stroke:${s.color}" d="${d}"/>`;
    });
    g += `<line id="cur" class="cur" y1="${m.t}" y2="${H - m.b}" x1="0" x2="0" visibility="hidden"/>`;
    const leg = o.series.map(s => `<span class="lg"><i style="background:${s.color}"></i>${s.name}</span>`).join('');
    el.innerHTML = `<div class="legend">${leg}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.label || 'Graphique'}">${g}</svg><div class="tip" hidden></div>`;
    const svg = el.querySelector('svg'), tip = el.querySelector('.tip'), cur = svg.querySelector('#cur');
    svg.addEventListener('pointermove', e => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W; if (x < m.l || x > W - m.r) return;
      const t = t0 + (x - m.l) / (W - m.l - m.r) * span; cur.setAttribute('x1', x); cur.setAttribute('x2', x); cur.setAttribute('visibility', 'visible');
      const rows = o.series.map(s => { let best = null; s.points.forEach(p => { if (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; }); return best ? `<div><i style="background:${s.color}"></i>${s.name} : <b>${String(best[1]).replace('.', ',')} ${o.unit || ''}</b></div>` : ''; }).join('');
      tip.innerHTML = `<div class="tt">${hms(t)}</div>${rows}`; tip.hidden = false;
      const left = (x / W) * r.width; tip.style.left = Math.min(r.width - 150, Math.max(0, left + 12)) + 'px';
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cur.setAttribute('visibility', 'hidden'); });
  };
})();
