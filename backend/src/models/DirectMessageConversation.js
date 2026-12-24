const mongoose = require('mongoose');

const directMessageConversationSchema = new mongoose.Schema({
  participants: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    required: true,
    validate: {
      validator: (participants) => participants.length === 2
        && String(participants[0]) !== String(participants[1]),
      message: 'Uma conversa deve ter exatamente duas pessoas distintas.',
    },
  },
  participantKey: { type: String, required: true, unique: true },
  lastMessageAt: { type: Date, default: null },
  lastMessageSender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  readStates: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    readAt: { type: Date, default: null },
  }],
}, { timestamps: true });

directMessageConversationSchema.index({ participants: 1, lastMessageAt: -1 });

module.exports = mongoose.model('DirectMessageConversation', directMessageConversationSchema);
