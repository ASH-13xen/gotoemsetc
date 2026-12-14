const { Schema, model } = require('mongoose');

// Raw log of every scan the biometric device pushes — stored as-is, even
// when the device's PIN doesn't match any employeeCode, so mismatches are
// visible/debuggable instead of silently dropped.
const devicePunchSchema = new Schema(
  {
    employeeCode: { type: String, required: true, trim: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    timestamp: { type: Date, required: true, index: true },
    deviceSerial: { type: String, trim: true },
    raw: { type: String },
  },
  { timestamps: true }
);

// Screens showing work as it happens are told when this changes (utils/liveBus.js).
require('../utils/liveBus').watch(devicePunchSchema, 'scan');

module.exports = model('DevicePunch', devicePunchSchema);
