const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { WebSocketServer, WebSocket } = require('ws');
const Vehicle = require('../models/Vehicle');
const ContactRequest = require('../models/ContactRequest');
const { sendIncomingCallNotification } = require('./pushNotifications');

const sessions = new Map();
const pendingSessionCreations = new Map();
const connections = new Set();

const MAX_MESSAGE_LENGTH = 240;
const SESSION_TTL_MS = 15 * 60 * 1000;

const send = (socket, payload) => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
};

const sessionFor = (sessionId) => sessions.get(sessionId);

const publicRequest = (session) => ({
  requestId: session.requestId,
  sessionId: session.sessionId,
  vehicleId: session.vehicleId,
  message: session.message,
  status: session.status,
  createdAt: session.createdAt,
  expiresAt: session.expiresAt,
});

const broadcastToSession = (session, payload) => {
  send(session.ownerSocket, payload);
  send(session.visitorSocket, payload);
};

const broadcastToVehicleOwner = (session, payload) => {
  for (const connection of connections) {
    if (
      connection.role === 'owner' &&
      connection.userId === session.ownerId &&
      connection.vehicleIds.has(session.vehicleId)
    ) {
      send(connection.socket, payload);
    }
  }
};

const expireSession = (sessionId) => {
  const session = sessions.get(sessionId);
  if (!session) return;
  endSession(session, 'expired');
};

const createPendingRequest = async ({ sessionId, vehicleId, ownerId, message }) => {
  const existing = sessions.get(sessionId);
  if (existing) {
    if (existing.vehicleId !== String(vehicleId) || existing.ownerId !== String(ownerId)) {
      throw Object.assign(new Error('Session does not match this vehicle'), { status: 409 });
    }
    return existing;
  }
  const pending = pendingSessionCreations.get(sessionId);
  if (pending) {
    const pendingSession = await pending;
    if (pendingSession.vehicleId !== String(vehicleId) || pendingSession.ownerId !== String(ownerId)) {
      throw Object.assign(new Error('Session does not match this vehicle'), { status: 409 });
    }
    return pendingSession;
  }

  const creation = (async () => {
    const now = Date.now();
    const session = {
      sessionId,
      requestId: null,
      historyId: null,
      vehicleId: vehicleId.toString(),
      ownerId: ownerId.toString(),
      message: String(message || 'I need to contact you about your parked car.').trim().slice(0, MAX_MESSAGE_LENGTH),
      status: 'pending',
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
      ownerSocket: null,
      visitorSocket: null,
      expiryTimer: null,
    };

    const history = await ContactRequest.create({
      vehicle: session.vehicleId,
      message: session.message,
    });
    session.requestId = history.id;
    session.historyId = history.id;
    session.expiryTimer = setTimeout(() => expireSession(sessionId), SESSION_TTL_MS);
    sessions.set(sessionId, session);
    broadcastToVehicleOwner(session, { type: 'contact-request', request: publicRequest(session) });
    sendIncomingCallNotification({
      ownerId: session.ownerId,
      requestId: session.requestId,
      vehicleId: session.vehicleId,
    }).catch((error) => {
      console.error('Unable to deliver the ParkPing incoming-call notification:', error.message);
    });
    return session;
  })();
  pendingSessionCreations.set(sessionId, creation);
  try {
    return await creation;
  } finally {
    pendingSessionCreations.delete(sessionId);
  }
};

const endSession = (session, reason = 'ended') => {
  if (!session || !sessions.has(session.sessionId)) return;
  clearTimeout(session.expiryTimer);
  const payload = { type: 'session-ended', requestId: session.requestId, reason };
  broadcastToVehicleOwner(session, payload);
  send(session.visitorSocket, payload);
  sessions.delete(session.sessionId);
  ContactRequest.findByIdAndUpdate(session.historyId, { status: 'resolved' })
    .exec()
    .catch((error) => console.error('Unable to resolve contact request history:', error));
};

const ownsVehicle = async (userId, vehicleId) => {
  const vehicle = await Vehicle.findOne({ _id: vehicleId, owner: userId }).select('_id');
  return Boolean(vehicle);
};

const parseToken = (request) => {
  const url = new URL(request.url, 'http://localhost');
  return url.searchParams.get('token');
};

