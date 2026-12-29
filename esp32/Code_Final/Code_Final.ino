#include <Preferences.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>              // bibliotheque ArduinoJson version 7
#include <esp_system.h>               // DIAG : raison du dernier redemarrage

// =====================================================
// WI-FI ET SERVEUR  (A MODIFIER)
// =====================================================
#define UTILISER_WIFI 1      // 1 = avec Wi-Fi et serveur, 0 = cable USB seulement

#define LIEU 1        // 1 = maison, 2 = faculte (partage de connexion du telephone)

#include "secrets.h"          // Wi-Fi, adresse du serveur et cle : copier secrets.example.h en secrets.h
#define SERVEUR_HTTPS    0                        // 1 si l'adresse commence par https://

#define PERIODE_MESURE_MS     4000      // envoi des mesures
#define ECART_MIN_ENVOI_MS    300       // CORRECTION : ecart minimal entre deux envois (envoi immediat)
#define REESSAI_ALERTE_MS     5000      // CORRECTION : delai avant de renvoyer une alerte refusee
#define PERIODE_COMMANDES_MS  2000      // lecture des commandes du tableau de bord
#define PERIODE_CONFIG_MS     60000     // lecture des parametres
#define DELAI_SERVEUR_MS      30000     // sans reponse du serveur pendant ce temps : arret de securite

#if SERVEUR_HTTPS
#include <WiFiClientSecure.h>
#endif

// =====================================================
// DIAG : JOURNAL DE DIAGNOSTIC (alimentation / Wi-Fi / serveur)
// LED bleue : eteinte = pas de Wi-Fi, clignote = Wi-Fi OK mais serveur muet, allumee = tout OK
// Le journal est garde en memoire : on le lit au demarrage suivant avec le cable USB du PC.
// =====================================================

#define LED_DIAG 2                  // LED bleue de la carte ESP32

Preferences diag;
int dernierCodeHttp = 999;
int dernierStatutWifi = -1;

const char *nomReset(esp_reset_reason_t r)
{
  switch (r)
  {
    case ESP_RST_POWERON:  return "mise sous tension";
    case ESP_RST_BROWNOUT: return "BROWNOUT (tension trop basse)";
    case ESP_RST_PANIC:    return "plantage";
    case ESP_RST_INT_WDT:
    case ESP_RST_TASK_WDT:
    case ESP_RST_WDT:      return "watchdog";
    case ESP_RST_SW:       return "redemarrage logiciel";
    default:               return "autre";
  }
}

// =====================================================
// PINS
// =====================================================

#define TRIG_RP 14
#define ECHO_RP 27

#define TRIG_RT 25
#define ECHO_RT 26

#define XKC_RP 33
#define XKC_RT 39
#define XKC_RS 34

#define FLOTTEUR 32

#define TDS_PIN 36

#define POMPE1 23
#define POMPE3 19      // pompe commune : aspire l'eau hors de RT

#define EV1 17         // RT -> RP : vidage force
#define EV2 16         // RT -> RS : bonne qualite
#define EV3 18         // RT -> bouteille / exterieur : mauvaise qualite

#define ON  LOW        // relais actifs a LOW
#define OFF HIGH


// =====================================================
// REGLAGES
// =====================================================

float RP_BAS  = 16.0;     // distance (cm) : RP presque vide
float RP_HAUT = 3.0;      // distance (cm) : RP plein            (AJOUT)
float RP_VIDE = 19.0;     // distance (cm) : vrai fond de RP = 0 % affiche (MESUREE). Ne sert PAS a l'arret (voir RP_BAS)
float RP_MAX_PCT = 80.0;  // %             : RP a sa limite : vidage vers RP refuse / arrete (CORRECTION, voir rapport)
float DELAI_MAINTENANCE_MIN = 30;   // minutes : retour automatique apres un mode manuel
float RT_BAS  = 5.0;      // distance (cm) : RT vide
float RT_VIDE = 7.5;      // distance (cm) : vrai fond de RT = 0 % affiche (MESUREE). Ne sert PAS aux arrets (voir RT_BAS)
float RT_HAUT = 3.0;      // distance (cm) : RT plein
float TDS_MAUVAIS = 900.00;

// XKC_RP et XKC_RT sont au NIVEAU BAS de RP et de RT : ils lisent 1 s'il y a de l'eau, 0 sinon.
// Pour RT, regler RT_BAS (plus haut) a la hauteur du XKC_RT.
#define RT_SAUT_MAX      1.0        // cm : un niveau de RT ne peut pas changer de plus que ca entre 2 mesures (~1,5 s)
#define TDS_MARGE_RETOUR 100.0      // ppm : l'eau redevient "bonne" seulement sous (seuil - marge) : EV2 / EV3 ne basculent plus
#define TDS_INTERVALLE   1000       // ms : temps minimal entre deux lectures comptees (3 lectures = environ 3 s)
#define TDS_ECHANTILLONS 15         // lectures analogiques par mesure (on garde la mediane : moins de parasites des pompes)
#define RT_ZONE_XKC      0.6        // cm : zone sous RT_BAS ou l'XKC peut deja voir de l'eau (mesure normale)
#define DELAI_DOUTE_RT   120000     // ms : ultrason RT en contradiction avec l'XKC pendant ce temps = defaut capteur
#define DELAI_PRESSION   500        // ms : pompe avant ouverture d'une EV (regle du rapport : pompe d'abord)
#define DELAI_ENTRE_EV   300        // ms : pause entre la fermeture d'une EV et l'ouverture d'une autre
#define NB_ECHOS         5          // nombre de mesures ultrason (on garde la mediane)
#define RT_DEBORDEMENT   2.5        // cm : sous cette distance l'eau touche presque le capteur
#define TEMPS_MAX_POMPE1 120000     // ms : duree maximale d'un remplissage de RT (securite)
#define DEBIT_EV3        90.0       // mL/s : debit reel vers la bouteille (A MESURER : volume recu / temps d'ouverture)
#define TEMPS_MAX_EV3    ((BOUTEILLE_SEUIL - BOUTEILLE_MARGE) / DEBIT_EV3)   // s : temps cumule pour atteindre l'arret.
                                    //      Securite independante de l'ultrason (il se trompe quand RT est tres plein)
#define DELAI_VERIF      15000      // ms : temps sans variation de niveau = defaut
#define SEUIL_VARIATION  0.1        // cm : variation minimale de RT (0,1 cm = environ 13 mL)
#define AMORCAGE_MS      10000      // ms : delai en plus pour la 1re verification apres un demarrage (tuyau a remplir)
#define RT_SURFACE       128.0      // cm2 : surface du fond de RT (valeur MESUREE : ne jamais la mettre plus petite,
                                    //       sinon le volume est sous-estime et la bouteille deborde)
#define BOUTEILLE_SEUIL  490.0      // mL : blocage de l'evacuation
#define BOUTEILLE_MARGE  40.0       // mL : on bloque un peu AVANT le seuil (l'eau continue de couler apres la fermeture)
#define FACTEUR_VOLUME   1.5        // calibration : volume reel / volume affiche (voir README : peser la bouteille)


// =====================================================
// ETATS
// =====================================================

bool modeAutomatique = true;
bool vidageForceRT = false;
bool securite = false;              // arret de securite (serveur injoignable)
unsigned long finManuel = 0;        // millis() de la fin du mode manuel (0 = pas de limite)

// Liaison serveur
unsigned long dernierAccuse = 0;    // millis() de la derniere reponse du serveur
unsigned long tMesure = 0, tCommandes = 0, tConfig = 0, tPauseReseau = 0, tWifi = 0;
unsigned long tAlerte = 0;          // CORRECTION : dernier essai d'envoi d'une alerte
bool nouvelleMesure = false;        // CORRECTION : les capteurs viennent d'etre lus
unsigned long tActivite = 0;        // CORRECTION : derniere fois qu'une pompe ou une EV etait active
unsigned long tEnvoi = 0;           // CORRECTION : dernier envoi de mesure (regulier ou immediat)
unsigned int  derniereSignature = 0;// CORRECTION : dernier etat envoye au serveur
bool wifiEtaitConnecte = false;     // CORRECTION : pour detecter le retour du Wi-Fi
bool commandeRecue = false;         // CORRECTION : une commande vient d'etre executee
long long decalageHorloge = 0;      // heure du serveur - millis()
bool horlogeConnue = false;
String dejaTraitees[8];             // identifiants des 8 dernieres commandes executees
int idxTraitees = 0;

