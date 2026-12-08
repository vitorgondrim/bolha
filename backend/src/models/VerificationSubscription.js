const mongoose = require('mongoose');

const verificationSubscriptionSchema = new mongoose.Schema({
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
  plan: {
    type: String,
    enum: ['monthly', 'annual'],
    required: true,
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
  providerPreapprovalId: {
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
    enum: ['pending', 'authorized', 'paused', 'cancelled', 'rejected', 'expired', 'failed'],
    default: 'pending',
    required: true,
  },
  activatedAt: {
    type: Date,
    default: null,
  },
  nextPaymentDate: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

verificationSubscriptionSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('VerificationSubscription', verificationSubscriptionSchema);
