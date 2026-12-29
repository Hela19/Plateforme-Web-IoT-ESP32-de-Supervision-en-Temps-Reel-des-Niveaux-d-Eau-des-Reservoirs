const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const path = require("path");
const app = express();

// CORRECTION : sinon page blanche sur le téléphone (serveur en HTTP sur le réseau local)
app.use(helmet({ strictTransportSecurity: false, contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } } }));
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

const routesReservoirs = require('./routes/routesReservoirs');
const routesCapteurs = require('./routes/routesCapteurs');
const routesPompes = require('./routes/routesPompes');
const routesElectrovannes = require('./routes/routesElectrovannes');
const routesAlertes = require('./routes/routesAlertes');
const routesSysteme = require('./routes/routesSysteme');

app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Backend IoT opérationnel' });
});

app.use('/api/reservoirs', routesReservoirs);
app.use('/api/capteurs', routesCapteurs);
app.use('/api/pompes', routesPompes);
app.use('/api/electrovannes', routesElectrovannes);
app.use('/api/alertes', routesAlertes);
app.use('/api', routesSysteme);

// Une route /api inconnue renvoie du JSON (et non la page HTML)
app.use('/api', (req, res) => res.status(404).json({ message: 'Route inconnue' }));

// Tableau de bord (dossier public/)
app.use(express.static(path.join(__dirname, 'public')));

module.exports = app;


