const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema({
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true, maxlength: 500 },
  visibility: { type: String, enum: ['private', 'public'], default: 'private', required: true },
  hiddenFromWall: { type: Boolean, default: false },
  moderatedHidden: { type: Boolean, default: false },
  publicationRequest: {
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    at: Date,
    consentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    consentAt: Date,
  },
}, { timestamps: true });
noteSchema.index({ recipient: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model('ProfileNote', noteSchema);
