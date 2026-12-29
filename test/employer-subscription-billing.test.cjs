const assert = require("node:assert/strict");
const { createHmac } = require("node:crypto");
const { test } = require("node:test");
const {
  AdminInsightsService,
} = require("../dist/admin/admin-insights.service.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");
const { EmployersService } = require("../dist/employers/employers.service.js");
const { Job } = require("../dist/jobs/job.entity.js");
const {
  FeaturedJobPlacement,
} = require("../dist/employers/featured-job-placement.entity.js");

function createWebhookService(body, options = {}) {
  const paymentInserts = [];
  const organization = {
    id: 21,
    pendingRazorpaySubscriptionId: null,
    pendingPlanKey: null,
    razorpaySubscriptionId: "sub_123",
    planKey: "starter",
    subscriptionStatus: "active",
    subscriptionCurrentPeriodEnd: null,
  };
  let eventSeen = false;
  const manager = {
    query: async (sql, parameters) => {
      if (sql.includes("INSERT INTO razorpay_webhook_events")) {
        if (eventSeen || options.duplicate) return [];
        eventSeen = true;
        return [{ event_id: parameters[0] }];
      }
      if (sql.includes("INSERT INTO employer_subscription_payments")) {
        paymentInserts.push(parameters);
        return [];
      }
      throw new Error("Unexpected SQL query");
    },
    getRepository: (entity) => {
      if (entity === EmployerOrganization)
        return {
          findOne: async () => (options.unlinked ? null : organization),
          save: async (value) => value,
        };
      if (entity === Job) return {};
      throw new Error("Unexpected repository");
    },
  };
  const service = Object.create(EmployersService.prototype);
  Object.assign(service, {
    dataSource: { transaction: (callback) => callback(manager) },
    razorpayConfiguration: {
      credentials: async () => ({ webhookSecret: "webhook-secret" }),
      employerPlans: async () => ({
        starter: {
          planId: "plan_starter",
          amountInr: 2999,
          activeJobs: 5,
          seats: 3,
          resumeCredits: 0,
        },
      }),
    },
    logger: { error: () => undefined },
    enforceJobQuota: async () => undefined,
    razorpayRequest: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        id: "sub_123",
        plan_id: "plan_starter",
        status: "active",
        current_end: 1_800_000_000,
      }),
    }),
  });
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = createHmac("sha256", "webhook-secret")
    .update(rawBody)
    .digest("hex");
  return {
    paymentInserts,
    service,
    rawBody,
    signature,
    organization,
  };
}

function chargeEvent(overrides = {}) {
  return {
    event: "subscription.charged",
    payload: {
      subscription: {
        entity: {
          id: "sub_123",
          plan_id: "plan_starter",
          current_end: 1_800_000_000,
        },
      },
      payment: {
        entity: {
          id: "pay_456",
          status: "captured",
          amount: 299900,
          currency: "INR",
          invoice_id: "inv_789",
          created_at: 1_790_000_000,
          ...overrides,
        },
      },
    },
  };
}

function createCommercialRefundService(order, refundAmount, refundedAmount) {
  const audits = [];
  const job = {
    id: order.jobId,
    organizationId: order.organizationId,
    isActive: true,
    paidPostingOrderId:
      order.productKey === "job-posting" ? order.id : null,
  };
  const placements = [
    {
      id: 33,
      jobId: order.jobId,
      status: "scheduled",
      cancellationReason: null,
    },
  ];
  const manager = {
    query: async (sql) => {
      if (sql.includes("FROM employer_subscription_payments")) return [];
      if (sql.includes("FROM employer_commercial_orders")) return [order];
      if (sql.includes("SELECT id, amount_paise AS") && sql.includes("payment_refunds"))
        return [];
      if (sql.includes("INSERT INTO payment_refunds")) return [{ id: 55 }];
      if (sql.includes("SUM(amount_paise)")) return [{ refunded: refundedAmount }];
      throw new Error(`Unexpected SQL query: ${sql}`);
    },
    getRepository: (entity) =>
      entity === Job
        ? {
            findOne: async () => job,
            findOneBy: async () => job,
            save: async (value) => value,
          }
        : {
            find: async () => placements,
            save: async (value) => value,
          },
  };
  const service = Object.create(EmployersService.prototype);
  Object.assign(service, {
    jobsService: { syncSearchIndex: async () => {} },
    auditService: { record: async (entry) => audits.push(entry) },
  });
  return {
    audits,
    job,
    placements,
    refund: {
      refund: {
        entity: {
          id: "rfnd_123",
          payment_id: "pay_commercial",
          status: "processed",
          amount: refundAmount,
        },
      },
    },
    service,
    manager,
  };
}

