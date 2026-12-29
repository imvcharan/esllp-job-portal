const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  ConflictException,
} = require("@nestjs/common");
const {
  EmployerCommercialService,
} = require("../dist/employers/employer-commercial.service.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");
const {
  EmployerCommercialOrder,
} = require("../dist/payments/employer-commercial-order.entity.js");
const { Job } = require("../dist/jobs/job.entity.js");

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

test("paid-posting checkout counts only unexpired plan-funded active jobs", async () => {
  const conditions = [];
  const builder = {
    where: (condition) => {
      conditions.push(condition);
      return builder;
    },
    andWhere: (condition) => {
      conditions.push(condition);
      return builder;
    },
    getCount: async () => 0,
  };
  const service = Object.create(EmployerCommercialService.prototype);
  service.context = async () => ({
    organization: { id: 12, planKey: "free", subscriptionStatus: "free" },
    membership: { role: "billing" },
  });
  service.requireBillingRole = () => undefined;
  service.jobs = {
    findOneBy: async () => ({
      id: 7,
      organizationId: 12,
      moderationStatus: "approved",
      isActive: false,
      paidPostingOrderId: null,
      title: "Engineer",
      location: "Remote",
      description: "A detailed job description. ".repeat(5),
      applicationDeadline: null,
    }),
    createQueryBuilder: () => builder,
  };
  service.razorpayConfiguration = {
    billingPolicy: async () => ({ pastDueGraceDays: 0 }),
    employerPlans: async () => ({}),
  };

  await assert.rejects(
    service.createJobPostingCheckout({ id: 1 }, 7),
    ConflictException,
  );
  assert.ok(conditions.some((condition) => condition.includes("paidPostingOrderId")));
  assert.ok(conditions.some((condition) => condition.includes("applicationDeadline")));
});

test("featured checkout rejects promotion windows extending past the job deadline", async () => {
  const service = Object.create(EmployerCommercialService.prototype);
  service.context = async () => ({
    organization: { id: 12 },
    membership: { role: "billing" },
  });
  service.requireBillingRole = () => undefined;
  const deadline = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  service.jobs = {
    findOneBy: async () => ({
      id: 7,
      organizationId: 12,
      moderationStatus: "approved",
      isActive: true,
      applicationDeadline: deadline,
    }),
  };
  service.createCheckout = async () => {
    throw new Error("Checkout must not start for an invalid campaign window.");
  };
  const endsAt = new Date(`${deadline}T23:59:59.999+05:30`);
  endsAt.setTime(endsAt.getTime() + 1);

  await assert.rejects(
    service.createFeaturedCheckout(
      {
        jobId: 7,
        placementType: "homepage",
        startsAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        endsAt: endsAt.toISOString(),
      },
      { id: 1 },
    ),
    BadRequestException,
  );
});

test("featured checkout refuses a promotion window reserved by a pending order", async () => {
  const queries = [];
  const orderQuery = {
    where: () => orderQuery,
    andWhere: () => orderQuery,
    orderBy: () => orderQuery,
    getOne: async () => null,
  };
  const manager = {
    getRepository: (entity) => {
      if (entity === EmployerOrganization)
        return { findOne: async () => ({ id: 12 }) };
      if (entity === Job)
        return {
          findOne: async () => ({
            id: 7,
            organizationId: 12,
            isActive: true,
            moderationStatus: "approved",
            applicationDeadline: null,
          }),
        };
      if (entity === EmployerCommercialOrder)
        return { createQueryBuilder: () => orderQuery };
      throw new Error("Unexpected repository");
    },
    query: async (sql, parameters) => {
      queries.push({ sql, parameters });
      return [{ id: 72 }];
    },
  };
  const service = Object.create(EmployerCommercialService.prototype);
  service.razorpayConfiguration = {
    credentials: async () => ({
      enabled: true,
      keyId: "key",
      apiSecret: "secret",
      webhookSecret: "webhook",
    }),
  };
  service.products = {
    findOneBy: async () => ({
      key: "featured-homepage-day",
      name: "Homepage feature",
      amountPaise: 10000,
    }),
  };
  service.dataSource = {
    transaction: async (callback) => callback(manager),
  };
  service.providerRequest = async () => {
    throw new Error("A conflicting campaign must not create provider checkout.");
  };

  await assert.rejects(
    service.createCheckout(
      { id: 1 },
      {
        organization: { id: 12 },
        membership: { role: "billing" },
      },
      "featured-homepage-day",
      2,
      {
        jobId: 7,
        placementType: "homepage",
        startsAt: new Date("2027-01-10T00:00:00.000Z"),
        endsAt: new Date("2027-01-12T00:00:00.000Z"),
      },
    ),
    ConflictException,
  );

  assert.equal(queries.length, 1);
  assert.match(queries[0].sql, /employer_commercial_orders/);
});
