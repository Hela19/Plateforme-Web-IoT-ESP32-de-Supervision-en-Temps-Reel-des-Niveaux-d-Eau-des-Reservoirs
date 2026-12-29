// Routes appelées par l'ESP32 (authentification : en-tête x-api-key)
const etat = require('../services/etatService');
const commandeService = require('../services/commandeService');

// POST /api/mesures : l'ESP32 envoie ses mesures toutes les 4 s ; la réponse sert d'accusé de réception
const recevoirMesure = async (req, res) => {
  const erreur = etat.valider(req.body);
  if (erreur) return res.status(400).json({ message: erreur });
  try {
    const r = await etat.enregistrerMesure(req.body);
    res.json({ ok: true, accuse: r.accuse, ts: Date.now() });
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// GET /api/commandes/en-attente : interrogation périodique ; les commandes expirées sont abandonnées
const commandesEnAttente = async (req, res) => {
  try { res.json(await commandeService.enAttente()); }
  catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

// POST /api/commandes/:id/resultat   { "statut": "executee" | "refusee", "raison": "…" }
const resultatCommande = async (req, res) => {
  try {
    const { statut, raison } = req.body || {};
    if (!['executee', 'refusee'].includes(statut)) return res.status(400).json({ message: 'statut doit valoir executee ou refusee' });
    const c = await commandeService.enregistrerResultat(req.params.id, statut, raison);
    if (!c) return res.status(404).json({ message: 'Commande non trouvée' });
    res.json({ message: 'résultat enregistré' });
  } catch (e) { console.error(e); res.status(500).json({ message: 'erreur de serveur' }); }
};

module.exports = { recevoirMesure, commandesEnAttente, resultatCommande };
