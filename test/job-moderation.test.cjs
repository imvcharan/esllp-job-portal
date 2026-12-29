const assert = require("node:assert/strict");
const { test } = require("node:test");
const { BadRequestException } = require("@nestjs/common");
const { JobsService } = require("../dist/jobs/jobs.service.js");
const { Job } = require("../dist/jobs/job.entity.js");
const { JobRevision } = require("../dist/jobs/job-revision.entity.js");
const {
  UserNotification,
} = require("../dist/employers/user-notification.entity.js");
const {
  FeaturedJobPlacement,
} = require("../dist/employers/featured-job-placement.entity.js");

function createService(job, recipients = [], featuredPlacements = []) {
  const audits = [];
  const revisions = [];
  const notifications = [];
  const service = Object.create(JobsService.prototype);
  const repository = {
    findOneBy: async () => job,
    findOne: async () => job,
    save: async (value) => value,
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
    save: async (value) => {
      notifications.push(...(Array.isArray(value) ? value : [value]));
      return value;
    },
  };
  const transactionManager = {
    getRepository: (entity) => {
      if (entity === Job) return repository;
      if (entity === JobRevision) return revisionRepository;
      if (entity === UserNotification) return notificationRepository;
      if (entity === FeaturedJobPlacement)
        return {
          find: async () => featuredPlacements,
          save: async (value) => value,
        };
      throw new Error("Unexpected repository");
    },
    query: async (sql) =>
      sql.includes("SELECT DISTINCT recipient")
        ? recipients
        : sql.includes("RETURNING attempts")
          ? [{ attempts: 1, generation: 1 }]
          : [],
  };
  service.jobsRepository = {
    ...repository,
    manager: {
      transaction: async (callback) => callback(transactionManager),
      query: async () => [],
    },
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };
  service.notifyMatchingCandidates = async () => ({ queued: 3, failed: 0 });
  return { service, job, audits, revisions, notifications };
}

test("admin approval activates a valid job, notifies once, and records the reason", async () => {
  const { service, job, audits, revisions } = createService({
    id: 8,
    title: "Platform Engineer",
    location: "Pune",
    description: "A detailed role description ".repeat(5),
    isActive: false,
    moderationStatus: "pending_review",
    applicationDeadline: null,
  });

  const result = await service.moderate(
    8,
    "approved",
    "Employer and listing details reviewed.",
    { id: 2 },
  );

  assert.equal(job.isActive, true);
  assert.equal(job.moderationStatus, "approved");
  assert.ok(job.publishedAt instanceof Date);
  assert.deepEqual(result.notificationDelivery, { queued: 3, failed: 0 });
  assert.equal(audits[0].action, "job.moderation_approved");
  assert.equal(
    audits[0].details.reason,
    "Employer and listing details reviewed.",
  );
  assert.equal(revisions[0].action, "approved");
});

test("rejection disables a job without notifying candidates", async () => {
  const { service, job, audits, revisions } = createService({
    id: 9,
    isActive: true,
    moderationStatus: "approved",
    applicationDeadline: null,
  });

  test("pausing a job cancels active and scheduled featured placements", async () => {
    const placements = [
      { id: 31, status: "scheduled", cancellationReason: null },
      { id: 32, status: "active", cancellationReason: null },
    ];
    const { service, job, audits } = createService(
      {
        id: 13,
        isActive: true,
        moderationStatus: "approved",
        applicationDeadline: null,
      },
      [],
      placements,
    );

    await service.moderate(
      13,
      "paused",
      "Paused while the listing is reviewed.",
      { id: 2 },
    );

    assert.equal(job.isActive, false);
    assert.equal(job.moderationStatus, "paused");
    assert.ok(placements.every((placement) => placement.status === "cancelled"));
    assert.equal(
      audits.filter(
        (audit) => audit.action === "admin.featured_job_placement_cancelled",
      ).length,
      2,
    );
  });

  const result = await service.moderate(
    9,
    "rejected",
    "Listing does not meet posting requirements.",
    { id: 2 },
  );

  assert.equal(job.isActive, false);
  assert.equal(job.moderationStatus, "rejected");
  assert.equal(job.publishedAt, undefined);
  assert.equal(result.notificationDelivery, undefined);
  assert.equal(audits[0].action, "job.moderation_rejected");
  assert.equal(revisions[0].action, "rejected");
});

test("approval refuses incomplete or expired listings", async () => {
  const { service } = createService({
    id: 10,
    title: "Engineer",
    location: "Pune",
    description: "Short",
    isActive: false,
    moderationStatus: "pending_review",
    applicationDeadline: null,
  });

  await assert.rejects(
    service.moderate(10, "approved", "Reviewed this listing.", { id: 2 }),
    BadRequestException,
  );
});

test("moderation decisions notify active job stakeholders with the review note", async () => {
  const { service, notifications } = createService(
    {
      id: 12,
      title: "Designer",
      isActive: false,
      moderationStatus: "pending_review",
      moderationNote: null,
      applicationDeadline: null,
      organizationId: 3,
      employerUserId: 7,
    },
    [{ userId: 7 }, { userId: 8 }],
  );

  await service.moderate(
    12,
    "rejected",
    "Please provide a clearer role description.",
    { id: 2 },
  );

  assert.deepEqual(notifications.map((item) => item.userId), [7, 8]);
  assert.equal(notifications[0].type, "job_moderation_decision");
  assert.match(notifications[0].message, /Please provide a clearer role description\./);
  assert.equal(notifications[0].link, "/#dashboard/jobs");
});
