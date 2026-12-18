const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { verifyCheckoutSignature } = require('../utils/razorpaySignature');

const paymentInput = {
  orderId: 'order_123',
  paymentId: 'pay_456',
  keySecret: 'test_secret',
};

const createSignature = ({ orderId, paymentId, keySecret }) => crypto
  .createHmac('sha256', keySecret)
  .update(`${orderId}|${paymentId}`)
  .digest('hex');

test('accepts a valid Razorpay checkout signature', () => {
  assert.equal(verifyCheckoutSignature({
    ...paymentInput,
    signature: createSignature(paymentInput),
  }), true);
});

test('rejects a signature that does not match the order and payment', () => {
  assert.equal(verifyCheckoutSignature({
    ...paymentInput,
    signature: createSignature({ ...paymentInput, paymentId: 'pay_other' }),
  }), false);
});

test('rejects malformed or incomplete signatures', () => {
  assert.equal(verifyCheckoutSignature({ ...paymentInput, signature: 'not-a-signature' }), false);
  assert.equal(verifyCheckoutSignature({ ...paymentInput, signature: '' }), false);
  assert.equal(verifyCheckoutSignature({ ...paymentInput, signature: createSignature(paymentInput), orderId: null }), false);
});
