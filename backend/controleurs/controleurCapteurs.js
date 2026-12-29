const serviceFirebase = require('../services/serviceFirestore');
const alertService = require("../services/alertService");
const automationService = require("../services/automationService")
const c = require('../utils/constants');

const obtenirTousLesCapteurs = async (req, res) => {
   try {
        const capteurs = await serviceFirebase.obtenirTousLesDocuments('capteurs');
        res.json(capteurs);
    } catch (error) {
        res.status(500).json({message:"erreur de serveur"})
        console.error(error);
    }
    
};


const obtenirUnCapteur = async (req, res) => {
  try {
    const id =req.params.id;
    const capteur= await serviceFirebase.obtenirUnDocument('capteurs',id) ;
    if (capteur==null){
      return res.status(404).json({ message: 'capteur non trouvé' });
    }
    res.json(capteur);  
        
    } catch (error) {
        res.status(500).json({message:"erreur de serveur"})
        console.error(error);
    }
    
};

const enregistrerMesure = async (req, res) => {
  try {
    const reservoirID = req.body.id;
    const niveau = req.body.niveau;
    const distance = req.body.distance;
    const qualite = req.body.qualite;
    const etat = req.body.etat;
    const nom = req.body.nom;
    
    const reservoir = {
      id: reservoirID,
      niveau: niveau,
      distance: distance,
      qualite: qualite,
      etat: etat,
      

    };

    const historique={
      id: reservoirID,
      niveau: niveau,
      distance: distance,
      qualite: qualite,
      etat: etat,
      date:new Date(),
      
    }

    await serviceFirebase.mettreAJourDocument(
      "reservoirs",
      reservoirID,
      reservoir,
    );

    await alertService.verifierAnomaliesReservoir(reservoir);
    if (reservoir.id=== c.RESERVOIR_TOIT){
      await automationService.executerLogiqueAutomatique();
    }
    

    await serviceFirebase.ajouterDocument('historique', historique);

    res.status(200).json({ message: "mesure enregistré avec succee " });
  
  } catch (error) {
    res.status(500).json({ message: "error de serveur" });
    console.error(error);
  }
};


module.exports = {
  obtenirTousLesCapteurs,
  obtenirUnCapteur,
  enregistrerMesure,
};