// Connexion a Firebase avec le SDK Admin.
// La cle du compte de service (config/serviceAccountKey.json) est exclue par .gitignore.
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');

const app = initializeApp({ credential: cert(require('./serviceAccountKey.json')) });
const db = getFirestore(app);
const admin = { auth: () => getAuth(app) };

module.exports = { admin, db };
