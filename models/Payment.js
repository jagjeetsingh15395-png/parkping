const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', required: true, index: true },
  orderId: { type: String, required: true, unique: true },
  paymentId: { type: String, unique: true, sparse: true },
  billingPeriod: { type: String, required: true, index: true },
  amount: { type: Number, required: true },
  currency: { type: String, required: true },
  status: { type: String, enum: ['created', 'paid'], default: 'created', required: true },
  paidAt: { type: Date },
}, { timestamps: true });

paymentSchema.index({ user: 1, billingPeriod: 1 }, { unique: true });

module.exports = mongoose.model('Payment', paymentSchema);