test("employer subscription charged webhooks persist the captured payment once", async () => {
  const fixture = createWebhookService(chargeEvent());

  const first = await fixture.service.handleRazorpayWebhook(
    fixture.rawBody,
    fixture.signature,
    "event_123",
    chargeEvent(),
  );
  const repeated = await fixture.service.handleRazorpayWebhook(
    fixture.rawBody,
    fixture.signature,
    "event_123",
    chargeEvent(),
  );

  assert.deepEqual(first, { received: true });
  assert.deepEqual(repeated, { received: true, duplicate: true });
  assert.equal(fixture.paymentInserts.length, 1);
  assert.deepEqual(fixture.paymentInserts[0].slice(0, 7), [
    21,
    "sub_123",
    "pay_456",
    "inv_789",
    "starter",
    "299900",
    "INR",
  ]);
  assert.equal(
    fixture.paymentInserts[0][7].toISOString(),
    new Date(1_790_000_000 * 1000).toISOString(),
  );
});

test("fully refunded paid postings revoke and unpublish the add-on job", async () => {
  const fixture = createCommercialRefundService(
    {
      id: 17,
      organizationId: 21,
      productKey: "job-posting",
      jobId: 9,
      amountPaise: 5000,
    },
    5000,
    5000,
  );

  const result = await fixture.service.processEmployerRefund(
    fixture.manager,
    fixture.refund,
  );

  assert.equal(result.fullyRefunded, true);
  assert.equal(fixture.job.isActive, false);
  assert.equal(fixture.job.paidPostingOrderId, null);
  assert.ok(
    fixture.audits.some(
      (audit) => audit.action === "payment.commercial_entitlement_revoked",
    ),
  );
});

test("partial commercial refunds preserve the paid posting entitlement", async () => {
  const fixture = createCommercialRefundService(
    {
      id: 18,
      organizationId: 21,
      productKey: "job-posting",
      jobId: 9,
      amountPaise: 5000,
    },
    2500,
    2500,
  );

  const result = await fixture.service.processEmployerRefund(
    fixture.manager,
    fixture.refund,
  );

  assert.equal(result.fullyRefunded, false);
  assert.equal(fixture.job.isActive, true);
  assert.equal(fixture.job.paidPostingOrderId, 18);
});

test("fully refunded featured orders cancel their booked placements", async () => {
  const fixture = createCommercialRefundService(
    {
      id: 19,
      organizationId: 21,
      productKey: "featured-homepage-day",
      jobId: 9,
      amountPaise: 5000,
    },
    5000,
    5000,
  );

  const result = await fixture.service.processEmployerRefund(
    fixture.manager,
    fixture.refund,
  );

  assert.equal(result.fullyRefunded, true);
  assert.equal(fixture.placements[0].status, "cancelled");
  assert.equal(
    fixture.placements[0].cancellationReason,
    "Commercial order fully refunded.",
  );
});

test("employer subscription charges reject malformed or unlinked payments", async () => {
  const malformed = createWebhookService(chargeEvent({ status: "authorized" }));
  await assert.rejects(
    malformed.service.handleRazorpayWebhook(
      malformed.rawBody,
      malformed.signature,
      "event_bad",
      chargeEvent({ status: "authorized" }),
    ),
    (error) => error.getStatus() === 400,
  );
  assert.equal(malformed.paymentInserts.length, 0);

  const unlinked = createWebhookService(chargeEvent(), { unlinked: true });
  await assert.rejects(
    unlinked.service.handleRazorpayWebhook(
      unlinked.rawBody,
      unlinked.signature,
      "event_unlinked",
      chargeEvent(),
    ),
    (error) => error.getStatus() === 503,
  );
  assert.equal(unlinked.paymentInserts.length, 0);
});

