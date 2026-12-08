const mongoose = require('mongoose');

const soproPurchaseSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  reservationKey: {
    type: String,
    unique: true,
    sparse: true,
    select: false,
  },
  pack: {
    type: String,
    enum: ['essential', 'popular', 'value'],
    required: true,
  },
  sopros: {
    type: Number,
    required: true,
    min: 1,
  },
  amountCents: {
    type: Number,
    required: true,
    min: 1,
  },
  currency: {
    type: String,
    enum: ['BRL'],
    default: 'BRL',
  },
  externalReference: {
    type: String,
    required: true,
    unique: true,
  },
  providerPreferenceId: {
    type: String,
    unique: true,
    sparse: true,
  },
  initPoint: {
    type: String,
    select: false,
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'failed'],
    default: 'pending',
    required: true,
  },
  lastPaymentStatus: {
    type: String,
    maxlength: 40,
    default: null,
  },
  providerPaymentId: {
    type: String,
    unique: true,
    sparse: true,
  },
  approvedAt: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

soproPurchaseSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('SoproPurchase', soproPurchaseSchema);
