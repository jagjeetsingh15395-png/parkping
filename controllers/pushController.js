const User = require('../models/User');

const registerPushToken = async (req, res, next) => {
  try {
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) {
      return res.status(400).json({ message: 'A valid push notification token is required.' });
    }

    await User.updateMany({ pushTokens: token }, { $pull: { pushTokens: token } });
    await User.updateOne({ _id: req.user.id }, { $addToSet: { pushTokens: token } });
    console.info('ParkPing FCM device token registered.');
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
};

const unregisterPushToken = async (req, res, next) => {
  try {
    const token = req.body?.token;
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) {
      return res.status(400).json({ message: 'A valid push notification token is required.' });
    }

    await User.updateOne({ _id: req.user.id }, { $pull: { pushTokens: token } });
    res.sendStatus(204);
  } catch (error) {
    next(error);
  }
};

module.exports = { registerPushToken, unregisterPushToken };
