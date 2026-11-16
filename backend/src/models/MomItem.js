const { Schema, model } = require('mongoose');
const { HUB_ITEM_OWNER, HUB_ITEM_KIND } = require('../config/constants');

// One action point from a meeting's MOM (services/hub/meetings.js).
//
// Ours: it is a ticket — a new task, an extra reel/post/story in the month,
// or a ticket already open — and its state is read from that ticket, never
// copied, so the MOM and Task Management can't disagree. Its TAT runs from
// the meeting (agreedAt) to the ticket being done.
//
// The client's: tracked here; done by our people now, by the client in their
// portal later.
//
// Nothing is deleted: taking a point off a MOM sets removedAt, with why.
const momItemSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'TaskClient', required: true, index: true },
    meeting: { type: Schema.Types.ObjectId, ref: 'Meeting', required: true, index: true },
    text: { type: String, required: true, trim: true },
    owner: { type: String, enum: Object.values(HUB_ITEM_OWNER), required: true },
    kind: { type: String, enum: Object.values(HUB_ITEM_KIND), default: HUB_ITEM_KIND.TASK },
    contentType: { type: String, default: null },

    // Ours
    ticket: { type: Schema.Types.ObjectId, ref: 'Ticket', default: null, index: true },

    // The client's
    clientOwner: { type: String, trim: true },
    dueAt: { type: Date, default: null },
    doneAt: { type: Date, default: null },
    doneBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    doneByName: { type: String, trim: true },
    doneNote: { type: String, trim: true },

    // When it was agreed — the meeting's time. TAT starts here.
    agreedAt: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    order: { type: Number, default: 0 },

    removedAt: { type: Date, default: null },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    removeReason: { type: String, trim: true },
  },
  { timestamps: true }
);

momItemSchema.index({ client: 1, removedAt: 1, agreedAt: 1 });

module.exports = model('MomItem', momItemSchema);