test("subscription charges validate against saved entitlements after catalog changes", async () => {
  const fixture = createWebhookService(chargeEvent());
  fixture.organization.subscriptionPlanSnapshot = {
    activeJobs: 5,
    seats: 3,
    resumeCredits: 0,
    amountInr: 2999,
    currency: "INR",
    razorpayPlanId: "plan_starter_legacy",
  };
  fixture.service.razorpayConfiguration.employerPlans = async () => ({
    starter: {
      planId: "plan_starter_current",
      amountInr: 3999,
      activeJobs: 8,
      seats: 5,
      resumeCredits: 10,
    },
  });
  fixture.service.razorpayRequest = async () => ({});
  fixture.service.readProviderResponse = async () => ({
    id: "sub_123",
    plan_id: "plan_starter_legacy",
    status: "active",
    current_end: 1_800_000_000,
  });

  await fixture.service.handleRazorpayWebhook(
    fixture.rawBody,
    fixture.signature,
    "event_legacy_plan",
    chargeEvent(),
  );

  assert.equal(fixture.paymentInserts.length, 1);
  assert.equal(fixture.paymentInserts[0][4], "starter");
  assert.equal(fixture.organization.subscriptionPlanSnapshot.amountInr, 2999);
});

test("subscription reconciliation preserves saved plan limits and rotates the batch cursor", async () => {
  const snapshot = {
    activeJobs: 5,
    seats: 3,
    resumeCredits: 0,
    amountInr: 2999,
    currency: "INR",
    razorpayPlanId: "plan_starter_legacy",
  };
  const organization = {
    id: 21,
    planKey: "starter",
    subscriptionStatus: "active",
    razorpaySubscriptionId: "sub_123",
    pendingRazorpaySubscriptionId: null,
    pendingPlanKey: null,
    subscriptionCurrentPeriodEnd: null,
    pastDueStartedAt: null,
    subscriptionPlanSnapshot: snapshot,
  };
  const queryConditions = [];
  const queryBuilder = {
    where: (condition) => {
      queryConditions.push(condition);
      return queryBuilder;
    },
    andWhere: (condition) => {
      queryConditions.push(condition);
      return queryBuilder;
    },
    orderBy: (condition, direction, nulls) => {
      queryConditions.push(`${condition} ${direction} ${nulls || ""}`);
      return queryBuilder;
    },
    addOrderBy: (condition) => {
      queryConditions.push(condition);
      return queryBuilder;
    },
    take: () => queryBuilder,
    getMany: async () => [organization],
  };
  const updates = [];
  const organizationRepository = {
    createQueryBuilder: () => queryBuilder,
    update: async (id, values) => updates.push({ id, values }),
  };
  const savedOrganizationRepository = {
    findOne: async () => organization,
    save: async (value) => value,
  };
  const service = Object.create(EmployersService.prototype);
  service.organizations = organizationRepository;
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganization
            ? savedOrganizationRepository
            : {},
      }),
  };
  service.razorpayConfiguration = {
    employerPlans: async () => ({
      starter: {
        planId: "plan_starter_current",
        amountInr: 3999,
        activeJobs: 8,
        seats: 5,
        resumeCredits: 10,
      },
    }),
  };
  service.razorpayRequest = async () => ({});
  service.readProviderResponse = async () => ({
    id: "sub_123",
    plan_id: "plan_starter_legacy",
    status: "active",
    current_end: 1_800_000_000,
  });
  service.enforceJobQuota = async () => undefined;
  service.logger = { error: () => undefined };

  const result = await service.reconcileSubscriptions();

  assert.equal(result.checked, 1);
  assert.equal(organization.subscriptionPlanSnapshot, snapshot);
  assert.ok(
    queryConditions.some((condition) =>
      condition.includes("subscriptionReconciledAt"),
    ),
  );
  assert.ok(updates.some((item) => item.id === organization.id));
});

