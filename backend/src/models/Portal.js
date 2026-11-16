const { Schema, model } = require('mongoose');

// A client's portal (services/portal): its address (slug — the subdomain,
// countryrolls.gotofriend.in), its one shared login, and its look.
//
// The login is shared by the client's people, so: the password is stored
// only as a hash, five wrong tries lock it for a while, and tokenVersion
// signs every device out at once when it goes up (a password reset, or
// "sign out everywhere"). The look has a draft (edited in the CMS's theme
// studio, seen in its preview) and what is published (what the client
// sees); every published look is kept.
const themeSchema = new Schema(
  {
    colors: {
      brand: { type: String, trim: true },
      accent: { type: String, trim: true },
      background: { type: String, trim: true },
      surface: { type: String, trim: true },
      text: { type: String, trim: true },
    },
    fonts: {
      heading: { type: String, trim: true },
      body: { type: String, trim: true },
    },
    radius: { type: String, trim: true },
    layout: { type: String, trim: true },
    heroUrl: { type: String, trim: true },
    logoUrl: { type: String, trim: true },
    greeting: { type: String, trim: true },
  },
  { _id: false }
);

const portalSchema = new Schema(
  {
    client: { type: Schema.Types.ObjectId, ref: 'TaskClient', required: true, unique: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true },
    active: { type: Boolean, default: true },

    passwordHash: { type: String, default: null },
    passwordSetAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 1 },
    failedCount: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    logins: [
      {
        _id: false,
        at: { type: Date, default: Date.now },
        ok: { type: Boolean, default: true },
        ip: { type: String, trim: true },
        agent: { type: String, trim: true },
      },
    ],

    theme: { type: themeSchema, default: null },
    themeDraft: { type: themeSchema, default: null },
    themeHistory: [
      {
        _id: false,
        theme: themeSchema,
        at: { type: Date, default: Date.now },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    publishedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = model('Portal', portalSchema);
