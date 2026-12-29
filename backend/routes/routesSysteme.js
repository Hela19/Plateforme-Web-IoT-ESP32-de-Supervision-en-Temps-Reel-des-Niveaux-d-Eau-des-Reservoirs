// Montées sous /api : tableau de bord (jeton Firebase) et ESP32 (clé x-api-key)
const express = require('express');
const router = express.Router();
const verifierToken = require('../middlewares/middlewareAuthentification.js');
const verifierCleEsp32 = require('../middlewares/middlewareEsp32');
const systeme = require('../controleurs/controleurSysteme');
const esp32 = require('../controleurs/controleurEsp32');
const auth = require('../controleurs/controleurAuth');

// Tableau de bord
router.post('/auth/login', auth.login);
router.get('/etat', systeme.lireEtat);
router.get('/historique', systeme.historique);
router.get('/configuration', systeme.lireConfiguration);
router.post('/configuration', verifierToken, systeme.ecrireConfiguration);
router.post('/mode', verifierToken, systeme.changerMode);
router.post('/commandes', verifierToken, systeme.creerCommande);
router.post('/bouteille/videe', verifierToken, systeme.bouteilleVidee);

// ESP32
router.post('/mesures', verifierCleEsp32, esp32.recevoirMesure);
router.get('/commandes/en-attente', verifierCleEsp32, esp32.commandesEnAttente);
router.post('/commandes/:id/resultat', verifierCleEsp32, esp32.resultatCommande);

module.exports = router;
