const serviceFirebase = require("../services/serviceFirestore");
const configService = require("./configService");

const verifierNiveauFaible = async (reservoir) => {
  try {
    const niveau = reservoir.niveau;
    if (niveau < 20) {
      console.log('Condition niveau faible déclenchée !');
      const alerte = {
        type: "niveau_faible",
        gravite: "avertissement",
        Typecible: "reservoir",
        IDcible: reservoir.id,
        message: "Niveau d'eau faible",
        dateCreation: new Date().toLocaleString("fr-FR"),
        lue: false,
        resolue: false,
        horodatage: new Date().toISOString(),
        acquittee: false,
      };
      await serviceFirebase.ajouterDocument("alertes", alerte);
      console.log(' alerte Condition niveau faible crée !');
    }
  } catch (error) {
    console.error(`Erreur lors de l'ajout d'un alerte `, error);
    throw new Error(`Impossible d'ajouter un alerte`);
  }
};

const verifierDebordement = async (reservoir) => {
  try {
    const niveau = reservoir.niveau;
    if (niveau > 96) {
      const alerte = {
        type: "debordement",
        gravite: "critique",
        Typecible: "reservoir",
        IDcible: reservoir.id,
        message: "il y a risque de debordement au " + reservoir.nom,
        dateCreation: new Date().toLocaleString("fr-FR"),
        lue: false,
        resolue: false,
        horodatage: new Date().toISOString(),
        acquittee: false,
      };
      await serviceFirebase.ajouterDocument("alertes", alerte);
      
    }
  } catch (error) {
    console.error(`Erreur lors de l'ajout d'un alerte `, error);
    throw new Error(`Impossible d'ajouter un alerte`);
  }
};

const verifierQualite = async (reservoir) => {
  try {
    const qualite = reservoir.qualite;
    const cfg = await configService.lire();               // seuil TDS du rapport : 1000 ppm (réglable dans Paramètres)
    if (qualite > cfg.tdsSeuil) {
      const alerte = {
        type: "mauvaise_qualite",
        gravite: "avertissement",
        Typecible: "reservoir",
        IDcible: reservoir.id,
        message: "la qualite d'eau est mauvaise dans" + reservoir.id,
        dateCreation: new Date().toLocaleString("fr-FR"),
        lue: false,
        resolue: false,
        horodatage: new Date().toISOString(),
        acquittee: false,
      };
      await serviceFirebase.ajouterDocument("alertes", alerte);
    }
  } catch (error) {
    console.error(`Erreur lors de l'ajout d'un alerte `, error);
    throw new Error(`Impossible d'ajouter un alerte`);
  }
};

const verifierAnomaliesReservoir = async (reservoir) => {
  await verifierNiveauFaible(reservoir);
  await verifierDebordement(reservoir);
  await verifierQualite(reservoir);
};

// ---------- Ajouts : alertes détectées par l'ESP32 et acquittement (rapport §2.4.4, §3.5.5) ----------

const GRAVITES = ['info', 'avertissement', 'critique'];
const TYPES_SANS_DEDOUBLONNAGE = ['commande_refusee'];   // chaque refus est un événement distinct

const creerAlerte = async ({ type, gravite = 'avertissement', message, cible = null, source = 'esp32', evenementId = null }) => {
  if (!type || !message) throw new Error('type et message obligatoires');
  if (!GRAVITES.includes(gravite)) gravite = 'avertissement';
  // Une seule alerte par événement : on ne recrée pas une alerte identique encore non acquittée
  if (!TYPES_SANS_DEDOUBLONNAGE.includes(type)) {
    const ouvertes = await serviceFirebase.obtenirDocumentsOu('alertes', 'acquittee', false, serviceFirebase.CACHE_ALERTES_MS);
    const doublon = ouvertes.find(a => (evenementId && a.evenementId === evenementId) || (!evenementId && a.type === type && (a.cible || null) === cible));
    if (doublon) return { alerte: doublon, creee: false };
  }
  const alerte = { type, gravite, message, cible, source, evenementId, horodatage: new Date().toISOString(), acquittee: false };
  const ajoutee = await serviceFirebase.ajouterDocument('alertes', alerte);
  return { alerte: ajoutee, creee: true };
};

const acquitter = async (id, utilisateur) => {
  const alerte = await serviceFirebase.obtenirUnDocument('alertes', id);
  if (!alerte) return null;
  if (alerte.acquittee) return alerte;
  const maj = { acquittee: true, horodatageAcquittement: new Date().toISOString(), acquittePar: utilisateur || null };
  await serviceFirebase.mettreAJourDocument('alertes', id, maj);
  return Object.assign(alerte, maj);
};

module.exports = { verifierNiveauFaible, verifierDebordement, verifierQualite, verifierAnomaliesReservoir, creerAlerte, acquitter, GRAVITES };
