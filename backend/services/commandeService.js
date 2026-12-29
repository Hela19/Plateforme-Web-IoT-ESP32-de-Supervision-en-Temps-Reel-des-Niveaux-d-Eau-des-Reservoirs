// File des commandes : l'utilisateur dépose une commande, l'ESP32 l'interroge régulièrement (polling) et la confirme.
// Une commande non récupérée dans le délai d'expiration (30 s par défaut) est abandonnée.
const serviceFirebase = require('./serviceFirestore');
const configService = require('./configService');

// La file est tenue EN MÉMOIRE : l'ESP32 l'interroge toutes les 2 s, ce qui ferait des dizaines de milliers de lectures
// Firestore par jour (quota gratuit : 50 000). Firestore ne sert que de journal des commandes.
const file = new Map();   // id -> commande
const nouvelId = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const journal = (id, donnees) => serviceFirebase.fusionnerDocument('commandes', id, donnees)
  .catch(e => console.error('[Firestore] commande non journalisée :', e.message));

const creer = async ({ cible, action, origine = 'manuel', donnees = {}, utilisateur = null }) => {
  const cfg = await configService.lire(), maintenant = Date.now();
  const commande = { cible, action, donnees, origine, utilisateur, statut: 'en_attente', horodatage: new Date(maintenant).toISOString(), creeLe: maintenant, expireLe: maintenant + cfg.expirationCommande * 1000 };
  const id = nouvelId();
  file.set(id, Object.assign({ id }, commande));
  journal(id, commande);
  return Object.assign({ id }, commande);
};

const enAttente = async () => {
  const maintenant = Date.now(), valides = [];
  for (const [id, c] of file) {
    if (c.statut !== 'en_attente') { if (maintenant - c.creeLe > 10 * 60 * 1000) file.delete(id); continue; }
    if (c.expireLe < maintenant) { c.statut = 'expiree'; journal(id, { statut: 'expiree' }); continue; }
    valides.push(c);
  }
  return valides.sort((a, b) => a.creeLe - b.creeLe);
};

const enregistrerResultat = async (id, statut, raison) => {
  const c = file.get(id);
  if (!c) return null;
  const maj = { statut, raison: raison || null, traiteLe: new Date().toISOString() };
  Object.assign(c, maj);
  journal(id, maj);
  return c;
};

module.exports = { creer, enAttente, enregistrerResultat };
