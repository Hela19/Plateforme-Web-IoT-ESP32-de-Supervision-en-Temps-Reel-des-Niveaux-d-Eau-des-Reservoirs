
const serviceFirebase = require('../services/serviceFirestore');


const obtenirTousLesReservoirs = async (req,res) => {
try {
  const reservoirs = await serviceFirebase.obtenirTousLesDocuments('reservoirs');
  res.json(reservoirs);
}
catch (error) {
  res.status(500).json({message:'erreur de serveur'})
}};



const obtenirUnReservoir = async (req, res)=>{
  try{
    const id = req.params.id ;
    const reservoir = await serviceFirebase.obtenirUnDocument('reservoirs',id);
   
if (reservoir==null) {
    return res.status(404).json({ message: 'Réservoir non trouvé' });
  }
   res.json(reservoir);
  }
  catch(error){
    return res.status(500).json({ message: 'erreur de serveur' });
  }
};


module.exports = {
  obtenirTousLesReservoirs,
  obtenirUnReservoir,
};