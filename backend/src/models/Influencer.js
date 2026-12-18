const { Schema, model } = require('mongoose');

// The Influencers tab (services/influencer.service.js): the influencers the
// company works with — their rates, genres, the jobs done with them (when,
// for which client, paid or not) and the reach of their last reel.
//
// Rates and each job's amount are the prices: the CEO, Team Leads and admin
// always see them (config/access.js ACCESS.INFLUENCER_PRICES); anyone else
// only while a request to see them is approved (InfluencerPriceRequest).
// Removing an influencer only hides it.
const rateSchema = new Schema(
  {
    // What the rate is for, e.g. "Reel", "Story", "Reel + 2 stories".
    label: { type: String, required: true, trim: true, maxlength: 60 },
    amount: { type: Number, required: true, min: 0 },
  },
  { _id: false }
);

// One job done with the influencer. The newest one is "Last worked".
const workSchema = new Schema(
  {
    date: { type: Date, required: true },
    clientName: { type: String, trim: true, default: '', maxlength: 120 },
    // What was made, e.g. "1 reel + 2 stories".
    deliverable: { type: String, trim: true, default: '', maxlength: 200 },
    amount: { type: Number, min: 0, default: null },
    paid: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    paidBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    link: { type: String, trim: true, default: '', maxlength: 500 },
    note: { type: String, trim: true, default: '', maxlength: 1000 },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    addedByName: { type: String, trim: true, default: '' },
    removedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

const influencerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // Instagram handle, without the @.
    handle: { type: String, trim: true, default: '', maxlength: 80 },
    profileUrl: { type: String, trim: true, default: '', maxlength: 500 },
    platform: { type: String, trim: true, default: 'Instagram', maxlength: 40 },
    phone: { type: String, trim: true, default: '', maxlength: 40 },
    city: { type: String, trim: true, default: '', maxlength: 80 },
    genres: { type: [String], default: [] },
    followers: { type: Number, min: 0, default: null },
    rates: { type: [rateSchema], default: [] },
    works: { type: [workSchema], default: [] },
    // Reach of their last reel — updated by hand whenever someone checks it.
    lastReelReach: { type: Number, min: 0, default: null },
    lastReelUrl: { type: String, trim: true, default: '', maxlength: 500 },
    lastReelCheckedAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: '', maxlength: 3000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: { type: String, trim: true, default: '' },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = model('Influencer', influencerSchema);
