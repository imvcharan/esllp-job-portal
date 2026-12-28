const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  EmployerCommercialService,
} = require("../dist/employers/employer-commercial.service.js");

test("captured commercial order fulfillment is idempotent on payment retries", async () => {
  const order = {
    id: 41,
    organizationId: 12,
    requesterUserId: 3,
    productKey: "job-posting",
    productName: "One-time job posting",
    amountPaise: 250000,
    currency: "INR",
    paymentStatus: "pending",
    status: "open",
    fulfillmentNote: null,
    jobId: 7,
    placementType: null,
    startsAt: null,
    endsAt: null,
    razorpayPaymentId: null,
    invoiceId: null,
    paidAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date(),
  };
  const repository = {
    findOne: async () => order,
    save: async (value) => {
      value.updatedAt = new Date();
      return value;
    },
  };
  const service = Object.create(EmployerCommercialService.prototype);
  service.dataSource = {
    transaction: async (callback) =>
      callback({ getRepository: () => repository }),
  };
  service.orders = { save: async (value) => value };
  const auditEvents = [];
  service.audit = { record: async (event) => auditEvents.push(event.action) };
  let fulfillmentCount = 0;
  service.fulfill = async (claimedOrder) => {
    assert.equal(claimedOrder.status, "fulfilling");
    fulfillmentCount += 1;
    return null;
  };

  const first = await service.captureOrder(order, "pay_commercial_41", "inv_41");
  const replay = await service.captureOrder(order, "pay_commercial_41", "inv_41");

  assert.equal(first.status, "completed");
  assert.equal(replay.status, "completed");
  assert.equal(fulfillmentCount, 1);
  assert.equal(order.paymentStatus, "paid");
  assert.equal(order.invoiceId, "inv_41");
  assert.equal(
    auditEvents.filter((action) => action === "employer.commercial_payment_captured").length,
    1,
  );
});
