const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CommercialControlsService,
} = require("../dist/payments/commercial-controls.service.js");

function createService({ payment, refundedAmountPaise = "0" }) {
  const statements = [];
  const audits = [];
  const savedRefunds = [];
  const manager = {
    query: async (sql, parameters) => {
      statements.push({ sql, parameters });
      if (sql.includes("FROM payment_refunds")) {
        return [{ refundedAmountPaise }];
      }
      return payment ? [payment] : [];
    },
    create: (_entity, values) => values,
    save: async (refund) => {
      savedRefunds.push(refund);
      return { id: 21, ...refund };
    },
  };
  const dataSource = {
    transaction: async (callback) => callback(manager),
    query: async (sql, parameters) => {
      statements.push({ sql, parameters });
      return [];
    },
  };
  const service = new CommercialControlsService(
    {},
    { find: async () => [], save: async (value) => value },
    {},
    {},
    {},
    { record: async (event) => audits.push(event) },
    dataSource,
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
        enabled: true,
        webhookSecret: null,
      }),
    },
  );
  return { service, statements, audits, savedRefunds };
}

const request = {
  paymentSource: "candidate",
  paymentReference: " order_1 ",
  amountPaise: 2500,
  reason: "  Duplicate charge  ",
};

test("refund creation validates the captured payment and canonicalizes its reference", async () => {
  const { service, audits, savedRefunds } = createService({
    payment: { paymentReference: "pay_1", amountPaise: "10000" },
    refundedAmountPaise: "5000",
  });

  const refund = await service.createRefund(request, { id: 4 });

  assert.equal(refund.paymentReference, "pay_1");
  assert.equal(refund.reason, "Duplicate charge");
  assert.equal(savedRefunds.length, 1);
  assert.equal(audits[0].action, "payment.refund_requested");
});

test("employer refunds validate against captured subscription payments", async () => {
  const { service, statements, savedRefunds } = createService({
    payment: { paymentReference: "pay_employer_1", amountPaise: "10000" },
  });

  await service.createRefund(
    {
      ...request,
      paymentSource: "employer",
      paymentReference: "pay_employer_1",
    },
    { id: 4 },
  );

  assert.match(statements[0].sql, /FROM employer_subscription_payments/);
  assert.equal(savedRefunds[0].paymentReference, "pay_employer_1");
});

test("refund creation rejects unknown payments and amounts above the remaining balance", async () => {
  const missingPayment = createService({ payment: null });
  await assert.rejects(
    missingPayment.service.createRefund(request, { id: 4 }),
    /captured payment/,
  );

  const overRefund = createService({
    payment: { paymentReference: "pay_1", amountPaise: "10000" },
    refundedAmountPaise: "9000",
  });
  await assert.rejects(
    overRefund.service.createRefund(request, { id: 4 }),
    /remaining captured payment balance/,
  );
  assert.equal(overRefund.savedRefunds.length, 0);
});

test("refund approval rejects self-review and submits a maker-checker approval to Razorpay", async () => {
  const previousFetch = global.fetch;
  const audits = [];
  const refund = {
    id: 21,
    paymentSource: "candidate",
    paymentReference: "pay_1",
    requesterUserId: 4,
    amountPaise: 2500,
    reason: "Duplicate charge",
    status: "pending",
    providerRefundId: null,
    providerReceipt: null,
    processingError: null,
    reviewedByUserId: null,
    reviewNote: null,
    processedAt: null,
  };
  const refunds = {
    findOne: async () => refund,
    save: async (value) => value,
  };
  const manager = {
    getRepository: () => refunds,
  };
  const dataSource = {
    transaction: async (callback) => callback(manager),
  };
  const service = new CommercialControlsService(
    {},
    {},
    {},
    {},
    {},
    { record: async (event) => audits.push(event) },
    dataSource,
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
        enabled: true,
        webhookSecret: null,
      }),
    },
  );

  try {
    await assert.rejects(
      service.reviewRefund(
        refund.id,
        { status: "approved", reviewNote: "Reviewed carefully" },
        { id: refund.requesterUserId },
      ),
      /different administrator/,
    );

    global.fetch = async (url, init) => {
      assert.match(url, /payments\/pay_1\/refund$/);
      const requestBody = JSON.parse(init.body);
      assert.equal(requestBody.amount, 2500);
      assert.equal(requestBody.receipt, "esllp_refund_21");
      return new Response(
        JSON.stringify({
          id: "rfnd_1",
          payment_id: "pay_1",
          amount: 2500,
          status: "pending",
        }),
        { status: 200 },
      );
    };

    const result = await service.reviewRefund(
      refund.id,
      { status: "approved", reviewNote: "Reviewed carefully" },
      { id: 5 },
    );

    assert.equal(result.status, "processing");
    assert.equal(result.providerRefundId, "rfnd_1");
    assert.equal(result.reviewedByUserId, 5);
    assert.ok(audits.some((event) => event.action === "payment.refund_approved"));
    assert.ok(
      audits.some((event) => event.action === "payment.refund_provider_submitted"),
    );
  } finally {
    global.fetch = previousFetch;
  }
});

