const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  ConflictException,
} = require("@nestjs/common");
const { JobsService } = require("../dist/jobs/jobs.service.js");
const { Job } = require("../dist/jobs/job.entity.js");
const { JobRevision } = require("../dist/jobs/job-revision.entity.js");
const {
  UserNotification,
} = require("../dist/employers/user-notification.entity.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");
const {
  FeaturedJobPlacement,
} = require("../dist/employers/featured-job-placement.entity.js");

function createEmployerJobUpdateService(
  job,
  jobApprovalRequired = true,
  featuredPlacements = [],
) {
  const audits = [];
  const revisions = [];
  const alertEnqueues = [];
  const service = Object.create(
    require("../dist/employers/employers.service.js").EmployersService
      .prototype,
  );
  const organization = { id: 12, name: "Example Corp" };
  service.getContext = async () => ({
    organization,
    membership: { role: "recruiter" },
  });
  service.requireRole = () => {};
  service.platformConfiguration = {
    get: async () => ({ jobApprovalRequired }),
    assertTaxonomyValue: async () => {},
  };
  service.validateSalary = () => {};
  service.jobsService = {
    syncSearchIndex: async () => {},
    recordJobRevision: async (...args) => revisions.push(args),
    enqueueJobAlertGeneration: async (...args) => alertEnqueues.push(args),
    processJobAlertAfterPublication: async () => ({
      queued: 2,
      failed: 0,
    }),
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === FeaturedJobPlacement
            ? {
                find: async () => featuredPlacements,
                save: async (value) => value,
              }
            : {
                findOne: async () => job,
                save: async (value) => value,
              },
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };
  return { service, audits, revisions, alertEnqueues };
}

test("admin moderation approves a full-quota job but holds it inactive for paid posting", async () => {
  const job = {
    id: 7,
    title: "Engineer",
    location: "Remote",
    description: "A detailed job description. ".repeat(5),
    isActive: false,
    organizationId: 12,
    moderationStatus: "pending_review",
    applicationDeadline: null,
  };
  const service = Object.create(JobsService.prototype);
  const saved = [];
  const revisions = [];
  const jobRepository = {
    findOneBy: async () => job,
    findOne: async () => job,
    save: async (value) => {
      saved.push(value);
      return value;
    },
  };
  const organizationRepository = {
    findOne: async () => ({
      id: 12,
      planKey: "free",
      subscriptionStatus: "inactive",
      subscriptionCurrentPeriodEnd: null,
      subscriptionPlanSnapshot: null,
    }),
  };
  const revisionRepository = {
    findOne: async () => null,
    create: (value) => value,
    save: async (value) => {
      revisions.push(value);
      return value;
    },
  };
  const notificationRepository = {
    create: (value) => value,
    save: async (value) => value,
  };
  const auditService = { record: async () => undefined };
  service.jobsRepository = {
    manager: {
      transaction: async (callback) =>
        callback({
          getRepository: (entity) => {
            if (entity === EmployerOrganization) return organizationRepository;
            if (entity === Job) return jobRepository;
            if (entity === JobRevision) return revisionRepository;
            if (entity === UserNotification) return notificationRepository;
            throw new Error("Unexpected repository");
          },
          query: async (sql) =>
            sql.includes("SELECT COUNT") ? [{ active: 1 }] : [],
        }),
    },
  };
  service.razorpayConfiguration = {
    billingPolicy: async () => ({ pastDueGraceDays: 0 }),
    employerPlans: async () => ({}),
  };
  service.auditService = auditService;
  service.invalidatePublicJobCache = async () => undefined;

  const result = await service.moderate(
    7,
    "approved",
    "Reviewed.",
    { id: 1 },
  );
  assert.equal(result.moderationStatus, "approved");
  assert.equal(job.isActive, false);
  assert.equal(result.requiresPostingPurchase, true);
  assert.deepEqual(saved, [job]);
  assert.equal(revisions[0].action, "approved");
});

