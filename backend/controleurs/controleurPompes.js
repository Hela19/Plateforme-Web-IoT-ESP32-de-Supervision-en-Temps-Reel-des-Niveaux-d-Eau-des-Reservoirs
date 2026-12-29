const serviceFirebase = require('../services/serviceFirestore');
const commandeService = require('../services/commandeService');
const { cibleDepuisId } = require('../utils/cibles');

const obtenirTousLesPompes = async (req, res) => {
  try {
    const pompes = await serviceFirebase.obtenirTousLesDocuments('pompes');
    res.json(pompes);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'erreur de serveur' });
  }
};

const obtenirUnePompe = async (req, res) => {
  try {
    const pompe = await serviceFirebase.obtenirUnDocument('pompes', req.params.id);   // (faute corrigée : 'ppmpes')
    if (pompe == null) {
      return res.status(404).json({ message: 'Pompe non trouvée' });
    }
    res.json(pompe);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'erreur de serveur' });
  }
};

// POST /api/pompes/:id/etat   corps : { "etat": "ON" | "OFF" }
// La commande est placée dans la file pour l'ESP32, qui vérifie les conditions de sécurité avant de l'exécuter.
// Tant que l'ESP32 n'est pas branché, l'état est aussi écrit directement (désactiver avec ECRIRE_ETAT_DIRECT=0).
const changerEtatPompe = async (req, res) => {
  try {
    const id = req.params.id;
    const etat = String(req.body.etat || '').toUpperCase();
    if (etat !== 'ON' && etat !== 'OFF') return res.status(400).json({ message: 'etat doit valoir ON ou OFF' });
    const commande = await commandeService.creer({ cible: cibleDepuisId('pompe', id), action: etat === 'ON' ? 'on' : 'off', utilisateur: req.utilisateur && req.utilisateur.uid });
    if (process.env.ECRIRE_ETAT_DIRECT !== '0') await serviceFirebase.fusionnerDocument('pompes', id, { etat });
    res.status(200).json({ message: 'etat a mis a jour', commandeId: commande.id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'erreur' });
  }
};

module.exports = { obtenirTousLesPompes, obtenirUnePompe, changerEtatPompe };
