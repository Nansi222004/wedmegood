const mongoose = require('mongoose');

// Running number per event date for customer IDs (20261110-C001, 20261110-C002, ...)
const customerIdCounterSchema = new mongoose.Schema({
    _id: { type: String }, // event date, YYYYMMDD
    seq: { type: Number, default: 0 }
});

module.exports = mongoose.models.CustomerIdCounter || mongoose.model('CustomerIdCounter', customerIdCounterSchema);
