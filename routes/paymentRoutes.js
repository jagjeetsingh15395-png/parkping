const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { createOrder, getPaymentStatus, verifyPayment } = require('../controllers/paymentController');

const router = express.Router();
router.use(protect);
router.get('/status', getPaymentStatus);
router.post('/order', createOrder);
router.post('/verify', verifyPayment);

module.exports = router;
