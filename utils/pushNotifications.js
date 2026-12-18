const { cert, getApps, initializeApp } = require('firebase-admin/app');
const { getMessaging } = require('firebase-admin/messaging');
const User = require('../models/User');

const FIREBASE_APP_NAME = 'parkping-push';
const ANDROID_CHANNEL_ID = 'parkping_calls';

function firebaseMessaging() {
  let app = getApps().find((candidate) => candidate.name === FIREBASE_APP_NAME);
  if (!app) {
    const serializedAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!serializedAccount) {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not configured.');
    }

    let serviceAccount;
    try {
      serviceAccount = JSON.parse(serializedAccount);
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON.');
    }
    if (
      !serviceAccount.project_id ||
      !serviceAccount.client_email ||
      !serviceAccount.private_key
    ) {
      throw new Error('Firebase service account JSON is missing required fields.');
    }

    app = initializeApp(
      { credential: cert(serviceAccount) },
      FIREBASE_APP_NAME,
    );
  }
  return getMessaging(app);
}

async function sendIncomingCallNotification({ ownerId, requestId, vehicleId }) {
  const owner = await User.findById(ownerId).select('+pushTokens');
  const tokens = owner?.pushTokens || [];
  if (!tokens.length) return;

  const result = await firebaseMessaging().sendEachForMulticast({
    tokens: tokens.slice(0, 500),
    notification: {
      title: 'ParkPing call incoming',
      body: 'Someone needs your attention about a parked car. Tap to respond.',
    },
    data: {
      type: 'incoming-call',
      requestId: String(requestId),
      vehicleId: String(vehicleId),
    },
    android: {
      priority: 'high',
      notification: {
        channelId: ANDROID_CHANNEL_ID,
        sound: 'default',
      },
    },
  });

  const staleTokens = result.responses.flatMap((response, index) => (
    response.error?.code === 'messaging/registration-token-not-registered' ||
    response.error?.code === 'messaging/invalid-registration-token'
      ? [tokens[index]]
      : []
  ));
  if (staleTokens.length) {
    await User.updateMany(
      { pushTokens: { $in: staleTokens } },
      { $pull: { pushTokens: { $in: staleTokens } } },
    );
  }

  if (result.failureCount) {
    const errorCodes = result.responses
      .filter((response) => !response.success)
      .map((response) => response.error?.code || 'unknown');
    console.error('ParkPing push delivery failed:', [...new Set(errorCodes)].join(', '));
  }
}

module.exports = { sendIncomingCallNotification };
