const Vehicle = require('../models/Vehicle');
const ContactRequest = require('../models/ContactRequest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { createPendingRequest } = require('../utils/realtime');

const getVehicleByQR = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.vehicleId)) {
      return res.status(404).json({ message: 'Vehicle not found' });
    }
    const vehicle = await Vehicle.findById(req.params.vehicleId).select('make registrationNumber paidThrough');
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' });
    if (!vehicle.paidThrough || vehicle.paidThrough <= new Date()) {
      return res.status(403).json({ message: 'This vehicle needs an active annual plan before its QR code can be used.' });
    }
    if (req.get('accept')?.includes('text/html')) {
      const clientUrl = new URL(process.env.CLIENT_URL || 'http://localhost:5173');
      clientUrl.searchParams.set('vehicle', vehicle.id);
      return res.redirect(302, clientUrl.toString());
    }

    const plateSuffix = String(vehicle.registrationNumber || '').replace(/[^a-z0-9]/gi, '').slice(-4);
    res.json({
      vehicleId: vehicle.id,
      make: vehicle.make || 'Car',
      plateSuffix,
    });
  } catch (err) { next(err); }
};

const createContactRequest = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.vehicleId)) {
      return res.status(404).json({ message: 'Vehicle not found' });
    }
    const vehicle = await Vehicle.findById(req.params.vehicleId).select('paidThrough');
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' });
    if (!vehicle.paidThrough || vehicle.paidThrough <= new Date()) {
      return res.status(403).json({ message: 'This vehicle needs an active annual plan before it can receive requests.' });
    }
    res.status(201).json(await ContactRequest.create({ ...req.body, vehicle: req.params.vehicleId }));
  } catch (err) {
    next(err);
  }
};

const createCallSession = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.vehicleId)) {
      return res.status(404).json({ message: 'Vehicle not found' });
    }

    const vehicle = await Vehicle.findById(req.params.vehicleId).select('_id owner paidThrough');
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found' });
    if (!vehicle.paidThrough || vehicle.paidThrough <= new Date()) {
      return res.status(403).json({ message: 'This vehicle needs an active annual plan before it can receive calls.' });
    }
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');

    const requestedSessionId = req.body?.sessionId;
    const sessionId = typeof requestedSessionId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedSessionId)
      ? requestedSessionId
      : crypto.randomUUID();
    const message = String(req.body?.message || 'I need to contact you about your parked car.')
      .trim()
      .slice(0, 240);
    await createPendingRequest({
      sessionId,
      vehicleId: vehicle.id,
      ownerId: vehicle.owner,
      message: message || 'I need to contact you about your parked car.',
    });

    const token = jwt.sign(
      { type: 'visitor', sessionId, vehicleId: vehicle.id },
      process.env.JWT_SECRET,
      { expiresIn: '15m' },
    );
    res.status(201).json({ sessionId, token });
  } catch (err) { next(err); }
};

module.exports = { getVehicleByQR, createContactRequest, createCallSession };