// File des alertes a envoyer au serveur
String alerteType[6], alerteGravite[6], alerteMessage[6], alerteCible[6];
int nbAlertes = 0;

// Test de la panne des 15 s (commande T)
bool simulerPanne = false;
float niveauGele = 0;
int defautPompe = 0;                // 1 = pompe 1, 2 = pompe 2 (commune)
int dernierRS = 0;

enum EtatRT { REMPLISSAGE_RT, VIDANGE_RT };
EtatRT etatRT = REMPLISSAGE_RT;

// Alertes
String codeAlerte = "AUCUNE";
String messageAlerte = "Systeme normal";
bool alerteActive = false;
bool vidageArreteQualite = false;   // vidage force arrete a cause de la qualite (efface par A)

// AJOUT : defaut bloquant (jusqu'a K)
bool defautSysteme = false;
String codeDefaut = "";
String messageDefaut = "";

// AJOUT : qualite de l'eau
bool eauMauvaise = false;
int  compteurMauvais = 0;
int  compteurBon = 0;

// AJOUT : bouteille
Preferences prefs;
float volumeBouteille = 0;
float volumeSauve = 0;
float tempsEV3 = 0;             // secondes cumulees d'EV3 ouverte
unsigned long tDernierEV3 = 0;
float refVolume = -1;
float volumeEstime = 0;         // mL comptes au temps pendant que l'ultrason de RT n'est pas fiable
bool  bouteilleBloquee = false;
float dernierTDS = 0;

// AJOUT : derniers niveaux mesures et surveillance d'ecoulement
float dernierRP = 0, dernierRT = 0;
int   dernierXkcRP = 1, dernierXkcRT = 1;   // 1 = de l'eau au niveau du capteur bas
float rtFiable = -1;                         // dernier niveau de RT juge fiable (-1 = aucun)
bool  rtDouteux = false;                     // true = l'ultrason de RT n'est pas cru (voir corrigerRT)
unsigned long tDouteRT = 0;                  // debut de la periode de doute (0 = pas de doute)
int   sourceVerif = 0;
unsigned long tVerif = 0;
unsigned long tDebutSource = 0;
bool premiereFenetre = true;     // 1re fenetre de verification apres un demarrage
float refVerif = 0;


// =====================================================
// GESTION DES SORTIES (seulement lors d'un changement)
// =====================================================

const int TAILLE_TABLE_SORTIES = 40;

int  dernierEtatSortie[TAILLE_TABLE_SORTIES];
bool sortieInitialisee[TAILLE_TABLE_SORTIES] = { false };

void definirSortie(int pin, int valeur, const char *nom)
{
  if (sortieInitialisee[pin] && dernierEtatSortie[pin] == valeur)
  {
    return;
  }

  digitalWrite(pin, valeur);
  dernierEtatSortie[pin] = valeur;
  sortieInitialisee[pin] = true;

  Serial.print(nom);
  Serial.println(valeur == ON ? " : ON" : " : OFF");
}

bool sortieEstActive(int pin)
{
  return sortieInitialisee[pin] && (dernierEtatSortie[pin] == ON);
}

// AJOUT : ferme les 3 EV, puis arrete la pompe commune APRES elles
void fermerSortieRT()
{
  definirSortie(EV1, OFF, "EV1");
  definirSortie(EV2, OFF, "EV2");
  definirSortie(EV3, OFF, "EV3");

  if (sortieEstActive(POMPE3))
  {
    delay(DELAI_ENTRE_EV);
  }
  definirSortie(POMPE3, OFF, "Pompe3");
}

void arreterToutesLesSorties()
{
  definirSortie(POMPE1, OFF, "Pompe1");
  fermerSortieRT();
}

// AJOUT : ouvre UNE seule EV, pompe commune demarree avant
void ouvrirEV(int ev, const char *nom)
{
  if (sortieEstActive(ev))
  {
    return;                                  // deja ouverte
  }

  // les autres EV se ferment d'abord (la pompe reste en marche)
  if (ev != EV1) definirSortie(EV1, OFF, "EV1");
  if (ev != EV2) definirSortie(EV2, OFF, "EV2");
  if (ev != EV3) definirSortie(EV3, OFF, "EV3");
  delay(DELAI_ENTRE_EV);

  // la pompe demarre AVANT l'EV
  if (!sortieEstActive(POMPE3))
  {
    definirSortie(POMPE1, OFF, "Pompe1");    // jamais 2 pompes ensemble
    definirSortie(POMPE3, ON, "Pompe3");
    delay(DELAI_PRESSION);
  }

  definirSortie(ev, ON, nom);

  if (ev == EV3)
  {
    refVolume = dernierRT;                   // le comptage commence a l'ouverture (pas une seconde plus tard)
    tDernierEV3 = millis();
  }
}


// =====================================================
// AFFICHAGE
// =====================================================

void afficherBanniere(String titre, char caractere, int largeur)
{
  String ligne = "";
  for (int i = 0; i < largeur; i++) ligne += caractere;

  int espaces = (largeur - titre.length()) / 2;
  if (espaces < 0) espaces = 0;

  String ligneTitre = "";
  for (int i = 0; i < espaces; i++) ligneTitre += " ";
  ligneTitre += titre;

  Serial.println();
  Serial.println(ligne);
  Serial.println(ligneTitre);
  Serial.println(ligne);
}

void afficherValeur(const char *nom, float valeur, const char *unite)
{
  Serial.print(nom);
  Serial.print(" : ");
  Serial.print(valeur);
  Serial.println(unite);
}

void afficherValeurInt(const char *nom, int valeur)
{
  Serial.print(nom);
  Serial.print(" : ");
  Serial.println(valeur);
}


// =====================================================
// MESURES
// =====================================================

// Mediane de NB_ECHOS mesures : elimine les valeurs aberrantes (eclaboussures, echos parasites)
float distanceUltrason(int trigPin, int echoPin)
{
  float valeurs[NB_ECHOS];
  int n = 0;

  for (int i = 0; i < NB_ECHOS; i++)
  {
    digitalWrite(trigPin, LOW);
    delayMicroseconds(2);

    digitalWrite(trigPin, HIGH);
    delayMicroseconds(10);
    digitalWrite(trigPin, LOW);

    long duree = pulseIn(echoPin, HIGH, 30000);

    if (duree > 0)
    {
      valeurs[n++] = duree * 0.0343 / 2;
    }

    delay(30);                               // laisse l'echo precedent s'eteindre
  }

  if (n < 3)
  {
    return -1;                               // trop peu de mesures valides
  }

  // tri simple puis mediane
  for (int i = 1; i < n; i++)
  {
    float v = valeurs[i];
    int j = i - 1;
    while (j >= 0 && valeurs[j] > v)
    {
      valeurs[j + 1] = valeurs[j];
      j--;
    }
    valeurs[j + 1] = v;
  }

  return valeurs[n / 2];
}

// RP bas : UN SEUL des deux capteurs suffit (ultrason OU XKC) : la pompe ne tourne jamais a sec
bool rpBas(float niveauRP, int xkcRP)
{
  static bool vide = false;
  if (niveauRP >= RP_BAS || xkcRP == 0) vide = true;        // vide détecté
  else if (niveauRP < RP_BAS - 1.5 && xkcRP == 1) vide = false; // vraiment rempli
  return vide;
}

// CORRECTION : RP a sa limite de remplissage (80 % de la hauteur de RP, soit environ 3,8 cm) : plus de vidage de RT vers RP
float pourcentRP();
bool rpALaLimite()
{
  return pourcentRP() >= RP_MAX_PCT;
}

// RT vide : les DEUX capteurs doivent etre d'accord (ultrason ET XKC),
// car l'ultrason lit "bas" quand l'eau est trop pres de lui (zone aveugle)
bool rtVide(float niveauRT, int xkcRT)
{
  return niveauRT >= RT_BAS && xkcRT == 0;
}

