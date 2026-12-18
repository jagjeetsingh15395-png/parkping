const crypto = require('crypto');
const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const Payment = require('../models/Payment');
const Vehicle = require('../models/Vehicle');
const generateQR = require('../utils/generateQR');
const { verifyCheckoutSignature } = require('../utils/razorpaySignature');

const PLAN_AMOUNT = 14900;
const PLAN_CURRENCY = 'INR';

const getRazorpayClient = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw Object.assign(new Error('Razorpay is not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.'), {
      status: 503,
    });
  }
  return { client: new Razorpay({ key_id: keyId, key_secret: keySecret }), keyId, keySecret };
};

const getOwnedVehicle = async (userId, vehicleId) => {
  if (typeof vehicleId !== 'string' || !mongoose.isValidObjectId(vehicleId)) return null;
  return Vehicle.findOne({ _id: vehicleId, owner: userId });
};

const billingPeriodFor = (vehicle) => {
  const renewalAnchor = vehicle.paidThrough || null;
  return `${vehicle.id}:${renewalAnchor ? renewalAnchor.toISOString() : 'initial'}`;
};

const getPaymentStatus = async (req, res, next) => {
  try {
    const vehicle = await getOwnedVehicle(req.user.id, req.query.vehicleId);
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found for this account.' });

    const paidThrough = vehicle.paidThrough || null;
    res.json({
      status: paidThrough && paidThrough > new Date() ? 'paid' : 'due',
      vehicleId: vehicle.id,
      billingPeriod: paidThrough ? paidThrough.toISOString().slice(0, 10) : 'initial',
      amount: PLAN_AMOUNT,
      currency: PLAN_CURRENCY,
      paidThrough,
    });
  } catch (error) {
    next(error);
  }
};

const createOrder = async (req, res, next) => {
  try {
    const vehicle = await getOwnedVehicle(req.user.id, req.body?.vehicleId);
    if (!vehicle) return res.status(404).json({ message: 'Vehicle not found for this account.' });
    if (vehicle.paidThrough && vehicle.paidThrough > new Date()) {
      return res.status(409).json({ message: 'This vehicle is already paid through its renewal date.' });
    }

    const { client, keyId } = getRazorpayClient();
    const billingPeriod = billingPeriodFor(vehicle);
    let orderRecord = await Payment.findOne({
      user: req.user.id,
      vehicle: vehicle.id,
      billingPeriod,
      status: 'created',
    });

    if (!orderRecord) {
      const order = await client.orders.create({
        amount: PLAN_AMOUNT,
        currency: PLAN_CURRENCY,
        receipt: `pp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
        notes: {
          userId: String(req.user.id),
          vehicleId: vehicle.id,
          billingPeriod,
          plan: 'ParkPing annual vehicle plan',
        },
      });

      try {
        orderRecord = await Payment.create({
          user: req.user.id,
          vehicle: vehicle.id,
          orderId: order.id,
          billingPeriod,
          amount: order.amount,
          currency: order.currency,
          status: 'created',
        });
      } catch (error) {
        if (error.code !== 11000) throw error;
        orderRecord = await Payment.findOne({ user: req.user.id, vehicle: vehicle.id, billingPeriod });
        if (!orderRecord) throw error;
      }
    }

    res.status(201).json({
      keyId,
      orderId: orderRecord.orderId,
      amount: orderRecord.amount,
      currency: orderRecord.currency,
      billingPeriod: orderRecord.billingPeriod,
      vehicleId: vehicle.id,
    });
  } catch (error) {
    next(error);
  }
};

const addOneYear = (date) => {
  const expiry = new Date(date);
  expiry.setUTCFullYear(expiry.getUTCFullYear() + 1);
  return expiry;
};

const activateVehicle = async (payment) => {
  const vehicle = await Vehicle.findOne({ _id: payment.vehicle, owner: payment.user });
  if (!vehicle) throw Object.assign(new Error('Paid vehicle could not be found.'), { status: 404 });

  const paidThrough = addOneYear(payment.paidAt || new Date());
  const qrCode = vehicle.qrCode || await generateQR(
    `${(process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '')}/?vehicle=${vehicle.id}`,
  );
  await Vehicle.updateOne(
    { _id: vehicle._id, owner: payment.user },
    { $set: { paidThrough, qrCode } },
  );
  return vehicle;
};

const paidResponse = (payment) => ({
  status: 'paid',
  vehicleId: String(payment.vehicle),
  billingPeriod: payment.billingPeriod,
  amount: payment.amount,
  currency: payment.currency,
  paidThrough: addOneYear(payment.paidAt || new Date()),
  message: 'Annual vehicle plan payment received.',
});

const verifyPayment = async (req, res, next) => {
  try {
    const {
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    } = req.body || {};
    if (
      typeof orderId !== 'string' ||
      typeof paymentId !== 'string' ||
      typeof signature !== 'string'
    ) {
      return res.status(400).json({ message: 'Razorpay order, payment, and signature are required.' });
    }

    const paymentRecord = await Payment.findOne({ orderId, user: req.user.id });
    if (!paymentRecord) return res.status(404).json({ message: 'Payment order was not found for this account.' });
    if (paymentRecord.status === 'paid') {
      if (paymentRecord.paymentId !== paymentId) {
        return res.status(409).json({ message: 'This order has already been completed.' });
      }
      await activateVehicle(paymentRecord);
      return res.json(paidResponse(paymentRecord));
    }

    const { client, keySecret } = getRazorpayClient();
    if (!verifyCheckoutSignature({ orderId, paymentId, signature, keySecret })) {
      return res.status(400).json({ message: 'Razorpay payment signature is invalid.' });
    }

    let razorpayPayment = await client.payments.fetch(paymentId);
    if (
      razorpayPayment.order_id !== orderId ||
      razorpayPayment.amount !== paymentRecord.amount ||
      razorpayPayment.currency !== paymentRecord.currency
    ) {
      return res.status(400).json({ message: 'Razorpay payment does not match this order.' });
    }

    if (razorpayPayment.status === 'authorized') {
      razorpayPayment = await client.payments.capture(
        paymentId,
        paymentRecord.amount,
        paymentRecord.currency,
      );
    }
    if (razorpayPayment.status !== 'captured') {
      return res.status(409).json({ message: 'Razorpay has not captured this payment yet.' });
    }

    const paidAt = new Date();
    const updatedPayment = await Payment.findOneAndUpdate(
      { _id: paymentRecord._id, status: 'created' },
      { status: 'paid', paymentId, paidAt },
      { new: true },
    );
    if (!updatedPayment) {
      const latestPayment = await Payment.findById(paymentRecord._id);
      if (latestPayment?.status === 'paid' && latestPayment.paymentId === paymentId) {
        await activateVehicle(latestPayment);
        return res.json(paidResponse(latestPayment));
      }
      return res.status(409).json({ message: 'This payment order has already been updated.' });
    }

    await activateVehicle(updatedPayment);
    res.json(paidResponse(updatedPayment));
  } catch (error) {
    next(error);
  }
};

module.exports = {
  addOneYear,
  billingPeriodFor,
  createOrder,
  getPaymentStatus,
  verifyPayment,
};
