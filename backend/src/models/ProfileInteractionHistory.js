const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  _id: mongoose.Schema.Types.ObjectId, // original bubble id, retained after expiry
  recipient: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  likes: { type: [String], default: [] },
  sopros: { type: [String], default: [] },
  comments: { type: [String], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('ProfileInteractionHistory', schema);
