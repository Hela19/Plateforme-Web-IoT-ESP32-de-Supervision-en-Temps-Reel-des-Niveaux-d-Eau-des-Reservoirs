const serviceFirebase = require('./serviceFirestore');
const c = require('../utils/constants');

const executerLogiqueAutomatique = async () => {
  const reservoirToit = await serviceFirebase.obtenirUnDocument('reservoirs', c.RESERVOIR_TOIT);

  if (reservoirToit.niveau<c.SEUIL_NIVEAU_BAS) {
    await serviceFirebase.mettreAJourDocument('pompes', c.POMPE_1, { etat :"ON"});
    
  } else if (c.SEUIL_NIVEAU_HAUT <=reservoirToit.niveau  && reservoirToit.niveau <= c.SEUIL_DEBORDEMENT ) {
    await serviceFirebase.mettreAJourDocument('pompes', c.POMPE_1, { etat :"OFF"});

  } else if(reservoirToit.niveau >= c.SEUIL_DEBORDEMENT ) {
    await serviceFirebase.mettreAJourDocument('pompes', c.POMPE_1, { etat :"OFF"});
    await serviceFirebase.mettreAJourDocument('electrovannes', c.VANNE_1, { etat :"ouverte"});

  }else{
    await serviceFirebase.mettreAJourDocument('pompes', c.POMPE_1, { etat :"OFF"});
    await serviceFirebase.mettreAJourDocument('electrovannes', c.VANNE_1, { etat :"fermé"});
  }
};

module.exports = { executerLogiqueAutomatique };