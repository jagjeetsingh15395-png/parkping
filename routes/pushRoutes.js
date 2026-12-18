const express = require('express');
const { protect } = require('../middleware/authMiddleware');
const { registerPushToken, unregisterPushToken } = require('../controllers/pushController');

const router = express.Router();
router.use(protect);
router.route('/token').post(registerPushToken).delete(unregisterPushToken);

module.exports = router;
