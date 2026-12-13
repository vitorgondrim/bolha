const mongoose = require('mongoose');

const directMessageAccessLogSchema = new mongoose.Schema({
  administrator: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'DirectMessageConversation', required: true, index: true },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  action: { type: String, enum: ['search', 'read', 'paginate'], required: true },
}, { timestamps: true, versionKey: false });

directMessageAccessLogSchema.index({ conversation: 1, createdAt: -1 });
directMessageAccessLogSchema.index({ administrator: 1, createdAt: -1 });

module.exports = mongoose.model('DirectMessageAccessLog', directMessageAccessLogSchema);
