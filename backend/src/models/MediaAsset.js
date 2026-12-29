const mongoose = require('mongoose');

const referenceSchema = new mongoose.Schema({
  token: { type: String, required: true },
  targetType: { type: String, enum: ['user', 'bubble'], required: true },
  targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
  field: { type: String, enum: ['avatar', 'cover', 'media'], required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  cloudName: { type: String, required: true },
  assetId: { type: String, required: true },
  publicId: { type: String, required: true },
  resourceType: { type: String, enum: ['image'], required: true },
  deliveryType: { type: String, enum: ['upload'], required: true },
  url: { type: String, required: true },
  format: String,
  purpose: { type: String, enum: ['avatar', 'cover', 'media'], required: true },
  state: { type: String, enum: ['active', 'deleting', 'deleted', 'retained'], default: 'active', index: true },
  references: { type: [referenceSchema], default: [] },
}, { timestamps: true });
schema.index({ cloudName: 1, assetId: 1 }, { unique: true });
schema.index({ cloudName: 1, publicId: 1, resourceType: 1, deliveryType: 1 }, { unique: true });
schema.index({ url: 1 }, { unique: true });
module.exports = mongoose.model('MediaAsset', schema);
