require('dotenv').config();
const app = require('./app');
const surveillance = require('./services/surveillanceService');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Serveur démarré sur http://localhost:${PORT}`);
  surveillance.demarrer();   // alerte « perte de connexion » si l'ESP32 n'envoie plus de mesures
});