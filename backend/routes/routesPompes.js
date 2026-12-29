const express=require('express');
const router = express.Router();

const controleursPompes=require('../controleurs/controleurPompes');
const verifierToken=require('../middlewares/middlewareAuthentification.js');

router.get('/',controleursPompes.obtenirTousLesPompes);

router.get('/:id',controleursPompes.obtenirUnePompe);

router.post('/:id/etat', verifierToken, controleursPompes.changerEtatPompe)

module.exports=router;

