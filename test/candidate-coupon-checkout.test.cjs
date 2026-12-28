const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidatePremiumOrder,
} = require("../dist/users/candidate-premium-order.entity.js");
const {
  CandidatePremiumService,
} = require("../dist/users/candidate-premium.service.js");

function createService({
  redemptionCount = 0,
  maxRedemptions = 1,
  pendingOrder = null,
} = {}) {
  const statements = [];
  const audits = [];
  let savedOrder;
  const orderRepository = {
    findOne: async () => pendingOrder,
    create: (order) => order,
    save: async (order) => {
      savedOrder = { id: 33, ...order };
      return savedOrder;
    },
  };
  const dataSource = {
    transaction: async (callback) =>
      callback({
        query: async (sql, parameters) => {
          statements.push({ sql, parameters });
          if (sql.includes("SELECT id FROM users WHERE")) return [{ id: 5 }];
          if (sql.includes("FROM payment_coupons")) {
            return [{
              id: 7,
              discountType: "percentage",
              discountValuePaise: 2000,
              maxRedemptions,
              startsAt: null,
              endsAt: null,
              isActive: true,
            }];
          }
          if (sql.includes("SELECT COUNT(*)")) return [{ count: redemptionCount }];
          if (sql.includes("INSERT INTO payment_coupon_redemptions"))
            return [{ id: 19 }];
          if (sql.includes("SET order_id = $2")) return [{ id: parameters[0] }];
          return [];
        },
        getRepository: (entity) => {
          assert.equal(entity, CandidatePremiumOrder);
          return orderRepository;
        },
      }),
  };
  const service = new CandidatePremiumService(
    dataSource,
    {
      findOneBy: async () => ({
        key: "resume-review",
        enabled: true,
        name: "Resume review",
        description: "Professional feedback",
        amountPaise: 10000,
        fulfillmentDays: 2,
      }),
    },
    { findOne: async () => null },
    {},
    { record: async (event) => audits.push(event) },
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
        enabled: true,
      }),
    },
  );
  return { service, statements, audits, get savedOrder() { return savedOrder; } };
}

test("candidate checkout reserves a one-time coupon and charges the discounted amount", async () => {
  const previousFetch = global.fetch;
  const context = createService();
  const { service, statements, audits } = context;
  let providerOrderRequest;
  global.fetch = async (url, init) => {
    assert.match(url, /\/orders$/);
    providerOrderRequest = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        id: "order_discounted",
        amount: 8000,
        currency: "INR",
      }),
      { status: 200 },
    );
  };

  try {
    const checkout = await service.createCheckout(
      { id: 5, email: "candidate@example.test", displayName: "Candidate" },
      "resume-review",
      " spring20 ",
    );

    assert.equal(providerOrderRequest.amount, 8000);
    assert.equal(providerOrderRequest.notes.couponCode, "SPRING20");
    assert.ok(providerOrderRequest.expire_by > Math.floor(Date.now() / 1000));
    assert.ok(
      statements.some(
        ({ sql }) => sql.includes("SELECT id FROM users WHERE") && sql.includes("FOR UPDATE"),
      ),
    );
    assert.equal(checkout.amount, 8000);
    assert.equal(context.savedOrder.amountPaise, 8000);
    assert.equal(context.savedOrder.discountAmountPaise, 2000);
    assert.equal(context.savedOrder.couponCode, "SPRING20");
    assert.ok(statements.some(({ sql }) => sql.includes("payment_coupon_redemptions")));
    assert.ok(audits.some((event) => event.action === "payment.coupon_reserved"));
  } finally {
    global.fetch = previousFetch;
  }
});

test("candidate checkout reuses an active same-coupon order instead of creating another", async () => {
  const previousFetch = global.fetch;
  const pendingOrder = {
    id: 33,
    razorpayOrderId: "order_existing",
    amountPaise: 10000,
    currency: "INR",
    productName: "Resume review",
    couponCode: null,
    paymentStatus: "pending",
  };
  const { service } = createService({ pendingOrder });
  global.fetch = async (url) => {
    assert.match(url, /\/orders\/order_existing$/);
    return new Response(
      JSON.stringify({
        id: "order_existing",
        amount: 10000,
        currency: "INR",
        status: "created",
      }),
      { status: 200 },
    );
  };

  try {
    const checkout = await service.createCheckout(
      { id: 5, email: "candidate@example.test", displayName: "Candidate" },
      "resume-review",
    );
    assert.equal(checkout.orderId, "order_existing");
  } finally {
    global.fetch = previousFetch;
  }
});

test("candidate checkout expires provider-missing orders before replacing them", async () => {
  const previousFetch = global.fetch;
  const pendingOrder = {
    id: 33,
    razorpayOrderId: "order_missing",
    amountPaise: 10000,
    currency: "INR",
    productName: "Resume review",
    couponCode: "SPRING20",
    paymentStatus: "pending",
  };
  const { service, statements } = createService({ pendingOrder });
  global.fetch = async (url) => {
    if (url.endsWith("/orders/order_missing"))
      return new Response("{}", { status: 404 });
    return new Response(
      JSON.stringify({
        id: "order_replacement",
        amount: 8000,
        currency: "INR",
      }),
      { status: 200 },
    );
  };

  try {
    await service.createCheckout(
      { id: 5, email: "candidate@example.test", displayName: "Candidate" },
      "resume-review",
      "SPRING20",
    );
    assert.equal(pendingOrder.paymentStatus, "expired");
    assert.ok(
      statements.some(({ sql }) => sql.includes("status = 'released'")),
    );
  } finally {
    global.fetch = previousFetch;
  }
});

test("candidate checkout rejects exhausted coupons before contacting Razorpay", async () => {
  const previousFetch = global.fetch;
  const { service } = createService({ redemptionCount: 1, maxRedemptions: 1 });
  global.fetch = async () => {
    throw new Error("Razorpay must not be contacted for an exhausted coupon");
  };

  try {
    await assert.rejects(
      service.createCheckout(
        { id: 5, email: "candidate@example.test", displayName: "Candidate" },
        "resume-review",
        "SPRING20",
      ),
      /reached its redemption limit/,
    );
  } finally {
    global.fetch = previousFetch;
  }
});