// ZONE AVEUGLE de l'ultrason de RT : quand l'eau est a moins de 2-3 cm du capteur, il lit
// 5-6 cm, comme si RT etait vide. On ne croit pas une mesure si l'XKC bas voit de l'eau et que :
//   - elle dit "RT bas" (>= RT_BAS), ou
//   - le niveau a "chute" de plus de RT_SAUT_MAX cm depuis la derniere mesure fiable.
// Dans ce cas RT est considere PLEIN (le choix le plus prudent) jusqu'a ce que l'XKC ne voie plus d'eau.
float corrigerRT(float brut, int xkcRT)
{
  if (brut < 0)
  {
    return brut;                               // erreur de lecture : geree ailleurs
  }

  bool saut = (rtFiable >= 0 && brut - rtFiable > RT_SAUT_MAX);

  // CORRECTION : juste sous RT_BAS, l'XKC peut deja voir l'eau. Si la mesure suit la precedente sans saut, on la croit.
  bool continu = (rtFiable >= 0 && !saut && brut < RT_BAS + RT_ZONE_XKC);

  if (xkcRT == 1 && !continu && (saut || brut >= RT_BAS))
  {
    rtDouteux = true;
    if (tDouteRT == 0) tDouteRT = millis();

    Serial.print("RT : mesure ultrason douteuse (");
    Serial.print(brut);
    Serial.println(" cm) alors que l'XKC voit de l'eau -> RT considere PLEIN");

    // doute trop long : un des deux capteurs est en panne -> on arrete tout
    if (!defautSysteme && millis() - tDouteRT >= DELAI_DOUTE_RT)
    {
      defautSysteme = true;
      arreterToutesLesSorties();
      codeDefaut = "capteur";
      defautPompe = 0;
      messageDefaut = "Ultrason RT et XKC RT en contradiction depuis 2 min (verifier les deux capteurs)";
    }
    return RT_HAUT;
  }

  rtDouteux = false;
  tDouteRT = 0;
  rtFiable = brut;
  return brut;
}

float lireTDS()
{
  // CORRECTION : mediane de plusieurs lectures (une seule lecture etait trop sensible aux parasites)
  int v[TDS_ECHANTILLONS];
  for (int i = 0; i < TDS_ECHANTILLONS; i++)
  {
    int x = analogRead(TDS_PIN);
    int j = i - 1;
    while (j >= 0 && v[j] > x) { v[j + 1] = v[j]; j--; }
    v[j + 1] = x;
    delay(2);
  }
  int adcTDS = v[TDS_ECHANTILLONS / 2];
  float voltageTDS = adcTDS * 3.3 / 4095.0;

  float tds =
    (133.42 * voltageTDS * voltageTDS * voltageTDS
    - 255.86 * voltageTDS * voltageTDS
    + 857.39 * voltageTDS) * 0.5;

  return tds;
}

// AJOUT : 3 mesures consecutives pour passer a "mauvaise" ET 3 pour revenir a "bonne"
// (evite les bascules EV2 <-> EV3 quand le TDS oscille autour du seuil)
// CORRECTION : lectures espacees d'au moins 1 s, et marge pour revenir a "bonne".
// Entre (seuil - marge) et le seuil, on garde l'etat actuel.
void evaluerQualite(float tds, bool immediat = false)
{
  static unsigned long tLecture = 0;
  if (!immediat && millis() - tLecture < TDS_INTERVALLE) return;
  tLecture = millis();

  if (tds > TDS_MAUVAIS)
  {
    compteurBon = 0;
    if (compteurMauvais < 3) compteurMauvais++;
    if (compteurMauvais >= 3) eauMauvaise = true;
  }
  else if (tds <= TDS_MAUVAIS - TDS_MARGE_RETOUR || !eauMauvaise)
  {
    compteurMauvais = 0;
    if (compteurBon < 3) compteurBon++;
    if (compteurBon >= 3) eauMauvaise = false;
  }
  else
  {
    compteurBon = 0;                         // zone intermediaire : l'eau reste "mauvaise"
    compteurMauvais = 0;
  }
}


// =====================================================
// AJOUT : BOUTEILLE D'EVACUATION (EV3)
// =====================================================

void sauverBouteille()
{
  prefs.putFloat("volume", volumeBouteille);
  prefs.putFloat("temps", tempsEV3);
  prefs.putBool("bloquee", bouteilleBloquee);
  volumeSauve = volumeBouteille;
}

// volume evacue = surface de RT x baisse de niveau (la distance augmente)
void compterBouteille(float niveauRT)
{
  if (!sortieEstActive(EV3))
  {
    if (refVolume >= 0) sauverBouteille();
    refVolume = -1;
    volumeEstime = 0;
    tDernierEV3 = 0;
    return;
  }

  if (refVolume < 0) refVolume = niveauRT;

  // temps cumule d'EV3 ouverte (securite independante du capteur ultrason)
  unsigned long maintenant = millis();
  float dt = (tDernierEV3 != 0) ? (maintenant - tDernierEV3) / 1000.0 : 0;
  tempsEV3 += dt;
  tDernierEV3 = maintenant;

  if (rtDouteux)
  {
    // CORRECTION : niveau fige a RT_HAUT : on compte au temps, sinon tout le volume arrive d'un coup ensuite
    volumeBouteille += DEBIT_EV3 * dt;
    volumeEstime += DEBIT_EV3 * dt;
  }
  else if (niveauRT > refVolume + 0.1)
  {
    float baisse = RT_SURFACE * (niveauRT - refVolume) * FACTEUR_VOLUME;
    if (baisse > volumeEstime) volumeBouteille += baisse - volumeEstime;   // la partie deja estimee n'est pas comptee 2 fois
    volumeEstime = 0;
    refVolume = niveauRT;
  }
  else if (niveauRT < refVolume)
  {
    refVolume = niveauRT;
  }

  if ((volumeBouteille >= BOUTEILLE_SEUIL - BOUTEILLE_MARGE || tempsEV3 >= TEMPS_MAX_EV3) && !bouteilleBloquee)
  {
    bouteilleBloquee = true;
    sauverBouteille();
  }
  else if (volumeBouteille - volumeSauve >= 25)
  {
    sauverBouteille();
  }
}


// =====================================================
// AJOUT : VERIFICATION D'ECOULEMENT (defaut pompe / EV)
// =====================================================

void verifierEcoulement(float niveauRT)
{
  int source = 0;

  if (sortieEstActive(POMPE1)) source = 1;
  else if (sortieEstActive(POMPE3))
  {
    if (sortieEstActive(EV1)) source = 2;
    else if (sortieEstActive(EV2)) source = 3;
    else if (sortieEstActive(EV3)) source = 4;
  }

  // nouvelle source (ou rien en marche) : on repart de zero
  if (source == 0 || source != sourceVerif)
  {
    sourceVerif = source;
    tVerif = millis();
    tDebutSource = tVerif;
    refVerif = niveauRT;
    premiereFenetre = true;
    return;
  }

  // securite : un remplissage de RT ne doit jamais durer indefiniment
  if (source == 1 && millis() - tDebutSource >= TEMPS_MAX_POMPE1)
  {
    defautSysteme = true;
    arreterToutesLesSorties();
    codeDefaut = "pompe_panne";
    defautPompe = 1;
    messageDefaut = "Pompe1 : RT n'est pas plein apres 2 min (verifier le capteur de RT)";
    return;
  }

  // RT presque au contact du capteur (zone aveugle) : la mesure ne varie plus, ce n'est pas une panne
  if (source != 1 && niveauRT <= RT_DEBORDEMENT)
  {
    tVerif = millis();
    refVerif = niveauRT;
    return;
  }

  // le niveau de RT varie : tout va bien
  if (fabs(niveauRT - refVerif) >= SEUIL_VARIATION)
  {
    refVerif = niveauRT;
    tVerif = millis();
    premiereFenetre = false;                 // l'eau circule : la verification est confirmee
    return;
  }

  // la 1re verification attend un peu plus (amorcage du tuyau)
  unsigned long delaiMax = DELAI_VERIF + ((premiereFenetre && !simulerPanne) ? AMORCAGE_MS : 0);

  if (millis() - tVerif >= delaiMax)
  {
    defautSysteme = true;
    arreterToutesLesSorties();

    char detail[80];
    snprintf(detail, sizeof detail, " [RT %.1f -> %.1f cm en %d s]%s", refVerif, niveauRT, (int)((millis() - tVerif) / 1000), simulerPanne ? " (TEST)" : "");

    if (source == 1)
    {
      codeDefaut = "pompe_panne";
      defautPompe = 1;
      messageDefaut = String("Pompe1 : aucune variation du niveau de RT") + detail;
    }
    else
    {
      codeDefaut = "absence_ecoulement";
      defautPompe = 2;
      messageDefaut = String(source == 2 ? "Pompe3+EV1" : source == 3 ? "Pompe3+EV2" : "Pompe3+EV3") + " : aucune variation du niveau de RT" + detail;
    }
  }
}


