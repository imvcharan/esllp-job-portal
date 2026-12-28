const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const {
  CandidatePremiumOrder,
} = require("../dist/users/candidate-premium-order.entity.js");
const {
  CandidatePremiumProduct,
} = require("../dist/users/candidate-premium-product.entity.js");
const {
  CandidatePremiumService,
} = require("../dist/users/candidate-premium.service.js");
const {
  CandidateProfile,
} = require("../dist/users/candidate-profile.entity.js");

test("candidate premium verifies a late captured payment after local expiry and activates the boost", async () => {
  const previousSecret = process.env.RAZORPAY_KEY_SECRET;
  const previousKey = process.env.RAZORPAY_KEY_ID;
  const previousFetch = global.fetch;
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  process.env.RAZORPAY_KEY_ID = "test-key";

  const order = {
    id: 8,
    razorpayOrderId: "order_123",
    razorpayPaymentId: null,
    userId: 4,
    productKey: "profile-boost",
    productName: "Profile boost",
    productDescription: "Boost description",
    amountPaise: 29900,
    fulfillmentDays: 30,
    currency: "INR",
    paymentStatus: "expired",
    fulfillmentStatus: "pending",
    fulfillmentNote: null,
    paidAt: null,
    fulfilledAt: null,
    createdAt: new Date(),
  };
  const profile = { premiumBoostUntil: null };
  const orders = {
    findOneBy: async (where) => {
      assert.deepEqual(where, { razorpayOrderId: "order_123", userId: 4 });
      return order;
    },
  };
  const profiles = {};
  const products = {};
  const audit = { record: async () => undefined };
  const orderRepository = {
    findOne: async () => order,
    save: async (value) => value,
  };
  const productRepository = {
    findOneBy: async () => ({
      key: "profile-boost",
      fulfillmentDays: 5,
    }),
  };
  const profileRepository = {
    findOne: async () => profile,
    save: async (value) => value,
  };
  const dataSource = {
    transaction: (callback) =>
      callback({
        getRepository(entity) {
          if (entity === CandidatePremiumOrder) return orderRepository;
          if (entity === CandidatePremiumProduct) return productRepository;
          if (entity === CandidateProfile) return profileRepository;
          throw new Error("Unexpected repository");
        },
      }),
  };
  const service = new CandidatePremiumService(
    dataSource,
    products,
    orders,
    profiles,
    audit,
    {
      credentials: async () => ({
        keyId: "test-key",
        apiSecret: "test-secret",
        webhookSecret: "webhook-secret",
        enabled: true,
      }),
    },
  );
  const signature = createHmac("sha256", "test-secret")
    .update("order_123|pay_123")
    .digest("hex");
  const verificationStartedAt = Date.now();
  global.fetch = async (url) => {
    assert.match(url, /\/payments\/pay_123$/);
    return new Response(
      JSON.stringify({
        order_id: "order_123",
        status: "captured",
        amount: 29900,
        currency: "INR",
      }),
      { status: 200 },
    );
  };

  try {
    const result = await service.verifyPayment(
      { id: 4 },
      {
        orderId: "order_123",
        paymentId: "pay_123",
        signature,
      },
    );
    assert.equal(result.paymentStatus, "paid");
    assert.equal(result.fulfillmentStatus, "completed");
    assert.equal(order.razorpayPaymentId, "pay_123");
    assert.ok(
      profile.premiumBoostUntil.getTime() >=
        verificationStartedAt + 30 * 24 * 60 * 60 * 1000,
    );
    assert.ok(
      profile.premiumBoostUntil.getTime() <=
        Date.now() + 30 * 24 * 60 * 60 * 1000,
    );
  } finally {
    global.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = previousSecret;
    if (previousKey === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = previousKey;
  }
});

test("candidate premium rejects a forged payment signature before contacting Razorpay", async () => {
  const previousSecret = process.env.RAZORPAY_KEY_SECRET;
  const previousKey = process.env.RAZORPAY_KEY_ID;
  const previousFetch = global.fetch;
  process.env.RAZORPAY_KEY_SECRET = "test-secret";
  process.env.RAZORPAY_KEY_ID = "test-key";
  global.fetch = async () => {
    throw new Error("Razorpay must not be contacted for an invalid signature");
  };
  const service = new CandidatePremiumService(
    {},
    {},
    { findOneBy: async () => ({}) },
    {},
    { record: async () => undefined },
    {
      credentials: async () => ({
        keyId: "test-key",
        apiSecret: "test-secret",
        webhookSecret: "webhook-secret",
        enabled: true,
      }),
    },
  );

  try {
    await assert.rejects(
      service.verifyPayment(
        { id: 4 },
        {
          orderId: "order_123",
          paymentId: "pay_123",
          signature: "0".repeat(64),
        },
      ),
      (error) => error.getStatus() === 400,
    );
  } finally {
    global.fetch = previousFetch;
    if (previousSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = previousSecret;
    if (previousKey === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = previousKey;
  }
});

test("profile boosts require recruiter-visible profiles before checkout", async () => {
  let credentialsRead = false;
  const service = new CandidatePremiumService(
    {},
    {
      findOneBy: async () => ({
        key: "profile-boost",
        enabled: true,
      }),
    },
    {},
    {
      findOneBy: async () => ({
        profileVisibility: "private",
      }),
    },
    {},
    {
      credentials: async () => {
        credentialsRead = true;
        throw new Error("Checkout must not be initialized.");
      },
    },
  );

  await assert.rejects(
    service.createCheckout({ id: 4 }, "profile-boost"),
    /Set your profile visibility to recruiters/,
  );
  assert.equal(credentialsRead, false);
});

test("candidate premium history is bounded and paginated", async () => {
  let orderQuery;
  const service = new CandidatePremiumService(
    {},
    { find: async () => [] },
    {
      findAndCount: async (query) => {
        orderQuery = query;
        return [[], 42];
      },
    },
    { findOneBy: async () => null },
    {},
    { adminView: async () => ({ enabled: false, keyId: null }) },
  );

  const result = await service.candidateSummary({ id: 4 }, 5_000);

  assert.equal(result.ordersPage, 1_000);
  assert.equal(result.ordersLimit, 20);
  assert.equal(result.ordersTotal, 42);
  assert.equal(orderQuery.skip, 19_980);
  assert.equal(orderQuery.take, 20);
});

test("profile boost products cannot be created without a positive duration", async () => {
  const service = new CandidatePremiumService({}, {}, {}, {}, {}, {});

  await assert.rejects(
    service.createProduct(
      {
        key: "profile-boost",
        name: "Profile boost",
        description: "Boost profile",
        amountInr: 299,
      },
      { id: 1 },
    ),
    /must last at least one day/,
  );
});

test("admin fulfillment updates lock and audit the order in one transaction", async () => {
  const order = {
    id: 12,
    productKey: "resume-review",
    amountPaise: 10000,
    paymentStatus: "paid",
    fulfillmentStatus: "pending",
    fulfillmentNote: null,
    fulfilledAt: null,
  };
  const transactionManager = {
    marker: "transaction",
    getRepository: () => ({
      findOne: async (options) => {
        assert.equal(options.where.id, 12);
        assert.equal(options.lock.mode, "pessimistic_write");
        return order;
      },
      save: async (value) => value,
    }),
  };
  let auditManager;
  const service = new CandidatePremiumService(
    {
      transaction: async (callback) =>
        callback(transactionManager),
    },
    {},
    {},
    {},
    {
      record: async (_event, manager) => {
        auditManager = manager;
      },
    },
    {},
  );
  const result = await service.updateFulfillment(
  12,
  { status: "completed", note: "Delivered" },
  { id: 99 },
  );
  assert.equal(result.fulfillmentStatus, "completed");
  assert.equal(order.fulfillmentNote, "Delivered");
  assert.equal(auditManager.marker, "transaction");
});

test("admin candidate revenue reports only paid orders and fills the last 12 IST months", async () => {
  const builders = [];
  function builder(result, resultType) {
    const calls = [];
    const query = {
      select: (...args) => {
        calls.push(["select", ...args]);
        return query;
      },
      addSelect: (...args) => {
        calls.push(["addSelect", ...args]);
        return query;
      },
      where: (...args) => {
        calls.push(["where", ...args]);
        return query;
      },
      andWhere: (...args) => {
        calls.push(["andWhere", ...args]);
        return query;
      },
      groupBy: (...args) => {
        calls.push(["groupBy", ...args]);
        return query;
      },
      addGroupBy: (...args) => {
        calls.push(["addGroupBy", ...args]);
        return query;
      },
      orderBy: (...args) => {
        calls.push(["orderBy", ...args]);
        return query;
      },
      getRawOne: async () => result,
      getRawMany: async () => result,
    };
    builders.push({ calls });
    return query;
  }
  const indiaParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const currentMonth =
    `${indiaParts.find((part) => part.type === "year").value}-` +
    indiaParts.find((part) => part.type === "month").value;
  const service = new CandidatePremiumService(
    {},
    {},
    {
      createQueryBuilder: () => {
        const index = builders.length;
        if (index === 0)
          return builder(
            {
              paidOrders: "2",
              pendingOrders: "1",
              grossPaidInr: "48.98",
              refundedInr: "3.00",
              netPaidInr: "45.98",
            },
            "one",
          );
        if (index === 1)
          return builder(
            [
              {
                productKey: "resume-review",
                productName: "Resume review",
                paidOrders: "2",
                grossPaidInr: "48.98",
                refundedInr: "3.00",
                netPaidInr: "45.98",
              },
            ],
            "many",
          );
        return builder(
          [
            {
              month: currentMonth,
              paidOrders: "2",
              grossPaidInr: "48.98",
              refundedInr: "3.00",
              netPaidInr: "45.98",
            },
          ],
          "many",
        );
      },
    },
    {},
    {},
    {},
  );

  const revenue = await service.adminRevenue();

  assert.equal(revenue.scope, "candidate_service_payments");
  assert.equal(revenue.currency, "INR");
  assert.deepEqual(revenue.totals, {
    paidOrders: "2",
    pendingOrders: "1",
    grossPaidInr: "48.98",
    refundedInr: "3.00",
    netPaidInr: "45.98",
  });
  assert.deepEqual(revenue.byProduct, [
    {
      productKey: "resume-review",
      productName: "Resume review",
      paidOrders: "2",
      grossPaidInr: "48.98",
      refundedInr: "3.00",
      netPaidInr: "45.98",
    },
  ]);
  assert.equal(revenue.monthly.length, 12);
  assert.deepEqual(revenue.monthly[11], {
    month: currentMonth,
    paidOrders: "2",
    grossPaidInr: "48.98",
    refundedInr: "3.00",
    netPaidInr: "45.98",
  });
  assert.equal(revenue.monthly[0].paidOrders, "0");
  assert.ok(
    builders[0].calls.some(([, expression]) =>
      String(expression).includes("order.paymentStatus = 'pending'"),
    ),
  );
  assert.ok(
    builders[1].calls.some(
      ([, expression]) =>
        String(expression).includes("partially_refunded") &&
        String(expression).includes("order.paidAt IS NOT NULL"),
    ),
  );
  assert.ok(
    builders[2].calls.some(([, expression]) =>
      String(expression).includes("INTERVAL '11 months'"),
    ),
  );
});

test("admin candidate revenue returns zero totals for an empty payment history", async () => {
  let queryCount = 0;
  const service = new CandidatePremiumService(
    {},
    {},
    {
      createQueryBuilder: () => {
        const index = queryCount++;
        const query = {
          select: () => query,
          addSelect: () => query,
          where: () => query,
          andWhere: () => query,
          groupBy: () => query,
          addGroupBy: () => query,
          orderBy: () => query,
          getRawOne: async () => null,
          getRawMany: async () => [],
        };
        assert.ok(index < 3);
        return query;
      },
    },
    {},
    {},
    {},
  );

  const revenue = await service.adminRevenue();

  assert.deepEqual(revenue.totals, {
    paidOrders: "0",
    pendingOrders: "0",
    grossPaidInr: "0",
    refundedInr: "0",
    netPaidInr: "0",
  });
  assert.deepEqual(revenue.byProduct, []);
  assert.equal(revenue.monthly.length, 12);
  assert.ok(
    revenue.monthly.every(
      (month) =>
        month.paidOrders === "0" &&
        month.grossPaidInr === "0" &&
        month.refundedInr === "0" &&
        month.netPaidInr === "0",
    ),
  );
});

test("candidate premium webhook verifies raw-body signatures and processes captured payments once", async () => {
  const previousSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook-secret";
  const order = {
    id: 9,
    razorpayOrderId: "order_review",
    razorpayPaymentId: null,
    userId: 6,
    productKey: "resume-review",
    productName: "Resume review",
    productDescription: "Review description",
    amountPaise: 49900,
    fulfillmentDays: 0,
    currency: "INR",
    paymentStatus: "pending",
    fulfillmentStatus: "pending",
    fulfillmentNote: null,
    paidAt: null,
    fulfilledAt: null,
    createdAt: new Date(),
  };
  const audits = [];
  const rootOrders = {
    findOneBy: async () => order,
  };
  const orderRepository = {
    findOne: async () => order,
    save: async (value) => value,
  };
  const dataSource = {
    transaction: (callback) =>
      callback({
        getRepository(entity) {
          if (entity === CandidatePremiumOrder) return orderRepository;
          if (entity === CandidatePremiumProduct)
            return {
              findOneBy: async () => ({
                key: "resume-review",
                fulfillmentDays: 0,
              }),
            };
          throw new Error("Unexpected repository");
        },
      }),
  };
  const service = new CandidatePremiumService(
    dataSource,
    {},
    rootOrders,
    {},
    { record: async (entry) => audits.push(entry) },
    {
      credentials: async () => ({
        keyId: "test-key",
        apiSecret: "test-secret",
        webhookSecret: "webhook-secret",
        enabled: true,
      }),
    },
  );
  const body = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: {
          id: "pay_review",
          order_id: "order_review",
          status: "captured",
          amount: 49900,
          currency: "INR",
        },
      },
    },
  };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = createHmac("sha256", "webhook-secret")
    .update(rawBody)
    .digest("hex");

  try {
    const first = await service.handleRazorpayWebhook(rawBody, signature, body);
    const repeated = await service.handleRazorpayWebhook(
      rawBody,
      signature,
      body,
    );
    assert.equal(first.order.paymentStatus, "paid");
    assert.equal(first.order.fulfillmentStatus, "pending");
    assert.equal(repeated.order.paymentStatus, "paid");
    assert.equal(audits.length, 1);
  } finally {
    if (previousSecret === undefined)
      delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousSecret;
  }
});

