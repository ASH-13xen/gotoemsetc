const { Schema, model } = require('mongoose');

// The Product ideas tab: a plain list of ideas for products — anything at
// all — so none get lost. Open to admin, the CEO and named people
// (config/access.js ACCESS.PRODUCT_IDEAS). Removing one only hides it.
const PRODUCT_IDEA_STATUS = ['idea', 'exploring', 'building', 'launched', 'dropped'];

const productIdeaSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    notes: { type: String, trim: true, default: '', maxlength: 5000 },
    // Free text, e.g. "App", "Service", "For clients".
    tag: { type: String, trim: true, default: '', maxlength: 40 },
    status: { type: String, enum: PRODUCT_IDEA_STATUS, default: 'idea' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdByName: { type: String, trim: true, default: '' },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = model('ProductIdea', productIdeaSchema);
module.exports.PRODUCT_IDEA_STATUS = PRODUCT_IDEA_STATUS;
