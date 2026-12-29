const { db } = require('../config/firebase');

// Petit cache en mémoire : Firestore (offre gratuite) limite les lectures à 50 000 par jour.
// Un cache est vidé automatiquement dès que ce serveur écrit dans la même collection.
const cache = new Map();   // clé "collection|..." -> { t, valeur }
const depuisCache = (cle, ttlMs) => {
  if (!ttlMs) return null;
  const e = cache.get(cle);
  return e && Date.now() - e.t < ttlMs ? e.valeur : null;
};
// CORRECTION : les alertes ne sont écrites que par ce serveur, et chaque écriture vide le cache.
// On peut donc les garder 10 min au lieu de 30 s : elles sont relues seulement après un ajout ou une modification.
const CACHE_ALERTES_MS = 10 * 60 * 1000;
const versions = new Map();   // nombre d'écritures par collection : une lecture commencée avant une écriture n'est pas mise en cache
const version = (nomCollection) => versions.get(nomCollection) || 0;
const invalider = (nomCollection) => {
  versions.set(nomCollection, version(nomCollection) + 1);
  for (const k of [...cache.keys()]) if (k.startsWith(nomCollection + '|')) cache.delete(k);
};

const obtenirTousLesDocuments = async (nomCollection, ttlMs = 0) => {
  const cle = nomCollection + '|*';
  const enCache = depuisCache(cle, ttlMs);
  if (enCache) return enCache.slice();
  const v = version(nomCollection);
  try {
    const snapshot = await db.collection(nomCollection).get();
    const documents = [];
    snapshot.forEach((doc) => {
      documents.push({ id: doc.id, ...doc.data() });
    });
    if (ttlMs && v === version(nomCollection)) cache.set(cle, { t: Date.now(), valeur: documents });
    return documents.slice();
  } catch (erreur) {
    console.error(`Erreur lors de la récupération des documents de la collection "${nomCollection}":`, erreur);
    throw new Error(`Impossible de récupérer les documents de la collection "${nomCollection}"`);
  }
};
const obtenirUnDocument = async (nomCollection, id) => {
  try {
    const doc = await db.collection(nomCollection).doc(id).get();
    if (!doc.exists) {
      console.log(`Document non trouvé dans la collection "${nomCollection}"`);
      return null ;
    }
    return { id: doc.id, ...doc.data() };
  } catch (erreur) {
    console.error(`Erreur lors de la récupération du document "${id}" de la collection "${nomCollection}":`, erreur);
    throw new Error(`Impossible de récupérer le document "${id}" de la collection "${nomCollection}"`);
  }
};
const mettreAJourDocument = async (nomCollection, id, nouvellesDonnees) => {
  try {
    await db.collection(nomCollection).doc(id).update(nouvellesDonnees);
    invalider(nomCollection);
    return { id, ...nouvellesDonnees };
  } catch (erreur) {
    console.error(`Erreur lors de la mise à jour du document "${id}" de la collection "${nomCollection}":`, erreur);
    throw new Error(`Impossible de mettre à jour le document "${id}" de la collection "${nomCollection}"`);
  }
};

const ajouterDocument = async (nomCollection, nouvellesDonnees) => {
  try {
    const docRef = await db.collection(nomCollection).add(nouvellesDonnees);
    invalider(nomCollection);
    return { id: docRef.id, ...nouvellesDonnees };
  } catch (erreur) {
    console.error(`Erreur lors de l'ajout d'un document dans "${nomCollection}":`, erreur);
    throw new Error(`Impossible d'ajouter un document dans "${nomCollection}"`);
  }
};


// Crée le document s'il n'existe pas, sinon fusionne les champs (contrairement à update(), qui échoue si le document est absent)
const fusionnerDocument = async (nomCollection, id, donnees) => {
  try {
    await db.collection(nomCollection).doc(id).set(donnees, { merge: true });
    invalider(nomCollection);
    return { id, ...donnees };
  } catch (erreur) {
    console.error(`Erreur lors de l'écriture du document "${id}" de la collection "${nomCollection}":`, erreur);
    throw new Error(`Impossible d'écrire le document "${id}" de la collection "${nomCollection}"`);
  }
};

// Lecture filtrée (évite de relire toute la collection : quota de lectures Firestore)
const obtenirDocumentsOu = async (nomCollection, champ, valeur, ttlMs = 0) => {
  const cle = `${nomCollection}|${champ}|${valeur}`;
  const enCache = depuisCache(cle, ttlMs);
  if (enCache) return enCache.slice();
  const v = version(nomCollection);
  try {
    const snapshot = await db.collection(nomCollection).where(champ, '==', valeur).get();
    const documents = [];
    snapshot.forEach((doc) => documents.push({ id: doc.id, ...doc.data() }));
    if (ttlMs && v === version(nomCollection)) cache.set(cle, { t: Date.now(), valeur: documents });
    return documents.slice();
  } catch (erreur) {
    console.error(`Erreur lors de la recherche dans "${nomCollection}":`, erreur);
    throw new Error(`Impossible de lire la collection "${nomCollection}"`);
  }
};

// Les `limite` derniers documents d'une collection, triés sur `champ` (au lieu de relire toute la collection)
const obtenirDerniersDocuments = async (nomCollection, champ, limite) => {
  try {
    const snapshot = await db.collection(nomCollection).orderBy(champ, 'desc').limit(limite).get();
    const documents = [];
    snapshot.forEach((doc) => documents.push({ id: doc.id, ...doc.data() }));
    return documents;
  } catch (erreur) {
    console.error(`Erreur lors de la lecture de "${nomCollection}":`, erreur);
    throw new Error(`Impossible de lire la collection "${nomCollection}"`);
  }
};

module.exports = { CACHE_ALERTES_MS, obtenirDerniersDocuments, obtenirTousLesDocuments, obtenirUnDocument, mettreAJourDocument, ajouterDocument, fusionnerDocument, obtenirDocumentsOu };