const assert = require('node:assert/strict');
const test = require('node:test');
const { addOneYear, billingPeriodFor } = require('../controllers/paymentController');

test('annual plan expiry is one year from the payment date', () => {
  assert.equal(
    addOneYear(new Date('2026-12-18T10:30:00.000Z')).toISOString(),
    '2027-12-18T10:30:00.000Z',
  );
});

test('a vehicle renewal period is unique to that vehicle and prior expiry', () => {
  const vehicle = {
    id: 'vehicle-123',
    paidThrough: new Date('2026-12-18T10:30:00.000Z'),
  };
  assert.equal(
    billingPeriodFor(vehicle),
    'vehicle-123:2026-12-18T10:30:00.000Z',
  );
  assert.equal(billingPeriodFor({ id: 'vehicle-456' }), 'vehicle-456:initial');
});
