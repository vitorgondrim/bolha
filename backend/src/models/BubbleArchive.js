const mongoose = require('mongoose');

// Somente estatísticas. O vínculo temporário permite concluir a limpeza após falhas.
const schema = new mongoose.Schema({
  _id: mongoose.Schema.Types.ObjectId,
  author: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  isAnonymous: { type: Boolean, default: false },
  isHiddenByModeration: { type: Boolean, default: false },
  createdAt: Date,
  expiredAt: { type: Date, required: true },
  likesCount: Number,
  soprosCount: Number,
  commentsCount: Number,
  pendingMediaBinding: { type: mongoose.Schema.Types.Mixed, select: false },
  pendingReportScrub: { type: Boolean, default: false, select: false },
}, { versionKey: false });

module.exports = mongoose.model('BubbleArchive', schema);