// =====================================================
// ALERTES
// =====================================================

// Ajoute une alerte a la file d'envoi (envoyee au serveur par envoyerAlertes)
void ajouterALaFile(String type, String gravite, String message, String cible)
{
  if (nbAlertes >= 6) return;
  alerteType[nbAlertes] = type;
  alerteGravite[nbAlertes] = gravite;
  alerteMessage[nbAlertes] = message;
  alerteCible[nbAlertes] = cible;
  nbAlertes++;
}

// type = type d'alerte du tableau de bord (pompe_panne, bouteille_pleine, ...)
// envoyer = false : alerte affichee seulement sur le moniteur serie
void creerAlerte(String code, String gravite, String message, String cible, bool envoyer)
{
  if (codeAlerte != code || !alerteActive)
  {
    codeAlerte = code;
    messageAlerte = message;
    alerteActive = true;

    afficherBanniere("NOUVELLE ALERTE", '*', 32);
    Serial.print("Code : ");
    Serial.println(codeAlerte);
    Serial.print("Message : ");
    Serial.println(messageAlerte);
    Serial.println("********************************");

    if (envoyer) ajouterALaFile(code, gravite, message, cible);
  }
}

void effacerAlerte()
{
  if (alerteActive)
  {
    Serial.println("Alerte resolue.");

    codeAlerte = "AUCUNE";
    messageAlerte = "Systeme normal";
    alerteActive = false;
  }
}

void verifierAlertes(float niveauRP, float niveauRT, int xkcRP, int xkcRT, int xkcRS)
{
  if (securite)
  {
    creerAlerte("perte_connexion", "critique", "Plus de reponse du serveur : arret de securite", "", false);
    return;
  }

  if (niveauRP < 0 || niveauRT < 0)
  {
    creerAlerte("capteur", "critique", "Erreur de lecture d'un capteur ultrason", "", true);
    return;
  }

  if (defautSysteme)
  {
    creerAlerte(codeDefaut, "critique", messageDefaut + " (acquitter l'alerte)", defautPompe == 1 ? "pompe1" : defautPompe == 2 ? "pompe2" : "rt", true);
    return;
  }

  if (vidageArreteQualite)
  {
    creerAlerte("qualite", "avertissement", "Eau mauvaise : vidage force arrete - revenir en mode automatique", "", true);
    return;
  }

  if (bouteilleBloquee)
  {
    creerAlerte("bouteille_pleine", "critique", "Bouteille pleine - evacuation bloquee (confirmer qu'elle est videe)", "", true);
    return;
  }

  if (rtDouteux)
  {
    // affichee seulement sur le moniteur serie (arrive a chaque remplissage proche du plein)
    creerAlerte("rt_douteux", "avertissement", "Ultrason RT douteux (zone aveugle) : RT considere plein", "rt", false);
    return;
  }

  if (niveauRT <= RT_DEBORDEMENT)
  {
    creerAlerte("debordement", "critique", "RT presque debordant (eau tres proche du capteur)", "rt", true);
    return;
  }

  if (rpBas(niveauRP, xkcRP))
  {
    creerAlerte("niveau_rp_faible", "avertissement", "Niveau d'eau faible dans le reservoir principal RP", "rp", true);
    return;
  }

  if (rtVide(niveauRT, xkcRT))
  {
    creerAlerte("niveau_faible", "info", "Niveau d'eau faible dans le reservoir toit RT", "rt", false);
    return;
  }

  if (xkcRS == 1)
  {
    creerAlerte("rs_plein", "info", "Le reservoir de securite RS est plein", "rs", false);
    return;
  }

  if (eauMauvaise)
  {
    creerAlerte("qualite", "avertissement", "Qualite de l'eau mauvaise - TDS trop eleve", "rt", true);
    return;
  }

  if (alerteActive)
  {
    effacerAlerte();
  }
}


// =====================================================
// MODES ET COMMANDES
// (chaque fonction renvoie "" si c'est accepte, sinon la raison du refus)
// =====================================================

// Mode manuel : tout s'arrete, retour automatique apres 'minutes'
void entrerManuel(float minutes)
{
  afficherBanniere("MODE MANUEL", '=', 32);

  arreterToutesLesSorties();

  modeAutomatique = false;
  vidageForceRT = false;

  if (minutes <= 0) minutes = DELAI_MAINTENANCE_MIN;
  finManuel = millis() + (unsigned long)(minutes * 60000.0);

  Serial.print("Retour automatique dans ");
  Serial.print(minutes);
  Serial.println(" min");
}

String demarrerVidageForce()
{
  afficherBanniere("VIDAGE FORCE DEMANDE", '=', 32);

  if (securite) return "systeme en arret de securite";
  if (defautSysteme) return "defaut en cours : l'acquitter d'abord";
  if (rtVide(dernierRT, dernierXkcRT)) return "RT est deja bas";

  // eau de mauvaise qualite : le vidage force est interdit (jamais vers RP)
  if (eauMauvaise)
  {
    vidageArreteQualite = true;
    return "eau de mauvaise qualite : vidage force impossible";
  }
  if (rpALaLimite()) return "RP est a sa limite de remplissage";

  modeAutomatique = false;
  vidageForceRT = true;
  finManuel = millis() + (unsigned long)(DELAI_MAINTENANCE_MIN * 60000.0);

  definirSortie(POMPE1, OFF, "Pompe1");
  definirSortie(EV2, OFF, "EV2");
  definirSortie(EV3, OFF, "EV3");

  ouvrirEV(EV1, "EV1");                       // la pompe demarre avant EV1

  Serial.println("Mode automatique : DESACTIVE");
  Serial.println("RT -> RP");
  return "";
}

void arreterVidageForce()
{
  fermerSortieRT();                           // EV1 se ferme, puis la pompe
  vidageForceRT = false;

  afficherBanniere("VIDAGE FORCE TERMINE", '=', 32);
  Serial.println("Systeme reste en MODE MANUEL");
}

String reprendreAutomatique()
{
  afficherBanniere("REPRISE AUTOMATIQUE", '=', 32);

  if (defautSysteme) return "defaut en cours : l'acquitter d'abord";

#if UTILISER_WIFI
  if (millis() - dernierAccuse >= DELAI_SERVEUR_MS) return "serveur injoignable : retour automatique impossible";
#endif

  arreterToutesLesSorties();

  securite = false;
  vidageForceRT = false;
  vidageArreteQualite = false;
  modeAutomatique = true;
  finManuel = 0;
  etatRT = REMPLISSAGE_RT;

  Serial.println("Mode automatique : ACTIVE");
  Serial.println("Cycle : RP -> RT -> RS");
  return "";
}

// Acquittement d'un defaut de pompe / d'ecoulement : debloque le systeme
void acquitterDefaut()
{
  if (!defautSysteme) return;

  defautSysteme = false;
  defautPompe = 0;
  sourceVerif = 0;
  tDouteRT = 0;
  simulerPanne = false;
  Serial.println("Defaut acquitte.");
}

void viderBouteille()
{
  volumeBouteille = 0;
  tempsEV3 = 0;
  bouteilleBloquee = false;
  refVolume = -1;
  sauverBouteille();
  Serial.println("Bouteille videe : compteur remis a zero.");
}

