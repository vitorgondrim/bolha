const mongoose = require('mongoose');

const REPORT_REASONS = ['spam', 'harassment', 'hate', 'violence', 'sexual', 'other'];
const REPORT_STATUSES = ['pending', 'in_review', 'resolved', 'dismissed'];

const contentReportSchema = new mongoose.Schema({
  reporter: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  targetType: {
    type: String,
    enum: ['bubble', 'comment'],
    required: true,
  },
  targetId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
  },
  bubble: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Bubble',
    required: true,
  },
  targetAuthor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  targetTitle: {
    type: String,
    trim: true,
    maxlength: 60,
    default: '',
  },
  targetContent: {
    type: String,
    required: true,
    maxlength: 800,
  },
  reason: {
    type: String,
    enum: REPORT_REASONS,
    required: true,
  },
  details: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
  status: {
    type: String,
    enum: REPORT_STATUSES,
    default: 'pending',
    index: true,
  },
  moderationAction: {
    type: String,
    enum: ['none', 'hide', 'restore'],
    default: 'none',
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  reviewedAt: {
    type: Date,
    default: null,
  },
  reviewNote: {
    type: String,
    trim: true,
    maxlength: 500,
    default: '',
  },
}, { timestamps: true });

contentReportSchema.index(
  { reporter: 1, targetType: 1, targetId: 1 },
  { unique: true }
);
contentReportSchema.index({ status: 1, createdAt: -1 });
contentReportSchema.index({ bubble: 1, status: 1 });

module.exports = {
  ContentReport: mongoose.model('ContentReport', contentReportSchema),
  REPORT_REASONS,
  REPORT_STATUSES,
};
