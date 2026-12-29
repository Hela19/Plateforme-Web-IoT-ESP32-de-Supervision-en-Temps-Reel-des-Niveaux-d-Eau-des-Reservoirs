// POST /api/auth/login { email, password } → { token } (jeton d'identité Firebase, valable 1 h)
// Nécessite FIREBASE_API_KEY (clé Web du projet, Paramètres du projet > Général) dans le fichier .env
const login = async (req, res) => {
  const cle = process.env.FIREBASE_API_KEY;
  if (!cle) return res.status(501).json({ message: 'FIREBASE_API_KEY non définie : authentification non configurée' });
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ message: 'email et password obligatoires' });
  try {
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(cle), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true })
    });
    const j = await r.json();
    if (!r.ok) return res.status(401).json({ message: 'Identifiants incorrects' });
    res.json({ token: j.idToken, email: j.email, expireDans: Number(j.expiresIn) });
  } catch (e) { console.error(e); res.status(502).json({ message: 'Service d\'authentification injoignable' }); }
};
module.exports = { login };
