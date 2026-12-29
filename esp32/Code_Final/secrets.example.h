// Copier ce fichier sous le nom secrets.h, puis remplir les valeurs.
// secrets.h est exclu par .gitignore : ne jamais le publier.
#pragma once

#if LIEU == 1                     // maison
  #define WIFI_SSID    "NOM_DU_WIFI"
  #define WIFI_PASS    "MOT_DE_PASSE_WIFI"
  #define SERVEUR_URL  "http://192.168.1.10:3000"   // IP du PC qui lance le serveur
#else                             // faculte (partage de connexion du telephone)
  #define WIFI_SSID    "NOM_DU_PARTAGE"
  #define WIFI_PASS    "MOT_DE_PASSE_PARTAGE"
  #define SERVEUR_URL  "http://192.168.43.10:3000"
#endif

#define ESP32_API_KEY  "MEME_CLE_QUE_DANS_LE_FICHIER_ENV"