test("captured-payment replay cannot erase a partial or full refund", async () => {
  const order = {
    id: 12,
    userId: 6,
    paymentStatus: "partially_refunded",
    razorpayPaymentId: "pay_refunded",
  };
  let saved = false;
  const service = new CandidatePremiumService(
    {
      transaction: (callback) =>
        callback({
          getRepository: () => ({
            findOne: async () => order,
            save: async (value) => {
              saved = true;
              return value;
            },
          }),
        }),
    },
    {},
    {},
    {},
    {},
    {},
  );

  const result = await service.markPaid(
    order.id,
    order.userId,
    order.razorpayPaymentId,
  );

  assert.equal(result.order.paymentStatus, "partially_refunded");
  assert.equal(result.changed, false);
  assert.equal(saved, false);
});

test("candidate invoice access is scoped to the order owner and trusted provider URL", async () => {
  const audits = [];
  const service = Object.create(CandidatePremiumService.prototype);
  service.orders = {
    findOneBy: async (where) => {
      assert.deepEqual(where, { id: 8, userId: 4 });
      return { id: 8, invoiceId: "inv_123" };
    },
  };
  service.razorpayRequest = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      id: "inv_123",
      short_url: "https://rzp.io/i/inv_123",
    }),
  });
  service.audit = { record: async (event) => audits.push(event) };

  const result = await service.candidateInvoiceUrl({ id: 4 }, 8);

  assert.deepEqual(result, { invoiceUrl: "https://rzp.io/i/inv_123" });
  assert.equal(audits[0].action, "candidate.premium_invoice_accessed");
});
