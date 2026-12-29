// Routes utilisées par le tableau de bord : état temps réel, mode, vidage forcé, bouteille, paramètres, historique.
const serviceFirebase = require('../services/serviceFirestore');
const etat = require('../services/etatService');
const configService = require('../services/configService');
const commandeService = require('../services/commandeService');
const alertService = require('../services/alertService');

const uid = req => req.utilisateur && req.utilisateur.uid;

// GET /api/etat : dernière mesure de l'ESP32 (en mémoire), en ligne / hors ligne, mode, bouteille, paramètres
const lireEtat = async (req, res) => {
  try { res.json(await etat.photo()); }
  catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// POST /api/mode   { "mode": "auto" | "manuel" }
const changerMode = async (req, res) => {
  try {
    const mode = req.body && req.body.mode;
    if (mode !== 'auto' && mode !== 'manuel') return res.status(400).json({ message: 'mode doit valoir auto ou manuel' });
    const cfg = await configService.lire();
    const c = await commandeService.creer({ cible: 'mode', action: mode, donnees: mode === 'manuel' ? { delaiMaintenanceMin: cfg.delaiMaintenance } : {}, utilisateur: uid(req) });
    etat.demanderMode(mode);
    res.status(202).json({ message: 'mode ' + mode + ' demandé', commandeId: c.id });
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// POST /api/commandes   { "cible": "vidage_force", "action": "demarrer" }  (autres cibles : voir ESP32)
const CIBLES_AUTORISEES = { vidage_force: ['demarrer', 'arreter'] };
const creerCommande = async (req, res) => {
  try {
    const { cible, action } = req.body || {};
    if (!CIBLES_AUTORISEES[cible] || !CIBLES_AUTORISEES[cible].includes(action)) return res.status(400).json({ message: 'cible ou action inconnue' });
    const c = await commandeService.creer({ cible, action, utilisateur: uid(req) });
    res.status(202).json({ message: 'commande envoyée à l\'ESP32 (expire si elle n\'est pas récupérée à temps)', commandeId: c.id });
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// POST /api/bouteille/videe : confirmation que la bouteille d'évacuation a été vidée
const bouteilleVidee = async (req, res) => {
  try {
    await commandeService.creer({ cible: 'bouteille', action: 'videe', utilisateur: uid(req) });
    etat.bouteilleVidee();
    await serviceFirebase.fusionnerDocument('bouteille', 'principale', { volumeCumule: 0, derniereVidange: new Date().toISOString() });
    const ouvertes = await serviceFirebase.obtenirDocumentsOu('alertes', 'acquittee', false, serviceFirebase.CACHE_ALERTES_MS);
    for (const a of ouvertes.filter(x => x.type === 'bouteille_pleine')) await alertService.acquitter(a.id, uid(req));
    res.json({ message: 'compteur de la bouteille remis à zéro' });
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

const lireConfiguration = async (req, res) => {
  try { res.json(await configService.lire()); }
  catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};
const ecrireConfiguration = async (req, res) => {
  try {
    const r = await configService.ecrire(req.body || {});
    if (r.erreur) return res.status(400).json({ message: r.erreur });
    res.json(r.config);
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// GET /api/historique?depuis=<ms>&jusqua=<ms>&limite=<n>
const historique = async (req, res) => {
  try {
    const depuis = Number(req.query.depuis) || 0, jusqua = Number(req.query.jusqua) || Infinity, limite = Math.min(Number(req.query.limite) || 2000, 5000);
    const tout = await etat.historique();       // lu une seule fois dans Firestore, puis tenu en mémoire
    const lignes = tout.filter(m => m.ts >= depuis && m.ts <= jusqua).sort((a, b) => a.ts - b.ts).slice(-limite);
    res.json(lignes);
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

module.exports = { lireEtat, changerMode, creerCommande, bouteilleVidee, lireConfiguration, ecrireConfiguration, historique };
