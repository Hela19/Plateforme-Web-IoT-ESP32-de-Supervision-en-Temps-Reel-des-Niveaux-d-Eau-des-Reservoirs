const express = require('express');
const router = express.Router();
const controleursAlertes = require('../controleurs/controleurAlertes');
const verifierToken = require('../middlewares/middlewareAuthentification.js');
const verifierCleEsp32 = require('../middlewares/middlewareEsp32');

router.get('/', controleursAlertes.obtenirTousLesAlertes);
router.post('/', verifierCleEsp32, controleursAlertes.creerAlerte);
router.get('/:id', controleursAlertes.obtenirUneAlerte);
router.post('/:id/acquitter', verifierToken, controleursAlertes.acquitterAlerte);

module.exports = router;
