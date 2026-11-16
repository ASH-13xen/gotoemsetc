const { Schema, model } = require('mongoose');
const { HUB_VAULT_KIND, HUB_VAULT_PLATFORMS, HUB_VAULT_CATEGORIES } = require('../config/constants');

// A client's vault (services/hub/vault.js): their logins — the password
// encrypted (utils/secretCrypto.js) and only ever revealed one at a time,
// logged — and their documents (an uploaded file, kept in the database since
// the server's disk is wiped on every deploy, or a link). On our side only
// admin and the CEO open it; the client sees and keeps their own in their
// portal. Nothing is ever deleted: a removed entry is marked removed.
const seenSchema = new Schema(
  {
    at: { type: Date, required: true },
    byName: { type: String, trim: true },
    via: { type: String, enum: ['cms', 'portal'], required: true },
    what: { type: String, enum: ['password', 'file'], required: true },
  },
  { _id: false }
);

const vaultItemSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'TaskClient', required: true, index: true },
    kind: { type: String, enum: Object.values(HUB_VAULT_KIND), required: true },
    label: { type: String, required: true, trim: true },

    // a login
    platform: { type: String, enum: [...HUB_VAULT_PLATFORMS, null], default: null },
    username: { type: String, trim: true },
    password: { type: String, select: false }, // encrypted
    url: { type: String, trim: true },
    codesGoTo: { type: String, trim: true }, // where the two-step codes go
    passwordChangedAt: { type: Date, default: null },
    passwordChangedByName: { type: String, trim: true },
    passwordChangedVia: { type: String, enum: ['cms', 'portal', null], default: null },

    // a document: a file, or a link to one
    category: { type: String, enum: [...HUB_VAULT_CATEGORIES, null], default: null },
    link: { type: String, trim: true },
    fileName: { type: String, trim: true },
    mimeType: { type: String, trim: true },
    sizeBytes: { type: Number, default: 0 },
    data: { type: Buffer, select: false },

    notes: { type: String, trim: true },

    // who added it: one of ours, or the client in their portal (by name)
    addedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    addedByName: { type: String, trim: true },
    fromPortal: { type: Boolean, default: false },
    updatedByName: { type: String, trim: true },

    // every reveal of the password and opening of the file — the latest 100
    seen: { type: [seenSchema], default: [] },

    removedAt: { type: Date, default: null },
    removedByName: { type: String, trim: true },
  },
  { timestamps: true }
);

vaultItemSchema.index({ client: 1, removedAt: 1, kind: 1 });

module.exports = model('ClientVaultItem', vaultItemSchema);
