const QRCode = require('qrcode');

const generateQR = (value) => QRCode.toDataURL(value);

module.exports = generateQR;
