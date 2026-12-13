const mongoose = require('mongoose');

const DIRECT_MESSAGE_REPORT_REASONS = ['spam', 'harassment', 'hate', 'threats', 'sexual', 'other'];
const DIRECT_MESSAGE_REPORT_STATUSES = ['pending', 'in_review', 'resolved', 'dismissed'];

const directMessageReportSchema = new mongoose.Schema({
  reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'DirectMessageConversation', required: true },
  message: { type: mongoose.Schema.Types.ObjectId, ref: 'DirectMessage', required: true },
  reason: { type: String, enum: DIRECT_MESSAGE_REPORT_REASONS, required: true },
  details: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: DIRECT_MESSAGE_REPORT_STATUSES, default: 'pending', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
}, { timestamps: true });

directMessageReportSchema.index({ reporter: 1, message: 1 }, { unique: true });
directMessageReportSchema.index({ status: 1, createdAt: -1 });
directMessageReportSchema.index({ conversation: 1, createdAt: -1 });

module.exports = {
  DirectMessageReport: mongoose.model('DirectMessageReport', directMessageReportSchema),
  DIRECT_MESSAGE_REPORT_REASONS,
  DIRECT_MESSAGE_REPORT_STATUSES,
};
