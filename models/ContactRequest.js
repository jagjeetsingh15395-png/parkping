const mongoose = require('mongoose');

const contactRequestSchema = new mongoose.Schema({
  vehicle: { type: mongoose.Schema.Types.ObjectId, ref: 'Vehicle', required: true },
  senderName: { type: String, trim: true },
  senderContact: { type: String, trim: true },
  message: { type: String, required: true, trim: true },
  status: { type: String, enum: ['pending', 'resolved'], default: 'pending' },
}, { timestamps: true });

module.exports = mongoose.model('ContactRequest', contactRequestSchema);
