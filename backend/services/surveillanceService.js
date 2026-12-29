// Surveille l'arrivée des mesures : sans mesure pendant `timeoutConnexion` s, le serveur crée l'alerte « perte de connexion ».
const etat = require('./etatService');
const configService = require('./configService');
const alertes = require('./alertService');

let timer = null;
const verifier = async () => {
  try {
    const cfg = await configService.lire(), derniere = etat.derniereMesureLe();
    if (derniere === null || Date.now() - derniere <= cfg.timeoutConnexion * 1000) return;
    if (etat.signalerPerte()) {
      await alertes.creerAlerte({ type: 'perte_connexion', gravite: 'critique', source: 'serveur',
        message: `Perte de connexion avec l'ESP32 : plus de mesures depuis ${cfg.timeoutConnexion} s. Le système s'arrête en sécurité.` });
      console.warn('[surveillance] ESP32 hors ligne : alerte créée');
    }
  } catch (e) { console.error('[surveillance]', e.message); }
};
const demarrer = () => { if (!timer) { timer = setInterval(verifier, 2000); timer.unref && timer.unref(); } };
const arreter = () => { clearInterval(timer); timer = null; };
module.exports = { demarrer, arreter, verifier };