test("ambiguous refund submission failures remain processing and require reconciliation", async () => {
  const previousFetch = global.fetch;
  const refund = {
    id: 22,
    paymentSource: "employer",
    paymentReference: "pay_employer_1",
    requesterUserId: 4,
    amountPaise: 2500,
    reason: "Duplicate charge",
    status: "pending",
    providerRefundId: null,
    providerReceipt: null,
    processingError: null,
    reviewedByUserId: null,
    reviewNote: null,
    processedAt: null,
  };
  const refunds = {
    findOne: async () => refund,
    save: async (value) => value,
  };
  const dataSource = {
    transaction: async (callback) =>
      callback({ getRepository: () => refunds }),
  };
  const service = new CommercialControlsService(
    {},
    {},
    {},
    {},
    {},
    { record: async () => undefined },
    dataSource,
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
        enabled: true,
        webhookSecret: null,
      }),
    },
  );

  try {
    global.fetch = async () => {
      throw new Error("network timeout");
    };
    await assert.rejects(
      service.reviewRefund(
        refund.id,
        { status: "approved", reviewNote: "Reviewed carefully" },
        { id: 5 },
      ),
      /Reconcile this request before retrying/,
    );
    assert.equal(refund.status, "processing");
    assert.match(refund.processingError, /outcome is unknown/);
  } finally {
    global.fetch = previousFetch;
  }
});

test("payment reconciliation compares provider amounts and refunds without changing the ledger", async () => {
  const previousFetch = global.fetch;
  const audits = [];
  const statements = [];
  const dataSource = {
    query: async (sql) => {
      statements.push(sql);
      if (sql.includes("candidate_premium_orders")) {
        return [{
          paymentId: "pay_1",
          referenceId: "order_1",
          amountPaise: "10000",
          currency: "INR",
          status: "partially_refunded",
        }];
      }
      return [{ amountPaise: "2500" }];
    },
  };
  const service = new CommercialControlsService(
    {},
    {},
    {},
    {},
    {},
    { record: async (event) => audits.push(event) },
    dataSource,
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
      }),
    },
  );
  global.fetch = async (url) => {
    assert.match(url, /payments\/pay_1$/);
    return new Response(JSON.stringify({
      id: "pay_1",
      amount: 10000,
      currency: "INR",
      status: "captured",
      amount_refunded: 2500,
    }), { status: 200 });
  };

  try {
    const result = await service.reconcilePayment("candidate", "order_1", { id: 8 });

    assert.equal(result.reconciled, true);
    assert.equal(result.ledger.netAmountPaise, "7500");
    assert.deepEqual(result.discrepancies, {
      amount: false,
      currency: false,
      status: false,
      refunds: false,
    });
    assert.equal(statements.length, 2);
    assert.equal(audits[0].action, "payment.reconciled");
  } finally {
    global.fetch = previousFetch;
  }
});

test("refund reconciliation updates an ambiguous request only after finding a matching provider receipt", async () => {
  const previousFetch = global.fetch;
  const audits = [];
  const refund = {
    id: 21,
    paymentSource: "candidate",
    paymentReference: "pay_1",
    amountPaise: 2500,
    status: "processing",
    providerRefundId: null,
    providerReceipt: "esllp_refund_21",
    processingError: "Provider outcome unknown.",
    processedAt: null,
  };
  const repository = {
    findOne: async () => refund,
    save: async (value) => value,
  };
  const service = new CommercialControlsService(
    {},
    { findOneBy: async () => refund },
    {},
    {},
    {},
    { record: async (event) => audits.push(event) },
    {
      transaction: async (callback) =>
        callback({ getRepository: () => repository }),
    },
    {
      credentials: async () => ({
        keyId: "rzp_test_key",
        apiSecret: "secret",
      }),
    },
  );
  global.fetch = async (url) => {
    assert.match(url, /payments\/pay_1\/refunds$/);
    return new Response(JSON.stringify({
      items: [{
        id: "rfnd_21",
        payment_id: "pay_1",
        amount: 2500,
        receipt: "esllp_refund_21",
        status: "processed",
      }],
    }), { status: 200 });
  };

  try {
    const result = await service.reconcileRefund(refund.id, { id: 9 });
    assert.equal(result.found, true);
    assert.equal(result.refund.status, "processed");
    assert.equal(result.refund.providerRefundId, "rfnd_21");
    assert.ok(result.refund.processedAt instanceof Date);
    assert.equal(audits[0].action, "payment.refund_reconciled");
  } finally {
    global.fetch = previousFetch;
  }
});
