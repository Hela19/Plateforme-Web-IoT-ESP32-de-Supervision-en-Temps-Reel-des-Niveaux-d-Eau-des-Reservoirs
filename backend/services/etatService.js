// État temps réel du système, tenu EN MÉMOIRE (une mesure toutes les 4 s dépasserait le quota d'écritures Firestore).
// Firestore reçoit : un point d'historique toutes les `periodeHistorique` s ou à chaque changement d'état, et les documents
// réservoirs/pompes/électrovannes seulement lors d'un changement d'état ou toutes les 5 minutes.
const serviceFirebase = require('./serviceFirestore');
const configService = require('./configService');
const c = require('../utils/constants');

const PERIODE_DOCS_MS = 5 * 60 * 1000;
const ACTIONNEURS = ['pompe1', 'pompe2', 'ev1', 'ev2', 'ev3'];
const ID_DOC = { pompe1: c.POMPE_1, pompe2: c.POMPE_2, ev1: c.VANNE_1, ev2: c.VANNE_2, ev3: c.VANNE_3 };

const mem = { histo: null, recents: [], histoEchecLe: 0, chargementHisto: null, derniere: null, mesure: null, modeDemande: null, perteSignalee: false, derniereHisto: 0, derniersDocs: 0, signature: '', videeLe: 0 };

const nombre = (x, d = 0) => { const v = Number(x); return isFinite(v) ? v : d; };

const valider = (m) => {
  if (!m || typeof m !== 'object') return 'Corps JSON attendu';
  if (!m.rp || !m.rt || m.rp.distance === undefined || m.rt.distance === undefined) return 'rp.distance et rt.distance sont obligatoires';
  if (m.tds === undefined) return 'tds est obligatoire';
  return null;
};

// Enregistre une mesure envoyée par l'ESP32. Renvoie { accuse, ecritures }.
const enregistrerMesure = async (m) => {
  const cfg = await configService.lire(), maintenant = Date.now();
  const norm = {
    ts: maintenant,
    mode: m.mode === 'manuel' ? 'manuel' : 'auto', securite: !!m.securite, vidageForce: !!m.vidageForce, phase: m.phase || '',
    maintenanceJusquA: m.maintenanceJusquA || null, verifRestante: nombre(m.verifRestante),
    rp: { distance: nombre(m.rp.distance), niveau: Math.round(nombre(m.rp.niveau)) },
    rt: { distance: nombre(m.rt.distance), niveau: Math.round(nombre(m.rt.niveau)) },
    rs: { plein: !!(m.rs && m.rs.plein) },
    tds: Math.round(nombre(m.tds)), qualiteMauvaise: m.qualiteMauvaise !== undefined ? !!m.qualiteMauvaise : nombre(m.tds) > cfg.tdsSeuil,
    bouteille: { volume: Math.round(nombre(m.bouteille && m.bouteille.volume)) },
    actionneurs: {}, bloquees: { pompe1: !!(m.bloquees && m.bloquees.pompe1), pompe2: !!(m.bloquees && m.bloquees.pompe2) }
  };
  ACTIONNEURS.forEach(k => { norm.actionneurs[k] = (m.actionneurs && m.actionneurs[k]) || (k.startsWith('p') ? 'arret' : 'fermee'); });
  mem.mesure = norm; mem.derniere = maintenant; mem.perteSignalee = false;
  if (mem.modeDemande && norm.mode === mem.modeDemande) mem.modeDemande = null;

  const signature = JSON.stringify([norm.actionneurs, norm.mode, norm.qualiteMauvaise]);
  const changement = signature !== mem.signature, ecritures = [];
  if (changement || maintenant - mem.derniereHisto >= cfg.periodeHistorique * 1000) {
    mem.derniereHisto = maintenant;
    const doc = { horodatage: new Date(maintenant).toISOString(), ts: maintenant, rpPct: norm.rp.niveau, rpDist: norm.rp.distance, rtPct: norm.rt.niveau, rtDist: norm.rt.distance,
      rsPlein: norm.rs.plein, tds: norm.tds, bad: norm.qualiteMauvaise, pompe1: norm.actionneurs.pompe1, pompe2: norm.actionneurs.pompe2,
      ev1: norm.actionneurs.ev1, ev2: norm.actionneurs.ev2, ev3: norm.actionneurs.ev3, bottle: norm.bouteille.volume, mode: norm.mode };
    // sans await : la réponse à l'ESP32 ne doit pas attendre Firestore (lenteur ou coupure internet => -1 ou 500)
    mem.recents.push(doc); if (mem.recents.length > 2000) mem.recents.shift();   // gardé même si Firestore est indisponible
    serviceFirebase.ajouterDocument('mesures', doc).catch(e => console.error('[Firestore] historique non enregistré :', e.message)); ecritures.push('mesures');
  }
  if (changement || maintenant - mem.derniersDocs >= PERIODE_DOCS_MS) {
    mem.derniersDocs = maintenant;
    const q = norm.qualiteMauvaise ? 'mauvaise' : 'bonne';
    Promise.all([
      serviceFirebase.fusionnerDocument('reservoirs', c.RESERVOIR_PRINCIPAL, { niveau: norm.rp.niveau, distance: norm.rp.distance }),
      serviceFirebase.fusionnerDocument('reservoirs', c.RESERVOIR_TOIT, { niveau: norm.rt.niveau, distance: norm.rt.distance, tds: norm.tds, qualite: q }),
      serviceFirebase.fusionnerDocument('reservoirs', c.RESERVOIR_USAGE.trim(), { etat: norm.rs.plein ? 'plein' : 'non_plein' }),
      ...ACTIONNEURS.map(k => serviceFirebase.fusionnerDocument(k.startsWith('p') ? 'pompes' : 'electrovannes', ID_DOC[k],
        { etat: k.startsWith('p') ? ({ marche: 'ON', verification: 'ON', defaut: 'DEFAUT' })[norm.actionneurs[k]] || 'OFF' : ({ ouverte: 'ouverte', defaut: 'DEFAUT' })[norm.actionneurs[k]] || 'fermé' }))
    ]).catch(e => console.error('[Firestore] documents non mis à jour :', e.message));
    ecritures.push('documents');
  }
  mem.signature = signature;
  return { accuse: true, ecritures };
};