// Commande manuelle d'une pompe ou d'une electrovanne (tableau de bord)
String commandeActionneur(String cible, bool marche)
{
  if (modeAutomatique) return "passez en mode manuel pour commander un actionneur";
  if (securite) return "systeme en arret de securite";
  if (defautSysteme) return "defaut en cours : l'acquitter d'abord";

  int pin = -1;
  const char *nom = "";
  if (cible == "pompe1") { pin = POMPE1; nom = "Pompe1"; }
  else if (cible == "pompe2") { pin = POMPE3; nom = "Pompe3"; }
  else if (cible == "ev1") { pin = EV1; nom = "EV1"; }
  else if (cible == "ev2") { pin = EV2; nom = "EV2"; }
  else if (cible == "ev3") { pin = EV3; nom = "EV3"; }
  else return "actionneur inconnu";

  bool uneEV = sortieEstActive(EV1) || sortieEstActive(EV2) || sortieEstActive(EV3);

  // ----- arret / fermeture -----
  if (!marche)
  {
    if (pin == POMPE3 && uneEV) return "la pompe 2 doit rester en marche tant qu'une electrovanne est ouverte";

    if (pin == POMPE1) definirSortie(POMPE1, OFF, nom);
    else if (pin == POMPE3) definirSortie(POMPE3, OFF, nom);
    else
    {
      fermerSortieRT();                       // l'EV se ferme, puis la pompe 2
      vidageForceRT = false;
    }
    return "";
  }

  // ----- marche / ouverture -----
  if (sortieEstActive(pin)) return "";

  if (pin == POMPE1)
  {
    if (sortieEstActive(POMPE3)) return "les pompes 1 et 2 ne fonctionnent jamais ensemble";
    if (dernierRT <= RT_HAUT) return "RT est deja plein";
    if (rpBas(dernierRP, dernierXkcRP)) return "niveau RP insuffisant (pompe a sec)";
    definirSortie(POMPE1, ON, nom);
    return "";
  }

  if (pin == POMPE3)
  {
    if (sortieEstActive(POMPE1)) return "les pompes 1 et 2 ne fonctionnent jamais ensemble";
    definirSortie(POMPE3, ON, nom);
    return "";
  }

  // electrovannes
  if (uneEV) return "une seule electrovanne peut etre ouverte a la fois";
  if (sortieEstActive(POMPE1)) return "les pompes 1 et 2 ne fonctionnent jamais ensemble";
  if (rtVide(dernierRT, dernierXkcRT)) return "RT est deja bas : rien a vidanger";

  if (pin == EV1)
  {
    if (eauMauvaise) return "eau mauvaise : EV1 interdite (jamais vers RP)";
    if (rpALaLimite()) return "RP est a sa limite de remplissage";
  }
  if (pin == EV2)
  {
    if (eauMauvaise) return "eau mauvaise : EV2 interdite";
    if (dernierRS == 1) return "RS est plein";
  }
  if (pin == EV3 && bouteilleBloquee) return "bouteille pleine : confirmer sa vidange";

  ouvrirEV(pin, nom);                         // la pompe 2 demarre avant l'EV
  return "";
}

// Execute une commande venue du tableau de bord
String executerCommande(String cible, String action, float minutes, String typeAlerte)
{
  if (cible == "mode")
  {
    if (action == "manuel") { entrerManuel(minutes); return ""; }
    if (action == "auto") return reprendreAutomatique();
    return "mode inconnu";
  }

  if (cible == "vidage_force")
  {
    if (action == "demarrer") return demarrerVidageForce();
    if (action == "arreter") { if (vidageForceRT) arreterVidageForce(); return ""; }
    return "action inconnue";
  }

  if (cible == "bouteille" && action == "videe") { viderBouteille(); return ""; }

  if (cible == "alerte" && action == "acquitter")
  {
    // CORRECTION : le defaut "capteur" n'etait pas debloque depuis le tableau de bord
    if (typeAlerte == "pompe_panne" || typeAlerte == "absence_ecoulement" || typeAlerte == "capteur") acquitterDefaut();
    return "";
  }

  if (action == "on" || action == "off") return commandeActionneur(cible, action == "on");

  return "commande inconnue";
}


// =====================================================
// COMMANDES SERIE (cable USB)
// =====================================================

void traiterCommandes()
{
  while (Serial.available())
  {
    char commande = Serial.read();
    String erreur = "";

    if (commande == 'V' || commande == 'v') erreur = demarrerVidageForce();
    if (commande == 'A' || commande == 'a') erreur = reprendreAutomatique();
    if (commande == 'K' || commande == 'k') acquitterDefaut();
    if (commande == 'B' || commande == 'b') viderBouteille();

    // DIAG : effacer le journal de diagnostic
    if (commande == 'J' || commande == 'j')
    {
      diag.clear();
      dernierCodeHttp = 999;
      dernierStatutWifi = -1;
      Serial.println("Journal de diagnostic efface.");
    }

    // TEST de la panne des 15 s : le niveau de RT est "gele"
    if (commande == 'T' || commande == 't')
    {
      simulerPanne = !simulerPanne;
      niveauGele = dernierRT;
      premiereFenetre = false;               // 15 s exactement (sans delai d'amorcage)
      tVerif = millis();
      Serial.println(simulerPanne ? "TEST PANNE ACTIF : lancer une pompe ; defaut apres 15 s" : "TEST PANNE ARRETE");
    }

    if (erreur != "")
    {
      Serial.print("REFUSE : ");
      Serial.println(erreur);
    }
  }
}


// =====================================================
// WI-FI ET SERVEUR
// =====================================================

// Envoie une requete au backend ; renvoie le code HTTP (<= 0 : echec)
int requete(const char *methode, String chemin, String corps, String &reponse)
{
  reponse = "";
  if (WiFi.status() != WL_CONNECTED) return -1;

  HTTPClient http;
  String url = String(SERVEUR_URL) + chemin;

#if SERVEUR_HTTPS
  WiFiClientSecure client;
  client.setInsecure();
  http.begin(client, url);
#else
  http.begin(url);
#endif

  http.setTimeout(2000);
  http.setConnectTimeout(1500);
  http.addHeader("x-api-key", ESP32_API_KEY);

  int code;
  if (strcmp(methode, "POST") == 0)
  {
    http.addHeader("Content-Type", "application/json");
    code = http.POST(corps);
  }
  else
  {
    code = http.GET();
  }

  if (code > 0) reponse = http.getString();
  http.end();

  if (code <= 0) tPauseReseau = millis() + 3000;   // serveur injoignable : on reessaie dans 3 s

  Serial.print("[HTTP] ");
  Serial.print(methode);
  Serial.print(" ");
  Serial.print(url);
  Serial.print(" -> ");
  Serial.println(code);

  // DIAG : on garde le dernier code HTTP (ecrit seulement quand il change)
  if (code != dernierCodeHttp)
  {
    dernierCodeHttp = code;
    diag.putInt("http", code);
  }

  return code;
}

float pourcentRP()
{
  // hauteur d'eau / hauteur totale du reservoir (capteur place en haut du reservoir)
  float p = (RP_VIDE - dernierRP) / RP_VIDE * 100.0;
  return p < 0 ? 0 : (p > 100 ? 100 : p);
}

float pourcentRT()
{
  // hauteur d'eau / hauteur totale du reservoir (capteur place en haut du reservoir)
  float p = (RT_VIDE - dernierRT) / RT_VIDE * 100.0;
  return p < 0 ? 0 : (p > 100 ? 100 : p);
}

// "arret" / "verification" / "marche" / "defaut"
const char *etatPompe(int pin, int numero)
{
  if (defautSysteme && defautPompe == numero) return "defaut";
  if (!sortieEstActive(pin)) return "arret";
  bool enVerif = premiereFenetre && ((numero == 1 && sourceVerif == 1) || (numero == 2 && sourceVerif >= 2));
  return enVerif ? "verification" : "marche";
}

const char *etatEV(int pin)
{
  return sortieEstActive(pin) ? "ouverte" : "fermee";
}

