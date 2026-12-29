const express=require('express');
const router = express.Router();
const controleursElectrovannes=require('../controleurs/controleurElectrovannes');
const verifierToken=require('../middlewares/middlewareAuthentification.js');

router.get('/',controleursElectrovannes.obtenirTousLesElectrovannes);
router.get('/:id',controleursElectrovannes.obtenirUneElectrovanne);
router.post('/:id/etat', verifierToken, controleursElectrovannes.changerEtatElectrovanne);

module.exports=router;