// Historique pour les courbes : anciens points lus UNE fois dans Firestore (1000 derniers), puis points récents tenus en mémoire.
// Si Firestore est indisponible (quota...), les courbes montrent quand même les points reçus depuis le démarrage du serveur.
const historique = async () => {
  const echecRecent = mem.histoEchecLe && Date.now() - mem.histoEchecLe < 60000;
  if (!mem.histo && !echecRecent) {
    if (!mem.chargementHisto) mem.chargementHisto = serviceFirebase.obtenirDerniersDocuments('mesures', 'ts', 1000)
      .then(d => { mem.histo = d.sort((a, b) => a.ts - b.ts); mem.histoEchecLe = 0; })
      .catch(e => { mem.histoEchecLe = Date.now(); console.error('[historique] lecture impossible :', e.message); })
      .finally(() => { mem.chargementHisto = null; });
    await mem.chargementHisto;
  }
  const debut = mem.recents.length ? mem.recents[0].ts : Infinity;
  return (mem.histo || []).filter(d => d.ts < debut).concat(mem.recents);
};

const enLigne = async () => {
  const cfg = await configService.lire();
  return mem.derniere !== null && Date.now() - mem.derniere <= cfg.timeoutConnexion * 1000;
};

// Photo de l'état pour GET /api/etat
const photo = async () => {
  const cfg = await configService.lire(), m = mem.mesure, online = await enLigne();
  if (!m) return { online: false, ts: null, mode: mem.modeDemande || 'auto', config: cfg, disponible: false };
  return {
    online, disponible: true, ts: m.ts, mode: mem.modeDemande && !online ? mem.modeDemande : m.mode, securite: m.securite, vidageForce: m.vidageForce, phase: m.phase,
    maintenanceJusquA: m.maintenanceJusquA, verifRestante: m.verifRestante, rp: m.rp, rt: m.rt, rs: m.rs,
    tds: { ppm: m.tds, mauvaise: m.qualiteMauvaise },
    bouteille: { volume: m.ts < mem.videeLe ? 0 : m.bouteille.volume, capacite: cfg.bouteilleCapacite, seuil: cfg.bouteilleSeuil, pleine: m.ts >= mem.videeLe && (!!m.bouteille.bloquee || m.bouteille.volume >= cfg.bouteilleSeuil) },
    actionneurs: m.actionneurs, bloquees: m.bloquees, config: cfg
  };
};

const demanderMode = (mode) => { mem.modeDemande = mode; };
const bouteilleVidee = () => { mem.videeLe = Date.now(); };
const signalerPerte = () => { if (mem.perteSignalee) return false; mem.perteSignalee = true; return true; };
const derniereMesureLe = () => mem.derniere;
const reinitialiser = () => Object.assign(mem, { histo: null, recents: [], histoEchecLe: 0, derniere: null, mesure: null, modeDemande: null, perteSignalee: false, derniereHisto: 0, derniersDocs: 0, signature: '', videeLe: 0 });

module.exports = { historique, valider, enregistrerMesure, photo, enLigne, demanderMode, bouteilleVidee, signalerPerte, derniereMesureLe, reinitialiser };
