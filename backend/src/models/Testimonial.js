const { Schema, model } = require('mongoose');

// A testimonial — feedback one person writes for another, with their name on
// it (services/feedback/testimonials.js). Everyone gives at least two a month
// (config/feedback.js); the same person may be written for again. The writer
// or admin can take one down (removedAt); nothing is deleted.
const testimonialSchema = new Schema(
  {
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    fromName: { type: String, trim: true, default: '' },
    to: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    toName: { type: String, trim: true, default: '' },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    // 'YYYY-MM' in IST — the month it counts towards.
    month: { type: String, required: true, index: true },
    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = model('Testimonial', testimonialSchema);