test("admin moderation republishes a job with an existing paid posting entitlement", async () => {
  const job = {
    id: 8,
    title: "Engineer",
    location: "Remote",
    description: "A detailed job description. ".repeat(5),
    isActive: false,
    organizationId: 12,
    paidPostingOrderId: 99,
    moderationStatus: "approved",
    applicationDeadline: null,
  };
  const service = Object.create(JobsService.prototype);
  const jobRepository = {
    findOneBy: async () => job,
    findOne: async () => job,
    save: async (value) => value,
  };
  const revisions = [];
  const manager = {
    getRepository: (entity) => {
      if (entity === EmployerOrganization) return {
        findOne: async () => ({
          id: 12,
          planKey: "free",
          subscriptionStatus: "free",
          subscriptionPlanSnapshot: null,
        }),
      };
      if (entity === Job) return jobRepository;
      if (entity === JobRevision) return {
        findOne: async () => null,
        create: (value) => value,
        save: async (value) => {
          revisions.push(value);
          return value;
        },
      };
      if (entity === UserNotification) return {
        create: (value) => value,
        save: async (value) => value,
      };
      throw new Error("Unexpected repository");
    },
    query: async () => [],
  };
  service.jobsRepository = {
    manager: { transaction: async (callback) => callback(manager) },
  };
  service.razorpayConfiguration = {
    billingPolicy: async () => ({ pastDueGraceDays: 0 }),
    employerPlans: async () => ({}),
  };
  service.auditService = { record: async () => undefined };
  service.invalidatePublicJobCache = async () => undefined;
  service.notifyJobStakeholders = async () => undefined;
  service.syncSearchIndex = async () => undefined;
  service.processJobAlertAfterPublication = async () => ({ queued: 0, failed: 0 });

  const result = await service.moderate(8, "approved", "Reviewed.", { id: 1 });

  assert.equal(result.isActive, true);
  assert.equal(result.requiresPostingPurchase, false);
  assert.equal(revisions[0].action, "approved");
});

test("admin quota helper counts active company jobs against the same paid-plan limits", async () => {
  const service = Object.create(JobsService.prototype);
  const quotaConditions = [];
  service.razorpayConfiguration = {
    billingPolicy: async () => ({ pastDueGraceDays: 0 }),
    employerPlans: async () => ({
      growth: { activeJobs: 3, seats: 4, resumeCredits: 5 },
    }),
  };
  const countBuilder = {
    where: (condition) => {
      quotaConditions.push(condition);
      return countBuilder;
    },
    andWhere: (condition) => {
      quotaConditions.push(condition);
      return countBuilder;
    },
    getCount: async () => 3,
  };
  const manager = {
    getRepository: (entity) =>
      entity === EmployerOrganization
        ? {
            findOne: async () => ({
              id: 12,
              planKey: "growth",
              subscriptionStatus: "active",
              subscriptionPlanSnapshot: null,
            }),
          }
        : { createQueryBuilder: () => countBuilder },
  };

  await assert.rejects(
    service.assertOrganizationJobQuota(manager, 12),
    ConflictException,
  );
  assert.ok(quotaConditions.some((condition) => condition.includes("applicationDeadline")));
  assert.ok(quotaConditions.some((condition) => condition.includes("paidPostingOrderId")));
});

test("deadline expiry deactivates jobs and schedules search-index updates", async () => {
  const statements = [];
  const indexed = [];
  const expiryNotifications = [];
  const service = Object.create(JobsService.prototype);
  const expiredJob = {
    id: 11,
    title: "Expired job",
    applicationDeadline: "2026-01-01",
    organizationId: null,
    employerUserId: null,
  };
  const expiredRevisions = [];
  const expiryAudits = [];
  const revisionRepository = {
    findOne: async () => null,
    create: (value) => value,
    save: async (value) => {
      expiredRevisions.push(value);
      return value;
    },
  };
  const notificationRepository = {
    create: (value) => value,
    save: async (value) => {
      expiryNotifications.push(...(Array.isArray(value) ? value : [value]));
      return value;
    },
  };
  service.auditService = {
    record: async (entry) => expiryAudits.push(entry),
  };
  service.jobsRepository = {
    manager: {
      transaction: async (callback) =>
        callback({
          getRepository: (entity) => {
            if (entity === Job) return { findOneBy: async () => expiredJob };
            if (entity === JobRevision) return revisionRepository;
            if (entity === UserNotification) return notificationRepository;
            throw new Error("Unexpected repository");
          },
          query: async (sql) => {
            statements.push(sql);
            if (sql.includes("WITH due_jobs")) return [{ id: 11 }];
            if (sql.includes("SELECT DISTINCT recipient"))
              return [{ userId: 5 }];
            return [];
          },
        }),
    },
  };
  service.search = {
    enqueueJob: async (id) => indexed.push(id),
  };
  service.cache = null;
  service.publicJobCacheGeneration = 0;

  assert.equal(await service.expireDueJobs(10), 1);
  assert.deepEqual(indexed, [11]);
  assert.match(statements[0], /application_deadline/);
  assert.match(statements[0], /Asia\/Kolkata/);
  assert.match(statements[0], /SKIP LOCKED/);
  assert.match(statements[0], /moderation_status = 'expired'/);
  assert.ok(statements.some((sql) => sql.includes("featured_job_placements")));
  assert.equal(expiredRevisions[0].action, "expired");
  assert.equal(expiryAudits[0].action, "job.expired");
  assert.equal(expiryNotifications[0].type, "job_expired");
  assert.equal(expiryNotifications[0].userId, 5);
});