const registerConnection = async (socket, request) => {
  let payload;
  try {
    payload = jwt.verify(parseToken(request), process.env.JWT_SECRET);
  } catch {
    socket.close(1008, 'Invalid session');
    return;
  }

  const isVisitor = payload.type === 'visitor' && payload.sessionId && payload.vehicleId;
  const connection = {
    socket,
    role: isVisitor ? 'visitor' : 'owner',
    userId: isVisitor ? null : String(payload.id),
    sessionId: isVisitor ? String(payload.sessionId) : null,
    vehicleIds: new Set(),
  };
  connections.add(connection);

  if (isVisitor) {
    const session = sessions.get(connection.sessionId);
    if (session && session.vehicleId === String(payload.vehicleId)) {
      session.visitorSocket = socket;
      send(socket, { type: 'connected', role: 'visitor', sessionId: session.sessionId });
      if (session.status === 'accepted') send(socket, { type: 'request-accepted', request: publicRequest(session) });
    } else {
      send(socket, { type: 'connected', role: 'visitor', sessionId: connection.sessionId });
    }
  } else {
    send(socket, { type: 'connected', role: 'owner' });
  }

  socket.on('message', async (raw) => {
    let event;
    try { event = JSON.parse(raw.toString()); } catch { return; }
    if (!event || typeof event.type !== 'string') return;

    if (event.type === 'ping') {
      send(socket, { type: 'pong' });
      return;
    }

    if (event.type === 'subscribe' && connection.role === 'owner') {
      const requestedIds = Array.isArray(event.vehicleIds) ? event.vehicleIds.slice(0, 20) : [];
      const allowed = await Promise.all(requestedIds.map(async (vehicleId) => (
        await ownsVehicle(connection.userId, vehicleId) ? String(vehicleId) : null
      )));
      connection.vehicleIds = new Set(allowed.filter(Boolean));
      send(socket, { type: 'subscribed', vehicleIds: [...connection.vehicleIds] });
      for (const session of sessions.values()) {
        if (
          session.status === 'pending' &&
          session.ownerId === connection.userId &&
          connection.vehicleIds.has(session.vehicleId)
        ) {
          session.ownerSocket = socket;
          send(socket, { type: 'contact-request', request: publicRequest(session) });
        }
      }
      return;
    }

    if (event.type === 'create-request' && connection.role === 'visitor') {
      const session = sessionFor(connection.sessionId);
      if (!session) {
        const vehicle = await Vehicle.findById(payload.vehicleId).select('_id owner');
        if (!vehicle) return send(socket, { type: 'error', message: 'Vehicle not found' });
        const created = await createPendingRequest({
          sessionId: connection.sessionId,
          vehicleId: vehicle.id,
          ownerId: vehicle.owner,
          message: event.message,
        });
        created.visitorSocket = socket;
        send(socket, { type: 'request-created', request: publicRequest(created) });
      } else {
        session.visitorSocket = socket;
        send(socket, { type: 'request-created', request: publicRequest(session) });
        if (session.status === 'accepted') {
          send(socket, { type: 'request-accepted', request: publicRequest(session) });
        }
      }
      return;
    }

    const session = event.requestId
      ? [...sessions.values()].find((item) => item.requestId === String(event.requestId))
      : null;
    if (!session) return;

    if (event.type === 'request-accept' && connection.role === 'owner') {
      if (session.status !== 'pending' || session.ownerId !== connection.userId || !connection.vehicleIds.has(session.vehicleId)) return;
      session.ownerSocket = socket;
      session.status = 'accepted';
      broadcastToVehicleOwner(session, { type: 'request-accepted', request: publicRequest(session) });
      send(session.visitorSocket, { type: 'request-accepted', request: publicRequest(session) });
      broadcastToSession(session, { type: 'call-ready', requestId: session.requestId });
      return;
    }

    if (event.type === 'request-reject' && connection.role === 'owner') {
      if (session.status !== 'pending' || session.ownerId !== connection.userId || !connection.vehicleIds.has(session.vehicleId)) return;
      endSession(session, 'rejected');
      return;
    }

    if (event.type === 'signal' && session.status === 'accepted') {
      const isParticipant = session.ownerSocket === socket || session.visitorSocket === socket;
      if (!isParticipant || !event.data) return;
      if (!['offer', 'answer', 'candidate'].includes(event.data.type)) return;
      if (Buffer.byteLength(JSON.stringify(event.data)) > 32 * 1024) return;
      const peer = session.ownerSocket === socket ? session.visitorSocket : session.ownerSocket;
      send(peer, { type: 'signal', requestId: session.requestId, data: event.data });
      return;
    }

    if (event.type === 'call-join' && connection.role === 'visitor' && session.status === 'accepted') {
      if (session.visitorSocket !== socket) return;
      send(session.ownerSocket, { type: 'call-join', requestId: session.requestId });
      return;
    }

    if (event.type === 'chat-message' && session.status === 'accepted') {
      const isParticipant = session.ownerSocket === socket || session.visitorSocket === socket;
      if (!isParticipant) return;
      const message = String(event.message || '').trim().slice(0, MAX_MESSAGE_LENGTH);
      if (!message) return;
      const peer = session.ownerSocket === socket ? session.visitorSocket : session.ownerSocket;
      send(peer, { type: 'chat-message', requestId: session.requestId, message, createdAt: new Date().toISOString() });
      return;
    }

    if ((event.type === 'hangup' || event.type === 'end-session') && (session.ownerSocket === socket || session.visitorSocket === socket)) {
      endSession(session, 'ended');
    }
  });

  socket.on('close', () => {
    connections.delete(connection);
    for (const session of sessions.values()) {
      if (session.ownerSocket === socket) {
        session.ownerSocket = null;
        if (session.status === 'accepted') endSession(session, 'peer-offline');
      }
      if (session.visitorSocket === socket) {
        session.visitorSocket = null;
        if (session.status === 'accepted') endSession(session, 'peer-offline');
      }
    }
  });
};

const attachRealtime = (server) => {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname !== '/ws') return socket.destroy();
    wss.handleUpgrade(request, socket, head, (client) => wss.emit('connection', client, request));
  });
  wss.on('connection', registerConnection);
  return wss;
};

module.exports = { attachRealtime, createPendingRequest, endSession };
