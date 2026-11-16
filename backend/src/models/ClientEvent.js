const { Schema, model } = require('mongoose');

// A client's timeline in the CMS (services/hub/events.js): what changed on
// the client's file and who did it — team and point of contact changes,
// contacts, meetings, MOMs, requests. Ticket milestones are read from the
// tickets themselves and merged in when the timeline is shown. Append-only.
const clientEventSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'TaskClient', required: true, index: true },
    at: { type: Date, default: Date.now, index: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    kind: { type: String, required: true, trim: true },
    text: { type: String, required: true, trim: true },
    meeting: { type: Schema.Types.ObjectId, ref: 'Meeting', default: null },
    request: { type: Schema.Types.ObjectId, ref: 'ClientRequest', default: null },
    ticket: { type: Schema.Types.ObjectId, ref: 'Ticket', default: null },
  },
  { timestamps: false }
);

clientEventSchema.index({ client: 1, at: -1 });

module.exports = model('ClientEvent', clientEventSchema);
