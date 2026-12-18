const { Schema, model } = require('mongoose');

// One anonymous note given on a Black Day. `from` is kept so admin — and
// only admin — can see who sent what to whom; every other answer leaves it
// out, along with the note's id and time (both would hint at the sender).
// One note per sender per person per Black Day. Never edited or deleted.
const blackDayFeedbackSchema = new Schema(
  {
    blackDay: { type: Schema.Types.ObjectId, ref: 'BlackDay', required: true, index: true },
    from: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    to: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true }
);

blackDayFeedbackSchema.index({ blackDay: 1, from: 1, to: 1 }, { unique: true });

module.exports = model('BlackDayFeedback', blackDayFeedbackSchema);
