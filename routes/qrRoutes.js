const express = require('express');
const { getVehicleByQR, createContactRequest, createCallSession } = require('../controllers/qrController');

const router = express.Router();
router.get('/:vehicleId', getVehicleByQR);
router.post('/:vehicleId/session', createCallSession);
router.post('/:vehicleId/contact', createContactRequest);

module.exports = router;
