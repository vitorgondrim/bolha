const mongoose = require('mongoose');

const directMessageSchema = new mongoose.Schema({
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'DirectMessageConversation', required: true, index: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  content: { type: String, default: '', trim: true, maxlength: 2000 },
  duration: { type: String, enum: ['24h', '1h', 'once'], default: '24h', required: true },
  expiresAt: { type: Date, required: true, index: true },
  openedAt: { type: Date, default: null },
  openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  mediaFileId: { type: mongoose.Schema.Types.ObjectId, default: null },
  mediaMimeType: { type: String, enum: ['image/jpeg', 'image/png', 'image/gif', 'image/webp', null], default: null },
  mediaAccessedAt: { type: Date, default: null },
}, { timestamps: true });

directMessageSchema.index({ conversation: 1, _id: -1 });
directMessageSchema.index({ expiresAt: 1, conversation: 1 });

module.exports = mongoose.model('DirectMessage', directMessageSchema);
