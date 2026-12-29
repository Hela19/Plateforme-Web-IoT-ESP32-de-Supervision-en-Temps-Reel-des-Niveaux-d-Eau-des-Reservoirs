const { admin } = require('../config/firebase');

const verifierToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    return res.status(401).json({ message: 'Token manquant, connexion requise' });
  }

  const token = authHeader.split(' ')[1]; 

  try {
    
    const donneesUtilisateur = await admin.auth().verifyIdToken(token);
    req.utilisateur = donneesUtilisateur; 
    next(); 
  } catch (erreur) {
    return res.status(403).json({ message: 'Token invalide ou expiré' });
  }
};

module.exports = verifierToken;