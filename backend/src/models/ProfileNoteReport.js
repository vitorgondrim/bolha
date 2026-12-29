const mongoose = require('mongoose');
const reportSchema = new mongoose.Schema({
  note: { type: mongoose.Schema.Types.ObjectId, ref: 'ProfileNote', required: true },
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  evidence: { type: String, required: true, maxlength: 500, select: false },
  status: { type: String, enum: ['pending', 'resolved'], default: 'pending' },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
reportSchema.index({ note: 1, reporter: 1 }, { unique: true });
module.exports = mongoose.model('ProfileNoteReport', reportSchema);
