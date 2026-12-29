const serviceFirebase = require('../services/serviceFirestore');
const commandeService = require('../services/commandeService');
const { cibleDepuisId } = require('../utils/cibles');

const obtenirTousLesElectrovannes = async (req, res) => {
  try {
    const electrovannes = await serviceFirebase.obtenirTousLesDocuments('electrovannes');
    res.json(electrovannes);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'erreur de serveur' });
  }
};

const obtenirUneElectrovanne = async (req, res) => {
  try {
    const electrovanne = await serviceFirebase.obtenirUnDocument('electrovannes', req.params.id);
    if (electrovanne == null) {
      return res.status(404).json({ message: 'Electrovanne non trouvée' });
    }
    res.json(electrovanne);
  } catch (error) {
    console.error(error);                                   // (le console.error était placé après le return)
    return res.status(500).json({ message: 'erreur de serveur' });
  }
};

const normaliser = (e) => {
  const v = String(e || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (['ouverte', 'ouvert', 'open', 'on'].includes(v)) return 'ouverte';
  if (['fermee', 'ferme', 'closed', 'off'].includes(v)) return 'fermé';
  return null;
};

// POST /api/electrovannes/:id/etat   corps : { "etat": "ouverte" | "fermé" }
const changerEtatElectrovanne = async (req, res) => {
  try {
    const id = req.params.id, etat = normaliser(req.body.etat);
    if (!etat) return res.status(400).json({ message: 'etat doit valoir ouverte ou fermé' });
    const commande = await commandeService.creer({ cible: cibleDepuisId('ev', id), action: etat === 'ouverte' ? 'on' : 'off', utilisateur: req.utilisateur && req.utilisateur.uid });
    if (process.env.ECRIRE_ETAT_DIRECT !== '0') await serviceFirebase.fusionnerDocument('electrovannes', id, { etat });
    res.status(200).json({ message: 'etat a mis a jour', commandeId: commande.id });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ message: 'erreur' });
  }
};

module.exports = { obtenirUneElectrovanne, obtenirTousLesElectrovannes, changerEtatElectrovanne };
