const { Schema, model } = require('mongoose');

// A request to see the Influencers tab's prices (rates and amounts paid),
// from someone who does not always see them. The CEO, a Team Lead or admin
// approves it for a while (expiresAt) or declines it; an approval can be
// taken back early (revoked). See services/influencer.service.js.
const STATUS = ['pending', 'approved', 'declined', 'revoked'];

const influencerPriceRequestSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userName: { type: String, trim: true, default: '' },
    reason: { type: String, trim: true, default: '', maxlength: 500 },
    status: { type: String, enum: STATUS, default: 'pending', index: true },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedByName: { type: String, trim: true, default: '' },
    decidedAt: { type: Date, default: null },
    // While approved: prices show until this moment.
    expiresAt: { type: Date, default: null },
    note: { type: String, trim: true, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

module.exports = model('InfluencerPriceRequest', influencerPriceRequestSchema);
module.exports.STATUS = STATUS;
