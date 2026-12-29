// Convertit l'identifiant d'un document Firestore (pompe_1, vanne_2, ev3, 2…) en cible normalisée (pompe1, ev2…) utilisée par l'ESP32
const cibleDepuisId = (type, id) => {
  const num = String(id).replace(/\D/g, '');
  return (type === 'pompe' ? 'pompe' : 'ev') + num;
};
module.exports = { cibleDepuisId };