void envoyerMesure()
{
  JsonDocument d;

  d["mode"] = modeAutomatique ? "auto" : "manuel";
  d["securite"] = securite;
  d["vidageForce"] = vidageForceRT;
  d["phase"] = (etatRT == REMPLISSAGE_RT) ? "REMPLISSAGE" : "VIDANGE";

  d["rp"]["distance"] = (int)(dernierRP * 10) / 10.0;
  d["rp"]["niveau"] = (int)pourcentRP();
  d["rt"]["distance"] = (int)(dernierRT * 10) / 10.0;
  d["rt"]["niveau"] = (int)pourcentRT();
  d["rs"]["plein"] = (dernierRS == 1);

  d["tds"] = (int)dernierTDS;                            // la meme valeur que celle utilisee pour decider
  d["qualiteMauvaise"] = eauMauvaise;
  d["bouteille"]["volume"] = (int)volumeBouteille;

  long restant = 0;
  if (sourceVerif != 0 && premiereFenetre)
  {
    restant = (long)((DELAI_VERIF + AMORCAGE_MS - (long)(millis() - tVerif)) / 1000);
    if (restant < 0) restant = 0;
  }
  d["verifRestante"] = restant;

  d["actionneurs"]["pompe1"] = etatPompe(POMPE1, 1);
  d["actionneurs"]["pompe2"] = etatPompe(POMPE3, 2);
  d["actionneurs"]["ev1"] = etatEV(EV1);
  d["actionneurs"]["ev2"] = etatEV(EV2);
  d["actionneurs"]["ev3"] = etatEV(EV3);

  d["bloquees"]["pompe1"] = (defautSysteme && defautPompe == 1);
  d["bloquees"]["pompe2"] = (defautSysteme && defautPompe == 2);

  if (!modeAutomatique && finManuel != 0 && horlogeConnue)
  {
    d["maintenanceJusquA"] = (unsigned long long)((long long)finManuel + decalageHorloge);
  }
  else
  {
    d["maintenanceJusquA"] = nullptr;
  }

  String corps, reponse;
  serializeJson(d, corps);

  int code = requete("POST", "/api/mesures", corps, reponse);
  if (code == 200)
  {
    JsonDocument r;
    if (!deserializeJson(r, reponse) && (r["ok"] | false))
    {
      dernierAccuse = millis();                          // le serveur repond : liaison OK
      unsigned long long ts = r["ts"] | 0ULL;
      if (ts != 0)
      {
        decalageHorloge = (long long)ts - (long long)millis();
        horlogeConnue = true;
      }
    }
  }
}

void envoyerAlertes()
{
  if (nbAlertes == 0) return;

  JsonDocument d;
  d["type"] = alerteType[0];
  d["gravite"] = alerteGravite[0];
  d["message"] = alerteMessage[0];
  if (alerteCible[0] != "") d["cible"] = alerteCible[0];

  String corps, reponse;
  serializeJson(d, corps);

  int code = requete("POST", "/api/alertes", corps, reponse);
  if (code == 200 || code == 201)                        // envoyee : on la retire de la file
  {
    for (int i = 1; i < nbAlertes; i++)
    {
      alerteType[i - 1] = alerteType[i];
      alerteGravite[i - 1] = alerteGravite[i];
      alerteMessage[i - 1] = alerteMessage[i];
      alerteCible[i - 1] = alerteCible[i];
    }
    nbAlertes--;
  }
}

void lireCommandes()
{
  String reponse;
  if (requete("GET", "/api/commandes/en-attente", "", reponse) != 200) return;

  JsonDocument liste;
  if (deserializeJson(liste, reponse)) return;

  for (JsonObject c : liste.as<JsonArray>())
  {
    String id = c["id"].as<String>();
    if (id == "" || id == "null") continue;

    // commande deja executee (le serveur ne l'a pas encore marquee) : on renvoie seulement le resultat
    bool dejaVue = false;
    for (int i = 0; i < 8; i++) if (dejaTraitees[i] == id) dejaVue = true;

    String erreur = "";
    if (!dejaVue)
    {
      erreur = executerCommande(c["cible"].as<String>(), c["action"].as<String>(),
                                c["donnees"]["delaiMaintenanceMin"] | 0.0f, c["donnees"]["type"].as<String>());
      dejaTraitees[idxTraitees] = id;
      idxTraitees = (idxTraitees + 1) % 8;
      commandeRecue = true;                  // CORRECTION : attendre() s'arrete, loop() reprend tout de suite

      if (erreur != "")
      {
        Serial.println("Commande refusee : " + erreur);
        ajouterALaFile("commande_refusee", "avertissement", "Commande refusee : " + erreur, "");
      }
    }

    JsonDocument r;
    r["statut"] = (erreur == "") ? "executee" : "refusee";
    if (erreur != "") r["raison"] = erreur;

    String corps, rep2;
    serializeJson(r, corps);
    requete("POST", "/api/commandes/" + id + "/resultat", corps, rep2);
  }
}

// Seuils reglables depuis la page "Parametres" du tableau de bord
// (la surface de RT et la bouteille restent ceux de ce programme : ils sont calibres)
void lireConfiguration()
{
  String reponse;
  if (requete("GET", "/api/configuration", "", reponse) != 200) return;

  JsonDocument d;
  if (deserializeJson(d, reponse)) return;

  float haut = d["rtHaut"] | RT_HAUT;
  float bas = d["rtBas"] | RT_BAS;
  if (haut >= bas) return;                               // valeurs incoherentes : on ignore

  RT_HAUT = haut;
  RT_BAS = bas;
  RP_BAS = d["rpBas"] | RP_BAS;
  RP_VIDE = d["rpVide"] | RP_VIDE;
  RP_HAUT = d["rpPlein"] | RP_HAUT;
  RP_MAX_PCT = d["rpMaxPct"] | RP_MAX_PCT;
  TDS_MAUVAIS = d["tdsSeuil"] | TDS_MAUVAIS;
  DELAI_MAINTENANCE_MIN = d["delaiMaintenance"] | DELAI_MAINTENANCE_MIN;
}

// CORRECTION : resume de l'etat affiche sur le site (sorties, mode, defaut...).
// S'il change, la mesure est envoyee tout de suite, sans attendre les 4 s.
unsigned int signatureEtat()
{
  unsigned int x = 0;
  x = x * 2 + sortieEstActive(POMPE1);
  x = x * 2 + sortieEstActive(POMPE3);
  x = x * 2 + sortieEstActive(EV1);
  x = x * 2 + sortieEstActive(EV2);
  x = x * 2 + sortieEstActive(EV3);
  x = x * 2 + modeAutomatique;
  x = x * 2 + securite;
  x = x * 2 + vidageForceRT;
  x = x * 2 + defautSysteme;
  x = x * 2 + eauMauvaise;
  x = x * 2 + (dernierRS == 1);
  x = x * 2 + (etatRT == VIDANGE_RT);
  x = x * 2 + premiereFenetre;
  return x + 1;                              // jamais 0 : le 1er etat est toujours envoye
}

// CORRECTION : une pompe tourne (ou vient de s'arreter) : le niveau change vite, on mesure et on envoie plus souvent
bool niveauEnMouvement()
{
  if (sortieEstActive(POMPE1) || sortieEstActive(POMPE3)) tActivite = millis();
  return tActivite != 0 && millis() - tActivite < 3000;
}

// Une seule action reseau par appel : le controle reste reactif
void tacheReseau()
{
#if UTILISER_WIFI
  unsigned long maintenant = millis();

  if (WiFi.status() != WL_CONNECTED)
  {
    wifiEtaitConnecte = false;
    if (maintenant - tWifi > 15000) { tWifi = maintenant; WiFi.disconnect(); WiFi.begin(WIFI_SSID, WIFI_PASS); }
    return;
  }

  // CORRECTION : le Wi-Fi vient de revenir : on envoie une mesure tout de suite
  if (!wifiEtaitConnecte)
  {
    wifiEtaitConnecte = true;
    tPauseReseau = 0;
    derniereSignature = 0;
    Serial.print("Wi-Fi connecte, IP : ");
    Serial.println(WiFi.localIP());
  }

  if (maintenant < tPauseReseau) return;

  unsigned int signature = signatureEtat();
  bool changement = (signature != derniereSignature) && (maintenant - tEnvoi >= ECART_MIN_ENVOI_MS);

  if (changement || maintenant - tMesure >= PERIODE_MESURE_MS)
  {
    tMesure = maintenant;
    tEnvoi = maintenant;
    derniereSignature = signature;
    nouvelleMesure = false;
    envoyerMesure();
  }
  // les commandes de l'utilisateur passent avant les mesures rapides
  else if (maintenant - tCommandes >= PERIODE_COMMANDES_MS) { tCommandes = maintenant; lireCommandes(); }
  // CORRECTION : une alerte refusee par le serveur ne bloque plus la lecture des commandes
  else if (nbAlertes > 0 && maintenant - tAlerte >= REESSAI_ALERTE_MS)
  {
    int avant = nbAlertes;
    envoyerAlertes();
    tAlerte = (nbAlertes < avant) ? maintenant - REESSAI_ALERTE_MS : maintenant;
  }
  // CORRECTION : niveau en mouvement : chaque nouvelle lecture des capteurs est envoyee (niveaux presque en temps reel)
  else if (nouvelleMesure && niveauEnMouvement())
  {
    tMesure = maintenant;
    tEnvoi = maintenant;
    nouvelleMesure = false;
    envoyerMesure();
  }
  else if (maintenant - tConfig >= PERIODE_CONFIG_MS) { tConfig = maintenant; lireConfiguration(); }
#else
  dernierAccuse = millis();                              // sans Wi-Fi : pas de surveillance du serveur
#endif
}


