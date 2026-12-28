const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidatePremiumOrderExpiryProcessor,
} = require("../dist/users/candidate-premium-order-expiry-processor.service.js");

test("stale premium orders are expired and their unused coupon reservations released atomically", async () => {
  const statements = [];
  const manager = {
    query: async (sql, parameters) => {
      statements.push({ sql, parameters });
      if (sql.includes("UPDATE candidate_premium_orders"))
        return [{ id: 11 }, { id: 12 }];
      return [];
    },
  };
  const processor = new CandidatePremiumOrderExpiryProcessor({
    transaction: async (callback) => callback(manager),
  });

  await processor.expireStaleOrders();

  assert.match(statements[0].sql, /updated_at <= now\(\) - interval '40 minutes'/);
  assert.deepEqual(statements[1].parameters, [[11, 12]]);
  assert.match(statements[1].sql, /status = 'reserved'/);
});