test("post-publication alert failures are logged and returned without undoing publication", async () => {
  const service = Object.create(JobsService.prototype);
  const logged = [];
  service.processJobAlert = async () => {
    throw new Error("email provider unavailable");
  };
  service.logger = {
    error: (...args) => logged.push(args),
  };

  const result = await service.processJobAlertAfterPublication(42);

  assert.deepEqual(result, {
    queued: 0,
    failed: 1,
    processingError: true,
  });
  assert.match(logged[0][0], /Job 42 was published/);
  assert.match(logged[0][1], /email provider unavailable/);
});

test("restarting completed job alerts increments the publication generation", async () => {
  let call;
  const service = Object.create(JobsService.prototype);
  await service.enqueueJobAlertGeneration(42, {
    query: async (...args) => {
      call = args;
    },
  }, true);

  assert.match(call[0], /generation = job_alert_generation_outbox\.generation \+ 1/);
  assert.match(call[0], /status IN \('completed', 'failed'\)/);
  assert.deepEqual(call[1], [42, true]);
});

test("admin expiry filtering includes jobs already closed by the expiry worker", async () => {
  const conditions = [];
  const queryBuilder = {
    orderBy: () => queryBuilder,
    addOrderBy: () => queryBuilder,
    skip: () => queryBuilder,
    take: () => queryBuilder,
    andWhere: (condition) => {
      conditions.push(condition);
      return queryBuilder;
    },
    getManyAndCount: async () => [[], 0],
  };
  const service = Object.create(JobsService.prototype);
  service.jobsRepository = {
    createQueryBuilder: () => queryBuilder,
  };

  await service.findAllForAdministration(1, 25, { status: "expired" });

  assert.ok(
    conditions.some((condition) => condition.includes("moderationStatus = 'expired'")),
  );
  assert.ok(
    conditions.some((condition) => condition.includes("applicationDeadline <")),
  );
  assert.ok(!conditions.some((condition) => condition.includes("isActive = true")));
});

test("admin job edits lock and reload the current row before saving", async () => {
  const job = {
    id: 15,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    category: null,
    industry: null,
    skills: [],
    preferredSkills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: null,
    numberOfOpenings: 1,
    experience: null,
    description: "A detailed job description. ".repeat(5),
    applicationQuestions: [],
    requiredDocuments: [],
    isActive: false,
    moderationStatus: "draft",
    moderationNote: null,
    employerUserId: null,
    organizationId: null,
  };
  let lockedLookup;
  const revisions = [];
  const service = Object.create(JobsService.prototype);
  const jobs = {
    findOneBy: async () => job,
    findOne: async (options) => {
      lockedLookup = options;
      return job;
    },
    save: async (value) => value,
  };
  const revisionsRepository = {
    findOne: async () => null,
    create: (value) => value,
    save: async (value) => revisions.push(value),
  };
  service.jobsRepository = {
    manager: {
      transaction: async (callback) =>
        callback({
          getRepository: (entity) =>
            entity === Job ? jobs : revisionsRepository,
        }),
    },
  };
  service.auditService = { record: async () => undefined };
  service.platformConfiguration = { assertTaxonomyValue: async () => undefined };
  service.invalidatePublicJobCache = async () => undefined;
  service.publicJobCacheGeneration = 0;
  service.cache = null;

  await service.update(15, { title: "Senior Engineer" }, { id: 2 });

  assert.deepEqual(lockedLookup.lock, { mode: "pessimistic_write" });
  assert.equal(job.title, "Senior Engineer");
  assert.equal(revisions[0].action, "updated");
});