// =====================================================
// DIAG : LED + statut Wi-Fi (appele a chaque passage de loop)
// =====================================================

void mettreAJourDiagnostic()
{
  int st = WiFi.status();
  if (st != dernierStatutWifi)
  {
    dernierStatutWifi = st;
    diag.putInt("wifi", st);
  }

  if (st != WL_CONNECTED)
  {
    digitalWrite(LED_DIAG, LOW);                          // eteinte : pas de Wi-Fi
  }
  else if (millis() - dernierAccuse > 8000)
  {
    digitalWrite(LED_DIAG, !digitalRead(LED_DIAG));       // clignote : Wi-Fi OK, serveur muet
  }
  else
  {
    digitalWrite(LED_DIAG, HIGH);                         // allumee : tout OK
  }
}


// CORRECTION : remplace delay() a la fin de loop(). Pendant l'attente, l'ESP32 continue
// d'echanger avec le serveur au lieu de dormir. L'attente s'arrete si une commande arrive.
void attendre(unsigned long duree)
{
  unsigned long debut = millis();
  commandeRecue = false;

  while (millis() - debut < duree && !commandeRecue)
  {
    tacheReseau();
    delay(20);
  }
}


// =====================================================
// SETUP
// =====================================================

void sortieArret(int pin)
{
  digitalWrite(pin, OFF);        // niveau OFF AVANT pinMode : pas de "clic" du relais
  pinMode(pin, OUTPUT);
}

void setup()
{
  sortieArret(POMPE1);
  sortieArret(POMPE3);
  sortieArret(EV1);
  sortieArret(EV2);
  sortieArret(EV3);

  Serial.begin(115200);

  // DIAG : LED et journal des demarrages precedents
  pinMode(LED_DIAG, OUTPUT);
  digitalWrite(LED_DIAG, LOW);
  delay(500);

  diag.begin("diag", false);

  Serial.println();
  Serial.println("===== JOURNAL DE DIAGNOSTIC =====");
  Serial.print("Nombre de demarrages : ");
  Serial.println(diag.getInt("boots", 0));
  Serial.print("Raisons (du plus recent au plus ancien) : ");
  Serial.println(diag.getString("raisons", "-"));
  Serial.print("Dernier statut Wi-Fi (3 = connecte) : ");
  Serial.println(diag.getInt("wifi", -1));
  Serial.print("Dernier code HTTP : ");
  Serial.println(diag.getInt("http", 999));
  Serial.println("(taper J pour effacer le journal)");
  Serial.println("=================================");

  diag.putInt("boots", diag.getInt("boots", 0) + 1);
  String raisons = String(nomReset(esp_reset_reason())) + " | " + diag.getString("raisons", "");
  if (raisons.length() > 200) raisons = raisons.substring(0, 200);
  diag.putString("raisons", raisons);

  pinMode(TRIG_RP, OUTPUT);
  pinMode(ECHO_RP, INPUT);

  pinMode(TRIG_RT, OUTPUT);
  pinMode(ECHO_RT, INPUT);

  pinMode(XKC_RP, INPUT);
  pinMode(XKC_RT, INPUT);
  pinMode(XKC_RS, INPUT);

  pinMode(FLOTTEUR, INPUT);
  pinMode(TDS_PIN, INPUT);

  arreterToutesLesSorties();

  // AJOUT : volume de la bouteille memorise (reste apres une coupure)
  prefs.begin("eau", false);
  volumeBouteille = prefs.getFloat("volume", 0);
  tempsEV3 = prefs.getFloat("temps", 0);
  bouteilleBloquee = prefs.getBool("bloquee", false);
  volumeSauve = volumeBouteille;

  rtFiable = -1;                             // controle de l'ultrason de RT : on repart de zero
  rtDouteux = false;
  tDouteRT = 0;

  // AJOUT : mesures de "chauffe" (la 1re mesure ultrason est souvent fausse)
  distanceUltrason(TRIG_RT, ECHO_RT);
  distanceUltrason(TRIG_RP, ECHO_RP);

  // AJOUT : qualite de l'eau connue AVANT la premiere decision (eau bonne par defaut)
  eauMauvaise = false;
  for (int i = 0; i < 3; i++)
  {
    evaluerQualite(lireTDS(), true);
    delay(100);
  }

  // AJOUT : connexion Wi-Fi (le systeme demarre meme si elle echoue)
#if UTILISER_WIFI
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);                      // CORRECTION : pas de mise en veille du Wi-Fi (retards et coupures)
  WiFi.setTxPower(WIFI_POWER_11dBm);         // DIAG : moins de pics de courant (le routeur est proche)
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  Serial.print("Connexion Wi-Fi");
  unsigned long debutWifi = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - debutWifi < 10000)
  {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.println(WiFi.status() == WL_CONNECTED ? "Wi-Fi connecte" : "Wi-Fi non connecte (nouvelle tentative en arriere-plan)");
  Serial.print("IP de l'ESP32 : ");
  Serial.println(WiFi.localIP());
#endif
  dernierAccuse = millis();

  afficherBanniere("SYSTEME DEMARRE", '=', 32);
  Serial.println("Cycle : RP -> RT -> RS");
  Serial.println();
  Serial.println("Commandes de test :");
  Serial.println("V = Vidage force RT -> RP");
  Serial.println("A = Reprendre automatique");
  Serial.println("K = Acquitter un defaut");
  Serial.println("B = Bouteille videe");
  Serial.println("T = Test de la panne des 15 s");
  Serial.println("J = Effacer le journal de diagnostic");
  Serial.println("================================");
}


// =====================================================
// LOOP
// =====================================================

