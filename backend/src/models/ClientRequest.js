const { Schema, model } = require('mongoose');
const { HUB_REQUEST_VIA, HUB_ITEM_KIND } = require('../config/constants');

// Something a client asked for outside a meeting — on WhatsApp, a call, an
// email, or (later) their portal (services/hub/requests.js). It becomes a
// ticket at once; its state is read from that ticket, and its TAT runs from
// when it reached us (receivedAt) to the ticket being done.
//
// Nothing is deleted: taking one off sets removedAt, with why.
const clientRequestSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'TaskClient', required: true, index: true },
    text: { type: String, required: true, trim: true },
    details: { type: String, trim: true },
    via: { type: String, enum: Object.values(HUB_REQUEST_VIA), default: HUB_REQUEST_VIA.WHATSAPP },
    // Who at the client asked.
    requestedBy: { type: String, trim: true },
    receivedAt: { type: Date, required: true },
    source: { type: String, enum: ['staff', 'portal'], default: 'staff' },
    kind: { type: String, enum: Object.values(HUB_ITEM_KIND), default: HUB_ITEM_KIND.TASK },
    contentType: { type: String, default: null },

    ticket: { type: Schema.Types.ObjectId, ref: 'Ticket', default: null, index: true },
    loggedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },

    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    removeReason: { type: String, trim: true },
  },
  { timestamps: true }
);

clientRequestSchema.index({ client: 1, removedAt: 1, receivedAt: -1 });

module.exports = model('ClientRequest', clientRequestSchema);