test("material employer edits pause published jobs for moderation", async () => {
  const job = {
    id: 9,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    category: null,
    industry: null,
    skills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: null,
    numberOfOpenings: 1,
    experience: null,
    description: "A detailed job description. ".repeat(5),
    applicationQuestions: [],
    requiredDocuments: [],
    isActive: true,
    moderationStatus: "approved",
    moderationNote: null,
  };
  const audits = [];
  const service = Object.create(
    require("../dist/employers/employers.service.js").EmployersService
      .prototype,
  );
  service.getContext = async () => ({
    organization: { id: 12, name: "Example Corp" },
    membership: { role: "recruiter" },
  });
  service.requireRole = () => {};
  service.platformConfiguration = {
    get: async () => ({ jobApprovalRequired: true }),
    assertTaxonomyValue: async () => {},
  };
  service.validateSalary = () => {};
  let lockedJobLookup;
  service.jobsService = {
    syncSearchIndex: async () => {},
    recordJobRevision: async () => undefined,
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: () => ({
          findOne: async (options) => {
            lockedJobLookup = options;
            return job;
          },
          save: async (value) => value,
        }),
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };

  const result = await service.updateJob(
    { id: 7 },
    9,
    { title: "Senior Engineer" },
    12,
  );

  assert.equal(result.isActive, false);
  assert.equal(result.moderationStatus, "pending_review");
  assert.equal(result.reviewRequired, true);
  assert.equal(audits[0].action, "employer.job_updated");
  assert.deepEqual(lockedJobLookup.lock, { mode: "pessimistic_write" });
});

test("unchanged application settings do not send an active job back to review", async () => {
  const job = {
    id: 18,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    category: null,
    industry: null,
    skills: [],
    preferredSkills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: null,
    numberOfOpenings: 1,
    experience: null,
    description: "A detailed job description. ".repeat(5),
    applicationQuestions: [],
    requiredDocuments: [],
    isActive: true,
    moderationStatus: "approved",
  };
  const { service } = createEmployerJobUpdateService(job);

  const result = await service.updateJob(
    { id: 7 },
    job.id,
    { applicationQuestions: [], requiredDocuments: [] },
    12,
  );

  assert.equal(result.isActive, true);
  assert.equal(result.reviewRequired, false);
});

test("substantive edits to approved inactive jobs require a fresh review", async () => {
  const job = {
    id: 19,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    category: null,
    industry: null,
    skills: [],
    preferredSkills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: null,
    numberOfOpenings: 1,
    experience: null,
    description: "A detailed job description. ".repeat(5),
    applicationQuestions: [],
    requiredDocuments: [],
    isActive: false,
    moderationStatus: "approved",
  };
  const { service } = createEmployerJobUpdateService(job);

  const result = await service.updateJob(
    { id: 7 },
    job.id,
    { title: "Senior Engineer" },
    12,
  );

  assert.equal(result.isActive, false);
  assert.equal(result.moderationStatus, "pending_review");
  assert.equal(result.reviewRequired, true);
});

test("updating an overdue active job's deadline renews it and starts a new alert cycle", async () => {
  const job = {
    id: 20,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    category: null,
    industry: null,
    skills: [],
    preferredSkills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: "2000-01-01",
    numberOfOpenings: 1,
    experience: null,
    description: "A detailed job description. ".repeat(5),
    applicationQuestions: [],
    requiredDocuments: [],
    isActive: true,
    moderationStatus: "approved",
    publishedAt: new Date("2000-01-01T00:00:00Z"),
  };
  const { service, alertEnqueues, revisions } =
    createEmployerJobUpdateService(job, false);

  const result = await service.updateJob(
    { id: 7 },
    job.id,
    { applicationDeadline: "2999-12-31" },
    12,
  );

  assert.equal(result.renewed, true);
  assert.equal(result.isActive, true);
  assert.ok(result.publishedAt instanceof Date);
  assert.equal(result.alertResult.queued, 2);
  assert.equal(alertEnqueues[0][2], true);
  assert.equal(revisions[0][3], "renewed");
});

test("employer edits reject newly changed deadlines in the past", async () => {
  const job = {
    id: 21,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    isActive: true,
    moderationStatus: "approved",
    applicationDeadline: null,
  };
  const { service } = createEmployerJobUpdateService(job);

  await assert.rejects(
    service.updateJob(
      { id: 7 },
      job.id,
      { applicationDeadline: "2000-01-01" },
      12,
    ),
    BadRequestException,
  );
});