void loop()
{
  // ===================================================
  // COMMANDES
  // ===================================================

  traiterCommandes();

  mettreAJourDiagnostic();                   // DIAG : LED + journal du statut Wi-Fi


  // ===================================================
  // MESURES
  // ===================================================

  float niveauRP = distanceUltrason(TRIG_RP, ECHO_RP);
  float brutRT = distanceUltrason(TRIG_RT, ECHO_RT);

  int xkcRP = digitalRead(XKC_RP);
  int xkcRT = digitalRead(XKC_RT);
  int xkcRS = digitalRead(XKC_RS);

  float niveauRT = corrigerRT(brutRT, xkcRT);   // ultrason de RT controle avec l'XKC (zone aveugle)

  int flotteur = digitalRead(FLOTTEUR);

  float tds = lireTDS();
  dernierTDS = tds;
  evaluerQualite(tds);

  if (niveauRP >= 0) dernierRP = niveauRP;
  if (niveauRT >= 0) dernierRT = niveauRT;
  dernierRS = xkcRS;
  dernierXkcRP = xkcRP;
  dernierXkcRT = xkcRT;
  nouvelleMesure = true;

  static unsigned long tIP = 0;
  if (millis() - tIP > 5000)
  {
    tIP = millis();
    Serial.print("[WiFi] statut=");
    Serial.print(WiFi.status());          // 3 = connecte
    Serial.print("  IP=");
    Serial.println(WiFi.localIP());
  }

  // AJOUT : surveillances (seulement avec des mesures valides)
  if (niveauRP >= 0 && niveauRT >= 0)
  {
    compterBouteille(niveauRT);

    if (rtDouteux)
    {
      sourceVerif = 0;                         // mesure de RT non fiable : on ne juge pas l'ecoulement
    }
    else
    {
      verifierEcoulement(simulerPanne ? niveauGele : niveauRT);   // T : le niveau de RT est "gele" (test)
    }
  }

  // AJOUT : liaison avec le serveur (mesures, commandes, alertes, parametres)
  tacheReseau();

  // AJOUT : plus de reponse du serveur : arret de securite + mode manuel de securite
#if UTILISER_WIFI
  if (!securite && millis() - dernierAccuse >= DELAI_SERVEUR_MS)
  {
    securite = true;
    arreterToutesLesSorties();
    modeAutomatique = false;
    vidageForceRT = false;
    finManuel = 0;
    Serial.println("SERVEUR INJOIGNABLE : arret de securite, mode manuel");
  }
#endif

  // AJOUT : fin du delai de maintenance : retour automatique
  if (!modeAutomatique && !securite && finManuel != 0 && (long)(millis() - finManuel) >= 0)
  {
    reprendreAutomatique();
  }

  verifierAlertes(niveauRP, niveauRT, xkcRP, xkcRT, xkcRS);


  // ===================================================
  // AFFICHAGE
  // ===================================================

  Serial.println();
  Serial.println("==============================");

  afficherValeur("RP", niveauRP, " cm");
  afficherValeur("RT", niveauRT, " cm");
  if (rtDouteux) afficherValeur("RT mesure brute (ultrason)", brutRT, " cm");
  afficherValeurInt("XKC RP (1=eau)", xkcRP);
  afficherValeurInt("XKC RT (1=eau)", xkcRT);
  afficherValeurInt("XKC RS", xkcRS);
  afficherValeurInt("Flotteur RS", flotteur);
  afficherValeur("TDS", tds, " ppm");
  afficherValeur("Bouteille", volumeBouteille, " mL");
  afficherValeur("Temps EV3", tempsEV3, " s");

  Serial.print("Mode : ");
  Serial.println(securite ? "SECURITE (serveur injoignable)" : modeAutomatique ? "AUTOMATIQUE" : "MANUEL");
#if UTILISER_WIFI
  Serial.print("Wi-Fi : ");
  Serial.println(WiFi.status() == WL_CONNECTED ? "connecte" : "NON connecte");
#endif

  Serial.print("Alerte : ");
  Serial.println(messageAlerte);


  // ===================================================
  // SECURITE ULTRASON
  // ===================================================

  if (niveauRP < 0 || niveauRT < 0)
  {
    arreterToutesLesSorties();

    Serial.println("ERREUR ULTRASON");
    Serial.println("TOUTES LES SORTIES ARRETEES");

    attendre(1000);
    return;
  }


  // ===================================================
  // AJOUT : DEFAUT POMPE / ECOULEMENT
  // ===================================================

  if (defautSysteme)
  {
    arreterToutesLesSorties();

    Serial.println("DEFAUT - TOUTES LES SORTIES ARRETEES");
    Serial.println("Corriger le probleme puis taper K.");

    attendre(1000);
    return;
  }


  // ===================================================
  // MODE MANUEL
  // ===================================================

  if (!modeAutomatique)
  {
    if (vidageForceRT)
    {
      definirSortie(POMPE1, OFF, "Pompe1");
      definirSortie(EV2, OFF, "EV2");

      if (rtVide(niveauRT, xkcRT))
      {
        arreterVidageForce();

        Serial.println("RT atteint le niveau defini.");
        Serial.println("MODE MANUEL CONSERVE");
        Serial.println("Appuyer sur A pour reprendre.");
      }
      else if (eauMauvaise)
      {
        // eau mauvaise : on arrete le vidage force (jamais vers RP) et on previent
        arreterVidageForce();
        vidageArreteQualite = true;

        Serial.println("EAU MAUVAISE : vidage force arrete.");
        Serial.println("Taper A pour revenir en mode automatique.");
      }
      else if (rpALaLimite())                            // CORRECTION : 80 % au lieu de 100 %
      {
        arreterVidageForce();
        ajouterALaFile("rp_plein", "avertissement", "RP a la limite, vidage arrete", "rp");

        Serial.println("RP a la limite : vidage force arrete.");
        Serial.println("Appuyer sur A pour reprendre.");
      }
      else
      {
        ouvrirEV(EV1, "EV1");
        Serial.println("VIDAGE FORCE RT -> RP");
      }
    }
    else if (securite)
    {
      arreterToutesLesSorties();
      Serial.println("SECURITE : tout est arrete, attendre le serveur puis passer en automatique.");
    }
    else
    {
      // les actionneurs commandes restent actifs, mais les limites restent surveillees
      bool uneEV = sortieEstActive(EV1) || sortieEstActive(EV2) || sortieEstActive(EV3);

      if (sortieEstActive(POMPE1) && (niveauRT <= RT_HAUT || rpBas(niveauRP, xkcRP)))
      {
        definirSortie(POMPE1, OFF, "Pompe1");
        Serial.println("MANUEL : limite atteinte, pompe 1 arretee");
      }
      if (uneEV && (rtVide(niveauRT, xkcRT) || (sortieEstActive(EV1) && (rpALaLimite() || eauMauvaise)) || (sortieEstActive(EV2) && (xkcRS == 1 || eauMauvaise)) || (sortieEstActive(EV3) && bouteilleBloquee)))
      {
        fermerSortieRT();
        Serial.println("MANUEL : limite atteinte, electrovanne fermee");
      }

      Serial.println("MODE MANUEL : commandes du tableau de bord ou V / A");
    }

    attendre(niveauEnMouvement() ? 200 : 1000);
    return;
  }


  // ===================================================
  // MODE AUTOMATIQUE
  // ===================================================

  // EV1 ne doit jamais etre ouverte en automatique
  definirSortie(EV1, OFF, "EV1");


  // ===================================================
  // ETAT 1 : RP -> RT
  // ===================================================

  if (etatRT == REMPLISSAGE_RT)
  {
    fermerSortieRT();                          // pompe commune et EV a l'arret

    // RP vide : ultrason OU XKC_RP (marche a sec) ; RT plein : ultrason controle par l'XKC (zone aveugle)
    bool rpVide = rpBas(niveauRP, xkcRP);
    bool rtPlein = (niveauRT <= RT_HAUT);

    if (rtPlein)
    {
      definirSortie(POMPE1, OFF, "Pompe1");
      etatRT = VIDANGE_RT;

      Serial.println("RT PLEIN - Passage RT -> RS");
    }
    else if (rpVide)
    {
      definirSortie(POMPE1, OFF, "Pompe1");
      Serial.println("RP VIDE");
    }
    else
    {
      definirSortie(POMPE1, ON, "Pompe1");
      Serial.println("RP -> RT");
    }
  }


  // ===================================================
  // ETAT 2 : RT -> RS / EXTERIEUR
  // ===================================================

  else if (etatRT == VIDANGE_RT)
  {
    definirSortie(POMPE1, OFF, "Pompe1");

    if (rtVide(niveauRT, xkcRT))
    {
      fermerSortieRT();

      etatRT = REMPLISSAGE_RT;

      Serial.println("RT VIDE - Retour RP -> RT");
    }
    else
    {
      if (eauMauvaise)
      {
        if (bouteilleBloquee)
        {
          // AJOUT : bouteille pleine, on n'evacue plus
          fermerSortieRT();
          Serial.println("BOUTEILLE PLEINE - ATTENTE : taper B apres l'avoir videe");
        }
        else
        {
          ouvrirEV(EV3, "EV3");
          Serial.println("!!! EAU MAUVAISE !!! TDS trop eleve - vers exterieur");
        }
      }
      else if (xkcRS == 1)
      {
        fermerSortieRT();
        Serial.println("RS PLEIN - ATTENTE : RS doit redescendre");
      }
      else
      {
        ouvrirEV(EV2, "EV2");
        Serial.println("EAU CORRECTE - vers RS");
      }
    }
  }

  // quand l'eau circule, on mesure plus souvent (niveaux affiches et arrets plus precis)
  attendre(niveauEnMouvement() ? 200 : 1000);
}
