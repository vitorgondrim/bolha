const mongoose = require('mongoose');
const auditSchema = new mongoose.Schema({
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  report: { type: mongoose.Schema.Types.ObjectId, ref: 'ProfileNoteReport', required: true },
  action: { type: String, enum: ['view', 'resolve'], required: true },
  reason: { type: String, required: true, trim: true, maxlength: 300 },
}, { timestamps: true });
module.exports = mongoose.model('ProfileNoteAudit', auditSchema);
