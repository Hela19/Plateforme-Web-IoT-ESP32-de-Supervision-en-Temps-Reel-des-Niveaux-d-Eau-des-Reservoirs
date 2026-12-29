process.env.ESP32_API_KEY = 'cle-test';
const assert = require('assert');
const app = require('../app'), surveillance = require('../services/surveillanceService'), etat = require('../services/etatService');
const { db } = require('../config/firebase');
const T = { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' }, K = { 'x-api-key': 'cle-test', 'Content-Type': 'application/json' };
(async () => {
  const srv = app.listen(0); const base = 'http://localhost:' + srv.address().port;
  const j = async (m, p, h, b) => { const r = await fetch(base + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined }); let x = null; try { x = await r.json(); } catch (e) {} return [r.status, x]; };
  const mesure = (o) => Object.assign({ mode: 'auto', phase: 'VIDANGE', rp: { distance: 8.4, niveau: 68 }, rt: { distance: 3.8, niveau: 60 }, rs: { plein: false }, tds: 480, bouteille: { volume: 120 }, actionneurs: { pompe1: 'arret', pompe2: 'marche', ev1: 'fermee', ev2: 'ouverte', ev3: 'fermee' } }, o || {});
  let r;
  assert.equal((await j('GET', '/health'))[0], 200);
  r = await j('GET', '/api/etat'); assert.equal(r[1].online, false);
  assert.equal((await j('POST', '/api/mesures', {}, mesure()))[0], 401);
  assert.equal((await j('POST', '/api/mesures', K, { rp: {} }))[0], 400);
  r = await j('POST', '/api/mesures', K, mesure()); assert.equal(r[0], 200); assert.equal(r[1].accuse, true);
  r = await j('GET', '/api/etat'); assert.equal(r[1].online, true); assert.equal(r[1].rt.niveau, 60); assert.equal(r[1].actionneurs.ev2, 'ouverte'); assert.equal(r[1].bouteille.volume, 120);
  console.log('mesures/etat ok; ecritures:', Object.keys(db._store).map(k => k + ':' + db._store[k].size).join(' '));
  // commandes
  assert.equal((await j('POST', '/api/pompes/pompe_1/etat', {}, { etat: 'ON' }))[0], 401);
  r = await j('POST', '/api/pompes/pompe_1/etat', T, { etat: 'on' }); assert.equal(r[0], 200);
  assert.equal((await j('POST', '/api/pompes/pompe_1/etat', T, { etat: 'zzz' }))[0], 400);
  r = await j('POST', '/api/electrovannes/vanne_2/etat', T, { etat: 'ouverte' }); assert.equal(r[0], 200);
  r = await j('GET', '/api/commandes/en-attente', K); assert.deepEqual(r[1].map(c => c.cible + ':' + c.action), ['pompe1:on', 'ev2:on']);
  assert.equal((await j('GET', '/api/commandes/en-attente', {}))[0], 401);
  assert.equal((await j('POST', '/api/commandes/' + r[1][0].id + '/resultat', K, { statut: 'executee' }))[0], 200);
  assert.equal((await j('GET', '/api/commandes/en-attente', K))[1].length, 1);
  assert.equal((await j('POST', '/api/commandes/nope/resultat', K, { statut: 'executee' }))[0], 404);
  // expiration
  await j('POST', '/api/configuration', T, { expirationCommande: 0 });
  await new Promise(s => setTimeout(s, 20));
  await j('POST', '/api/mode', T, { mode: 'manuel' });
  await new Promise(s => setTimeout(s, 20));
  r = await j('GET', '/api/commandes/en-attente', K); assert.ok(!r[1].some(c => c.cible === 'mode'), 'commandes expirées abandonnées');
  await j('POST', '/api/configuration', T, { expirationCommande: 30 });
  // mode / vidage forcé
  assert.equal((await j('POST', '/api/mode', T, { mode: 'x' }))[0], 400);
  assert.equal((await j('POST', '/api/mode', T, { mode: 'auto' }))[0], 202);
  assert.equal((await j('POST', '/api/commandes', T, { cible: 'vidage_force', action: 'demarrer' }))[0], 202);
  assert.equal((await j('POST', '/api/commandes', T, { cible: 'x', action: 'y' }))[0], 400);
  r = await j('GET', '/api/commandes/en-attente', K); assert.deepEqual(r[1].map(c => c.cible).filter(x => x === 'mode' || x === 'vidage_force'), ['mode', 'vidage_force']);
  // alertes
  const al = { type: 'pompe_panne', gravite: 'critique', message: 'Pompe 1 en panne', cible: 'pompe1' };
  assert.equal((await j('POST', '/api/alertes', {}, al))[0], 401);
  r = await j('POST', '/api/alertes', K, al); assert.equal(r[0], 201); const id = r[1].alerte.id;
  assert.equal((await j('POST', '/api/alertes', K, al))[0], 200, 'une seule alerte par événement');
  assert.equal((await j('POST', '/api/alertes', K, { type: 'commande_refusee', message: 'a' }))[0], 201); assert.equal((await j('POST', '/api/alertes', K, { type: 'commande_refusee', message: 'a' }))[0], 201);
  assert.equal((await j('POST', '/api/alertes/' + id + '/acquitter', {}))[0], 401);
  r = await j('POST', '/api/alertes/' + id + '/acquitter', T); assert.equal(r[0], 200); assert.equal(r[1].alerte.acquittee, true);
  assert.equal((await j('POST', '/api/alertes/zzz/acquitter', T))[0], 404);
  r = await j('GET', '/api/commandes/en-attente', K); assert.ok(r[1].some(c => c.cible === 'alerte' && c.donnees.type === 'pompe_panne'));
  assert.equal((await j('POST', '/api/alertes', K, al))[0], 201, 'nouvel événement après acquittement');
  // bouteille
  await j('POST', '/api/alertes', K, { type: 'bouteille_pleine', gravite: 'critique', message: 'pleine' });
  assert.equal((await j('POST', '/api/bouteille/videe', T))[0], 200);
  r = await j('GET', '/api/alertes'); assert.ok(r[1].filter(a => a.type === 'bouteille_pleine').every(a => a.acquittee));
  r = await j('GET', '/api/etat'); assert.equal(r[1].bouteille.volume, 0);
  await new Promise(s => setTimeout(s, 5)); await j('POST', '/api/mesures', K, mesure({ bouteille: { volume: 130 } }));
  r = await j('GET', '/api/etat'); assert.equal(r[1].bouteille.volume, 130);
  // configuration
  assert.equal((await j('POST', '/api/configuration', T, { rtHaut: 9 }))[0], 400);
  assert.equal((await j('POST', '/api/configuration', T, { tdsSeuil: -1 }))[0], 400);
  r = await j('POST', '/api/configuration', T, { tdsSeuil: 900 }); assert.equal(r[1].tdsSeuil, 900);
  assert.equal((await j('GET', '/api/configuration'))[1].tdsSeuil, 900);
  await j('POST', '/api/configuration', T, { tdsSeuil: 1000 });
  // historique (écritures limitées)
  for (let i = 0; i < 5; i++) await j('POST', '/api/mesures', K, mesure());
  r = await j('GET', '/api/historique'); console.log('points d\'historique après ~8 mesures :', r[1].length); assert.ok(r[1].length <= 3);
  // perte de connexion
  (await require('../services/configService').lire()).timeoutConnexion = 1;
  await new Promise(s => setTimeout(s, 1300)); await surveillance.verifier(); await surveillance.verifier();
  r = await j('GET', '/api/alertes'); assert.equal(r[1].filter(a => a.type === 'perte_connexion').length, 1, 'une seule alerte de perte');
  r = await j('GET', '/api/etat'); assert.equal(r[1].online, false);
  // routes inconnues & front statique
  assert.equal((await j('GET', '/api/nimportequoi'))[0], 404);
  // anciennes routes
  r = await j('GET', '/api/pompes'); assert.equal(r[0], 200); assert.ok(r[1].some(p => p.id === 'pompe_1' && p.etat === 'ON'));
  r = await j('GET', '/api/pompes/pompe_1'); assert.equal(r[0], 200); assert.equal((await j('GET', '/api/pompes/xx'))[0], 404);
  console.log('TOUS LES TESTS PASSENT'); srv.close(); process.exit(0);
})().catch(e => { console.error('ECHEC', e); process.exit(1); });
