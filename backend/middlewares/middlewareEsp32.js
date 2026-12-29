// L'ESP32 ne peut pas faire de connexion Firebase : il s'authentifie avec une clé secrète partagée (en-tête x-api-key).
// Définir ESP32_API_KEY dans le fichier .env (jamais dans le code ni sur GitHub).
const crypto = require('crypto');

const verifierCleEsp32 = (req, res, next) => {
  const attendue = process.env.ESP32_API_KEY;
  if (!attendue) return res.status(503).json({ message: 'ESP32_API_KEY non définie sur le serveur' });
  const recue = String(req.headers['x-api-key'] || '');
  const a = Buffer.from(recue), b = Buffer.from(attendue);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ message: 'Clé ESP32 invalide' });
  next();
};
module.exports = verifierCleEsp32;