test("shortening a job deadline cancels only placements extending beyond it", async () => {
  const job = {
    id: 22,
    title: "Engineer",
    company: "Example Corp",
    location: "Remote",
    isActive: true,
    moderationStatus: "approved",
    applicationDeadline: "2999-12-31",
  };
  const featuredPlacements = [
    {
      id: 31,
      jobId: job.id,
      endsAt: new Date("2999-01-04T00:00:00Z"),
      status: "scheduled",
    },
    {
      id: 32,
      jobId: job.id,
      endsAt: new Date("2999-01-01T00:00:00Z"),
      status: "active",
    },
  ];
  const { service, audits } = createEmployerJobUpdateService(
    job,
    false,
    featuredPlacements,
  );

  const result = await service.updateJob(
    { id: 7 },
    job.id,
    { applicationDeadline: "2999-01-02" },
    12,
  );

  assert.equal(featuredPlacements[0].status, "cancelled");
  assert.equal(featuredPlacements[1].status, "active");
  assert.equal(result.cancelledFeaturedPlacements, 1);
  assert.ok(
    audits.some(
      (audit) =>
        audit.action === "employer.featured_job_placement_cancelled" &&
        audit.targetId === 31,
    ),
  );
});

test("closing a job cancels all active and scheduled featured placements", async () => {
  const job = {
    id: 23,
    organizationId: 12,
    isActive: true,
    moderationStatus: "approved",
    paidPostingOrderId: 42,
  };
  const featuredPlacements = [
    { id: 41, jobId: job.id, endsAt: new Date(), status: "scheduled" },
    { id: 42, jobId: job.id, endsAt: new Date(), status: "active" },
  ];
  const audits = [];
  const service = Object.create(
    require("../dist/employers/employers.service.js").EmployersService
      .prototype,
  );
  service.getContext = async () => ({
    organization: { id: 12 },
    membership: { role: "recruiter" },
  });
  service.requireRole = () => {};
  service.jobsService = {
    syncSearchIndex: async () => {},
    recordJobRevision: async () => undefined,
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === FeaturedJobPlacement
            ? {
                find: async () => featuredPlacements,
                save: async (value) => value,
              }
            : {
                findOne: async () => job,
                save: async (value) => value,
              },
      }),
  };
  service.auditService = { record: async (entry) => audits.push(entry) };

  const closed = await service.closeJob({ id: 7 }, job.id, 12);

  assert.equal(closed.isActive, false);
  assert.equal(closed.moderationStatus, "closed");
  assert.equal(closed.paidPostingOrderId, 42);
  assert.equal(closed.cancelledFeaturedPlacements, 2);
  assert.ok(featuredPlacements.every((placement) => placement.status === "cancelled"));
  assert.equal(
    audits.filter(
      (audit) => audit.action === "employer.featured_job_placement_cancelled",
    ).length,
    2,
  );
});

test("featured placement creation validates active company jobs and records placements", async () => {
  const job = {
    id: 8,
    organizationId: 12,
    isActive: true,
    applicationDeadline: null,
  };
  const organization = { id: 12, name: "Example Corp" };
  let created;
  const audits = [];
  const service = Object.create(JobsService.prototype);
  const repositories = new Map([
    [
      Job,
      {
        findOneBy: async () => job,
        findOne: async () => job,
      },
    ],
    [EmployerOrganization, { findOne: async () => organization }],
    [
      FeaturedJobPlacement,
      {
        save: async (value) => {
          created = { ...value, id: 3 };
          return created;
        },
      },
    ],
  ]);
  service.jobsRepository = {
    manager: {
      transaction: async (callback) =>
        callback({
          getRepository: (entity) => repositories.get(entity),
          query: async () => [],
        }),
    },
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };
  service.cache = null;

  const placement = await service.createFeaturedPlacement(
    {
      jobId: 8,
      placementType: "search",
      fundingType: "paid_reference",
      startsAt: "2030-01-01T10:00:00.000Z",
      endsAt: "2030-01-08T10:00:00.000Z",
      paymentReference: " pay_123 ",
    },
    { id: 2 },
  );

  assert.equal(placement.status, "scheduled");
  assert.equal(placement.organizationId, 12);
  assert.equal(placement.paymentReference, "pay_123");
  assert.equal(audits[0].action, "admin.featured_job_placement_created");
  assert.equal(created.jobId, 8);
});
