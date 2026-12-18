const { Schema, model } = require('mongoose');

// Black Day — once a month, two hours in which everyone gives anonymous
// feedback to at least two people (services/feedback/blackDay.js). The CEO,
// a Team Lead or admin sets it, starting now or later; one a month, counted
// by the month (IST) it starts in. One not yet started can be called off
// (cancelledAt); nothing is deleted.
const blackDaySchema = new Schema(
  {
    // 'YYYY-MM' in IST — the month it belongs to.
    month: { type: String, required: true, index: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    // The fewest different people each person must write to.
    minPeople: { type: Number, default: 2 },
    startedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    startedByName: { type: String, trim: true, default: '' },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

module.exports = model('BlackDay', blackDaySchema);
