const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  username: { type: String, required: true },
  purpose: { type: String, enum: ['register', 'recover'], required: true },
  accountId: { type: mongoose.Schema.Types.ObjectId, default: null },
  accountVersion: { type: Number, default: null },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  resendAfter: { type: Date, required: true },
}, { timestamps: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = mongoose.model('EmailVerification', schema);
