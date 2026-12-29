const serviceFirebase = require('../services/serviceFirestore');
const alertService = require('../services/alertService');
const commandeService = require('../services/commandeService');

const obtenirTousLesAlertes = async (req, res) => {
  try {
    const alertes = await serviceFirebase.obtenirTousLesDocuments('alertes', serviceFirebase.CACHE_ALERTES_MS);
    alertes.sort((a, b) => String(b.horodatage || '').localeCompare(String(a.horodatage || '')));
    res.json(alertes);
  } catch (error) {
    res.status(500).json({ message: 'erreur de serveur' });
    console.error(error);
  }
};

const obtenirUneAlerte = async (req, res) => {
  try {
    const alerte = await serviceFirebase.obtenirUnDocument('alertes', req.params.id);
    if (alerte == null) {
      return res.status(404).json({ message: 'Alerte non trouvée' });
    }
    res.json(alerte);
  } catch (error) {
    res.status(500).json({ message: 'erreur de serveur' });
    console.error(error);
  }
};

// POST /api/alertes  (ESP32, clé x-api-key) : { type, gravite, message, cible?, evenementId? } — une seule alerte par événement
const creerAlerte = async (req, res) => {
  try {
    const { type, gravite, message, cible, evenementId } = req.body || {};
    if (!type || !message) return res.status(400).json({ message: 'type et message sont obligatoires' });
    // CORRECTION : si Firestore est lent, on répond à l'ESP32 après 1 s et l'enregistrement continue en arrière-plan
    const enregistrement = alertService.creerAlerte({ type, gravite, message, cible: cible || null, evenementId: evenementId || null, source: 'esp32' });
    enregistrement.catch(e => console.error('[alertes] non enregistrée :', e.message));
    let t;
    const r = await Promise.race([enregistrement, new Promise(ok => { t = setTimeout(() => ok(null), 1000); })]).finally(() => clearTimeout(t));
    if (!r) return res.status(201).json({ message: 'alerte reçue, enregistrement en cours' });
    res.status(r.creee ? 201 : 200).json({ message: r.creee ? 'alerte créée' : 'alerte déjà ouverte', alerte: r.alerte });
  } catch (error) {
    // Firestore indisponible (quota...) : on répond 200 pour que l'ESP32 retire l'alerte de sa file
    // et continue à lire les commandes ; sinon elle renverrait la même alerte indéfiniment.
    console.error('[alertes] non enregistrée :', error.message);
    res.status(200).json({ message: 'alerte non enregistrée (base de données indisponible)' });
  }
};

// POST /api/alertes/:id/acquitter  (utilisateur connecté)
// L'ESP32 est prévenu par une commande : c'est l'acquittement qui débloque une pompe mise en défaut.
const acquitterAlerte = async (req, res) => {
  try {
    const alerte = await alertService.acquitter(req.params.id, req.utilisateur && req.utilisateur.uid);
    if (!alerte) return res.status(404).json({ message: 'Alerte non trouvée' });
    await commandeService.creer({ cible: 'alerte', action: 'acquitter', donnees: { alerteId: alerte.id, type: alerte.type, cible: alerte.cible || null }, utilisateur: req.utilisateur && req.utilisateur.uid });
    res.json({ message: 'alerte acquittée', alerte });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'erreur de serveur' });
  }
};

module.exports = { obtenirTousLesAlertes, obtenirUneAlerte, creerAlerte, acquitterAlerte };