test("subscription reconciliation preserves the active plan when a pending upgrade is cancelled", async () => {
  const organization = {
    id: 22,
    planKey: "starter",
    subscriptionStatus: "active",
    razorpaySubscriptionId: "sub_starter",
    pendingRazorpaySubscriptionId: "sub_growth",
    pendingPlanKey: "growth",
    subscriptionCurrentPeriodEnd: null,
    pastDueStartedAt: null,
    subscriptionPlanSnapshot: {
      activeJobs: 5,
      seats: 3,
      resumeCredits: 0,
      amountInr: 2999,
      currency: "INR",
      razorpayPlanId: "plan_starter",
    },
  };
  const queryBuilder = {
    where: () => queryBuilder,
    andWhere: () => queryBuilder,
    orderBy: () => queryBuilder,
    addOrderBy: () => queryBuilder,
    take: () => queryBuilder,
    getMany: async () => [organization],
  };
  const organizationRepository = {
    createQueryBuilder: () => queryBuilder,
    update: async () => undefined,
  };
  const savedOrganizationRepository = {
    findOne: async () => organization,
    save: async (value) => value,
  };
  const service = Object.create(EmployersService.prototype);
  service.organizations = organizationRepository;
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganization
            ? savedOrganizationRepository
            : {},
      }),
  };
  service.razorpayRequest = async () => ({});
  service.readProviderResponse = async () => ({
    id: "sub_growth",
    plan_id: "plan_growth",
    status: "cancelled",
  });
  service.razorpayConfiguration = {
    employerPlans: async () => ({
      growth: {
        planId: "plan_growth",
        amountInr: 4999,
        activeJobs: 10,
        seats: 5,
        resumeCredits: 25,
      },
    }),
  };
  service.enforceJobQuota = async () => undefined;
  service.logger = { error: () => undefined };

  await service.reconcileSubscriptions();

  assert.equal(organization.planKey, "starter");
  assert.equal(organization.subscriptionStatus, "active");
  assert.equal(organization.razorpaySubscriptionId, "sub_starter");
  assert.equal(organization.pendingRazorpaySubscriptionId, null);
  assert.equal(organization.pendingPlanKey, null);
});

test("employer revenue analytics returns captured totals grouped by currency", async () => {
  const calls = [];
  const results = [
    [
      {
        currency: "INR",
        paidOrders: "2",
        grossAmount: "5998.00",
        refundedAmount: "100.00",
        netAmount: "5898.00",
      },
    ],
    [
      {
        currency: "INR",
        month: "2026-11",
        paidOrders: "2",
        grossAmount: "5998.00",
        refundedAmount: "100.00",
        netAmount: "5898.00",
      },
    ],
    [
      {
        planKey: "starter",
        currency: "INR",
        paidOrders: "2",
        grossAmount: "5998.00",
        refundedAmount: "100.00",
        netAmount: "5898.00",
      },
    ],
  ];
  const service = Object.create(AdminInsightsService.prototype);
  service.employerPayments = {
    createQueryBuilder: () => {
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
        addOrderBy: (...args) => {
          calls.push(["addOrderBy", ...args]);
          return query;
        },
        getRawMany: async () => results.shift(),
      };
      return query;
    },
  };

  const revenue = await service.employerSubscriptionRevenue();

  assert.equal(revenue.scope, "employer_subscription_charges");
  assert.deepEqual(revenue.totalsByCurrency, [
    {
      currency: "INR",
      paidOrders: "2",
      grossAmount: "5998.00",
      refundedAmount: "100.00",
      netAmount: "5898.00",
    },
  ]);
  assert.deepEqual(revenue.monthly, [
    {
      currency: "INR",
      month: "2026-11",
      paidOrders: "2",
      grossAmount: "5998.00",
      refundedAmount: "100.00",
      netAmount: "5898.00",
    },
  ]);
  assert.deepEqual(revenue.byPlan, [
    {
      planKey: "starter",
      currency: "INR",
      paidOrders: "2",
      grossAmount: "5998.00",
      refundedAmount: "100.00",
      netAmount: "5898.00",
    },
  ]);
  assert.ok(
    calls.some(([, expression]) =>
      String(expression).includes("INTERVAL '11 months'"),
    ),
  );
});
