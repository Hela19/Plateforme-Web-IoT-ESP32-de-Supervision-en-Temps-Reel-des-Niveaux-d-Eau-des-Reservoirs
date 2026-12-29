const express = require('express');
const router = express.Router();
const controleurReservoirs = require('../controleurs/controleurReservoirs');

// GET /api/reservoirs → liste tous les réservoirs
router.get('/', controleurReservoirs.obtenirTousLesReservoirs);

// GET /api/reservoirs/2 → un seul réservoir
router.get('/:id', controleurReservoirs.obtenirUnReservoir);

module.exports = router;