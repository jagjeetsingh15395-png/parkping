const express = require('express');
const multer = require('multer');
const { protect } = require('../middleware/authMiddleware');
const { createVehicle, listVehicles, uploadVehiclePhoto } = require('../controllers/vehicleController');

const router = express.Router();
router.use(protect);
const photoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});
router.post('/photo', photoUpload.single('photo'), uploadVehiclePhoto);
router.route('/').get(listVehicles).post(createVehicle);

module.exports = router;
