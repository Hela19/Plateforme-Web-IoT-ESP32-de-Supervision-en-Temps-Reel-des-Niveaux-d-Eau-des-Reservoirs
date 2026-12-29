# Supervision IoT des niveaux d'eau (ESP32)

Plateforme Web de supervision en temps réel d'un système de pompage bidirectionnel : trois réservoirs, trois pompes, trois électrovannes et un ESP32.

Projet de fin d'année (PFA), Licence Analyse de Données et Big Data, ISIMS, Université de Sfax, 2026 / 2027.
Réalisé par **Hela Bouaziz**, encadré par **M. Mohamed Fourati**.

![Maquette](docs/maquette.jpg)

## Fonctionnalités

- Mesure des niveaux de RP et RT (ultrasons et XKC), de l'état de RS et de la qualité de l'eau (TDS)
- Mode automatique : l'ESP32 remplit RT, alimente RS ou évacue l'eau de mauvaise qualité
- Mode manuel : commande des pompes 1 et 2 et des électrovannes depuis le tableau de bord
- Sécurité : une seule électrovanne ouverte à la fois, arrêt après 15 s sans variation de niveau, arrêt d'urgence après 30 s sans réponse du serveur
- Alertes, historique avec courbes et export CSV

![Tableau de bord en mode démonstration](docs/tableau-de-bord.png)

*Tableau de bord en mode démonstration (valeurs simulées).*

## Architecture

```
Capteurs et relais <-> ESP32 <-- HTTP --> Serveur Node.js / Express <-- HTTPS --> Firebase
                                                    ^
                                                    | HTTP
                                             Tableau de bord Web
```

L'ESP32 vérifie toujours chaque commande avant de l'exécuter.

```
esp32/Code_Final/      programme de l'ESP32 (Arduino)
backend/               serveur Node.js / Express (API REST)
backend/public/        tableau de bord (HTML, CSS, JavaScript)
backend/test/          tests de l'API, avec une base simulée
docs/                  images
```

## Installation

### 1. Serveur

Il faut Node.js 22 ou plus et un projet Firebase avec Firestore et Authentication (e-mail / mot de passe).

```
cd backend
npm install
```

1. Copier `.env.example` sous le nom `.env` et remplir les valeurs.
2. Dans la console Firebase, *Paramètres du projet > Comptes de service*, générer une clé privée. L'enregistrer sous `backend/config/serviceAccountKey.json`.
3. Lancer le serveur avec `npm start`, puis ouvrir <http://localhost:3000>.

### 2. ESP32

Avec l'IDE Arduino, la carte *ESP32 Dev Module* et la bibliothèque ArduinoJson 7 :

1. Dans `esp32/Code_Final/`, copier `secrets.example.h` sous le nom `secrets.h`.
2. Y mettre le Wi-Fi, l'adresse IP du PC et la même clé `ESP32_API_KEY` que dans `.env`.
3. Ouvrir `Code_Final.ino`, choisir `LIEU` (1 = maison, 2 = faculté) et téléverser.

Le PC et l'ESP32 doivent être sur le même réseau.

### 3. Tests

```
cd backend
npm test
```

## Principaux seuils

| Paramètre | Valeur |
|---|---|
| RT plein / bas | 3 cm / 5 cm (distance au capteur) |
| RP insuffisant | 16 cm (distance au capteur) |
| Limite de remplissage de RP | 80 % |
| Eau de mauvaise qualité | plus de 900 ppm sur 3 lectures |
| Envoi des mesures | toutes les 4 s et à chaque changement d'état |
| Lecture des commandes par l'ESP32 | toutes les 2 s |
| Actualisation du tableau de bord | toutes les 0,5 s |

## Sécurité

Les fichiers `.env`, `secrets.h` et `serviceAccountKey.json` contiennent des secrets. Ils sont exclus par `.gitignore` et ne doivent jamais être publiés.
