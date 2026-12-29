// Paramètres du système (page « Paramètres » du tableau de bord) : valeurs par défaut du rapport (§2.10, §3.5)
const serviceFirebase = require('./serviceFirestore');

const DEFAUTS = {
  rtHaut: 3.0, rtBas: 5.0, rpBas: 16, rpVide: 19, rpPlein: 3, rpMaxPct: 80,
  tdsSeuil: 900, tdsLectures: 3,
  bouteilleCapacite: 500, bouteilleSeuil: 490, rtSurface: 128,
  periodeMesure: 4, delaiVerif: 15, timeoutConnexion: 30, expirationCommande: 30,
  delaiMaintenance: 30, periodeHistorique: 20
};
// CORRECTION : constantes du programme de l'ESP32 (« fixe » dans la page Paramètres).
// D'anciennes valeurs enregistrées dans Firestore ne doivent pas les remplacer.
const FIXES = ['rpPlein', 'tdsLectures', 'bouteilleCapacite', 'bouteilleSeuil', 'rtSurface', 'periodeMesure', 'delaiVerif', 'timeoutConnexion'];
const DOC = { collection: 'configuration', id: 'systeme' };
let cache = null, cacheLe = 0;

let actualisation = null;
const lire = async () => {
  if (cache && Date.now() - cacheLe < 15000) return cache;            // évite une lecture Firestore à chaque mesure
  if (cache) {                                                        // cache périmé : on répond tout de suite et on actualise en arrière-plan
    if (!actualisation) actualisation = chargerDepuisFirestore().catch(() => { }).finally(() => { actualisation = null; });
    return cache;
  }
  // CORRECTION : au démarrage, on n'attend pas Firestore plus de 1 s (sinon l'ESP32 dépasse son délai de 2 s) :
  // on répond avec les valeurs par défaut et le chargement continue en arrière-plan.
  if (!actualisation) actualisation = chargerDepuisFirestore().finally(() => { actualisation = null; });
  let t;
  const attente = new Promise(r => { t = setTimeout(() => { if (!cache) cache = Object.assign({}, DEFAUTS); r(cache); }, 1000); });
  return Promise.race([actualisation, attente]).finally(() => clearTimeout(t));
};

const chargerDepuisFirestore = async () => {
  let doc = null;
  try { doc = await serviceFirebase.obtenirUnDocument(DOC.collection, DOC.id); }
  catch (e) { if (cache) { cacheLe = Date.now(); return cache; } }    // lecture impossible : on garde les derniers paramètres connus
  cache = Object.assign({}, DEFAUTS);
  if (doc) Object.keys(DEFAUTS).filter(k => !FIXES.includes(k)).forEach(k => { if (typeof doc[k] === 'number' && isFinite(doc[k])) cache[k] = doc[k]; });
  cacheLe = Date.now();
  return cache;
};

// Valide et enregistre un sous-ensemble de paramètres ; renvoie { erreur } ou { config }
const ecrire = async (entrant) => {
  const propre = {};
  for (const k of Object.keys(DEFAUTS)) {
    if (entrant[k] === undefined || FIXES.includes(k)) continue;
    const v = Number(entrant[k]);
    if (!isFinite(v) || v < 0) return { erreur: `Valeur invalide pour « ${k} »` };
    propre[k] = v;
  }
  const c = Object.assign({}, await lire(), propre);
  if (c.rtHaut >= c.rtBas) return { erreur: 'RT plein (rtHaut) doit être inférieur à RT bas (rtBas)' };
  if (c.rpPlein >= c.rpVide) return { erreur: 'La distance à 100 % (rpPlein) doit être inférieure à celle à 0 % (rpVide)' };
  if (c.bouteilleSeuil > c.bouteilleCapacite) return { erreur: 'Le seuil de la bouteille dépasse sa capacité' };
  await serviceFirebase.fusionnerDocument(DOC.collection, DOC.id, propre);
  cache = c; cacheLe = Date.now();
  return { config: c };
};

module.exports = { DEFAUTS, lire, ecrire };
