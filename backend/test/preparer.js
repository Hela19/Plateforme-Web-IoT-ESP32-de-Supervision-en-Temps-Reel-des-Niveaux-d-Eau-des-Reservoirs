// Remplace Firebase par une base simulee en memoire : les tests n'ecrivent jamais dans la vraie base.
const chemin = require.resolve('../config/firebase');
require.cache[chemin] = { id: chemin, filename: chemin, loaded: true, exports: require('./firebase-simule') };
