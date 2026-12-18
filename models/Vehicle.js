const mongoose = require('mongoose');

const vehicleSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  registrationNumber: { type: String, required: true, unique: true, uppercase: true, trim: true },
  make: { type: String, required: true, trim: true },
  model: { type: String, required: true, trim: true },
  color: { type: String, required: true, trim: true },
  photo: { type: String, required: true },
  qrCode: String,
  paidThrough: Date,
}, { timestamps: true });

module.exports = mongoose.model('Vehicle', vehicleSchema);
