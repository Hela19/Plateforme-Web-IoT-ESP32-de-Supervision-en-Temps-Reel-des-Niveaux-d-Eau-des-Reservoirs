const express=require('express');
const router = express.Router();
const controleursCapteurs=require('../controleurs/controleurCapteurs');
const verifierToken=require('../middlewares/middlewareAuthentification.js');


router.get('/',controleursCapteurs.obtenirTousLesCapteurs);
router.get('/:id',controleursCapteurs.obtenirUnCapteur);
router.post('/mesure',verifierToken,controleursCapteurs.enregistrerMesure);

module.exports=router;
