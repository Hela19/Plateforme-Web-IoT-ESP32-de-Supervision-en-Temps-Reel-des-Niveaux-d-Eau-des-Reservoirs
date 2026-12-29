/* Configuration par défaut — valeurs issues du code Arduino et du rapport (§2.10, §3.5).
   Tout est modifiable depuis la page « Paramètres ». */
window.CFG = {
  apiBase: '',                // '' = même origine que la page (le backend sert le dossier public/)
  pollMs: 500,                // CORRECTION : état relu toutes les 0,5 s (lu en mémoire du serveur : aucun coût Firestore)
  defaults: {
    // Réservoir de toit RT (distance mesurée par Ultrason_2, en cm : petite distance = niveau haut)
    rtHaut: 3.0,              // RT plein si distance <= 3 cm
    rtBas: 5.0,               // RT bas (vide) si distance >= 5 cm
    // Réservoir principal RP (Ultrason_1)
    rpBas: 16,                // RP insuffisant si distance >= 16 cm -> pompe 1 interdite + alerte
    rpVide: 19,               // distance correspondant à 0 %   (À MESURER sur la maquette)
    rpPlein: 3,               // distance correspondant à 100 % (À MESURER sur la maquette)
    rpMaxPct: 80,             // RP >= 80 % : vidage forcé refusé / arrêté
    // Qualité de l'eau
    tdsSeuil: 900,           // ppm
    tdsLectures: 3,           // lectures consécutives avant de déclarer l'eau mauvaise
    // Bouteille d'évacuation
    bouteilleCapacite: 500,   // mL
    bouteilleSeuil: 490,      // mL
    rtSurface: 128,           // cm² : surface du fond de RT (À MESURER) -> volume = surface x baisse de niveau
    // Temporisations
    periodeMesure: 4,         // s
    delaiVerif: 15,           // s : absence de variation de niveau => panne / absence d'écoulement
    timeoutConnexion: 30,     // s sans réponse => arrêt de sécurité
    expirationCommande: 30,   // s : commande en attente non récupérée par l'ESP32
    delaiMaintenance: 30,     // min : retour automatique au mode auto après maintenance (0 = jamais)
    periodeHistorique: 20     // s : intervalle d'enregistrement de l'historique (quota Firestore)
  }
};
