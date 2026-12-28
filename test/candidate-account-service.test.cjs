const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateAccountService,
} = require("../dist/users/candidate-account.service.js");
const {
  CandidateDeletionRequestStatus,
} = require("../dist/users/candidate-deletion-request.entity.js");

function createService(overrides = {}) {
  const audits = [];
  let deletedAccount = false;
  let savedDeletionRequest = null;
  const exportQueries = [];
  const repositories = {
    users: {
      manager: {
        query: async (sql) => {
          exportQueries.push(sql);
          if (sql.includes("FROM support_cases")) {
            return [{
              id: 21,
              subject: "Account access",
              category: "account",
              status: "resolved",
            }];
          }
          if (sql.includes("FROM support_case_messages")) {
            return [{
              caseId: 21,
              senderUserId: 2,
              senderName: "Candidate",
              body: "Please help",
            }];
          }
          if (sql.includes("FROM reports")) {
            return [{ id: 31, reason: "incorrect_job", details: "Wrong location" }];
          }
          if (sql.includes("FROM candidate_recommendation_feedback")) {
            return [{ jobId: 7, helpful: false, algorithm: "rules-v1" }];
          }
          return [];
        },
      },
      findOne: async () => ({
        id: 2,
        email: "candidate@example.test",
        displayName: "Candidate",
      }),
      find: async () => [],
      delete: async () => {
        deletedAccount = true;
      },
    },
    profiles: {
      findOneBy: async () => ({
        headline: "Engineer",
        photoPath: "private/photos/2.webp",
        resumePath: "private/resumes/2.pdf",
        resumeFileName: "resume.pdf",
        publicProfileEnabled: true,
        allowRecruiterContact: false,
        allowRecruiterResumeAccess: true,
        profileVisibility: "recruiters",
        whatsappInterviewReminders: true,
        whatsappInterviewRemindersConsentedAt: new Date("2026-01-03T00:00:00Z"),
      }),
    },
    applications: {
      find: async () => [
        {
          id: 5,
          status: "submitted",
          coverLetter: "Interested",
          applicationAnswers: [{ questionId: "q1", answer: "Yes" }],
          resumePath: "private/resumes/2.pdf",
          resumeFileName: "resume.pdf",
          profileShared: false,
          profileSnapshot: null,
          withdrawnAt: null,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          job: {
            id: 7,
            title: "Engineer",
            company: "Example",
            location: "Pune",
          },
        },
      ],
    },
    applicationStatuses: {
      find: async () => [],
    },
    offers: {
      find: async () => [
        {
          applicationId: 5,
          termsSummary: "Offer summary",
          status: "pending",
          expiresAt: new Date("2030-01-01T00:00:00Z"),
        },
      ],
    },
    messages: {
      find: async () => [
        {
          applicationId: 5,
          message: "Thank you",
          sender: { displayName: "Candidate" },
        },
      ],
    },
    savedJobs: {
      find: async () => [],
    },
    savedSearches: {
      find: async () => [],
    },
    notifications: {
      find: async () => [],
    },
    resumeVersions: {
      find: async () => [],
    },
    premiumOrders: {
      find: async () => [],
    },
    applicationDocuments: {
      find: async () => [
        {
          id: 8,
          jobId: 7,
          applicationId: 5,
          documentId: "d1",
          documentLabel: "Portfolio",
          filePath: "private/documents/portfolio.pdf",
          fileName: "portfolio.pdf",
          contentType: "application/pdf",
          createdAt: new Date("2026-01-02T00:00:00Z"),
        },
      ],
    },
    quickApplyPreferences: {
      find: async () => [
        {
          jobId: 7,
          includeResume: true,
          shareProfile: false,
          consentedAt: new Date("2026-01-02T00:00:00Z"),
          createdAt: new Date("2026-01-02T00:00:00Z"),
          updatedAt: new Date("2026-01-02T00:00:00Z"),
        },
      ],
    },
    deletionRequests: {
      find: async () => [],
      findOne: async () => null,
      create: (request) => ({ ...request }),
      save: async (request) => {
        savedDeletionRequest = Object.assign(request, { id: 13 });
        return savedDeletionRequest;
      },
    },
  };
  const deletionManager = {
    getRepository: () => repositories.deletionRequests,
  };
  repositories.deletionRequests.manager = {
    transaction: async (callback) => callback(deletionManager),
  };
  Object.assign(repositories, overrides);
  const service = new CandidateAccountService(
    repositories.users,
    repositories.profiles,
    repositories.applications,
    repositories.applicationStatuses,
    repositories.offers,
    repositories.messages,
    repositories.savedJobs,
    repositories.savedSearches,
    repositories.notifications,
    repositories.deletionRequests,
    repositories.resumeVersions,
    repositories.premiumOrders,
    repositories.applicationDocuments,
    repositories.quickApplyPreferences,
    {
      downloadForExport: async (path) => ({
        data: Buffer.from(path),
        contentType: "application/pdf",
      }),
    },
    { record: async (event) => audits.push(event) },
  );
  return {
    service,
    audits,
    repositories,
    exportQueries,
    get deletedAccount() {
      return deletedAccount;
    },
    get savedDeletionRequest() {
      return savedDeletionRequest;
    },
  };
}

test("candidate export includes their records without exposing storage object paths", async () => {
  const { service, exportQueries } = createService();
  const result = await service.exportCandidateData({ id: 2 });

  assert.equal(result.account.email, "candidate@example.test");
  assert.equal(result.profile.hasPhoto, true);
  assert.equal(result.profile.hasResume, true);
  assert.equal(result.profile.publicProfileEnabled, true);
  assert.equal(result.profile.allowRecruiterResumeAccess, true);
  assert.equal(result.profile.resumeFileName, "resume.pdf");
  assert.equal(result.profile.whatsappInterviewReminders, true);
  assert.equal(
    result.profile.whatsappInterviewRemindersConsentedAt.toISOString(),
    "2026-01-03T00:00:00.000Z",
  );
  assert.equal("photoPath" in result.profile, false);
  assert.equal("resumePath" in result.profile, false);
  assert.equal("resumePath" in result.applications[0], false);
  assert.deepEqual(result.applications[0].applicationAnswers, [
    { questionId: "q1", answer: "Yes" },
  ]);
  assert.equal("filePath" in result.applicationDocuments[0], false);
  assert.equal(result.applicationDocuments[0].fileName, "portfolio.pdf");
  assert.ok(result.applicationDocuments[0].fileId);
  assert.equal(result.applications[0].job.title, "Engineer");
  assert.equal(result.applications[0].offer.termsSummary, "Offer summary");
  assert.equal(result.applications[0].messages[0].message, "Thank you");
  assert.equal(result.applications[0].resumeFileId, result.profile.resumeFileId);
  assert.deepEqual(result.quickApplyPreferences[0], {
    jobId: 7,
    includeResume: true,
    shareProfile: false,
    consentedAt: new Date("2026-01-02T00:00:00Z"),
    createdAt: new Date("2026-01-02T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
  });
  assert.equal(result.files.length, 3);
  assert.equal(result.supportCases[0].messages[0].body, "Please help");
  assert.equal(result.submittedReports[0].details, "Wrong location");
  assert.equal(result.recommendationFeedback[0].helpful, false);
  assert.equal(
    exportQueries.some((sql) => sql.includes("message.is_internal = false")),
    true,
  );
  assert.equal(
    Buffer.from(result.files[0].data, "base64").toString(),
    "private/photos/2.webp",
  );
  assert.equal(JSON.stringify(result).includes("private/photos/2.webp"), false);
});

test("candidate export rejects oversized record sections instead of loading the full history", async () => {
  const { service } = createService({
    applications: {
      find: async () => Array.from({ length: 1_001 }, (_, id) => ({ id })),
    },
  });

  await assert.rejects(
    service.exportCandidateData({ id: 2 }),
    /applications section exceeds the 1000-record export limit/,
  );
});

test("candidate deletion request is recorded for review and does not delete the account", async () => {
  const accountService = createService();
  const { service, audits } = accountService;
  const result = await service.requestDeletion(
    { id: 2 },
    { details: "  Please review my request.  " },
  );

  assert.deepEqual(result, {
    id: 13,
    status: CandidateDeletionRequestStatus.OPEN,
  });
  assert.equal(audits[0].action, "candidate.deletion_requested");
  assert.equal(
    accountService.savedDeletionRequest.details,
    "Please review my request.",
  );
  assert.equal(accountService.deletedAccount, false);
});

test("scheduled deletion requests are returned instead of duplicating them", async () => {
  const existing = {
    id: 22,
    status: CandidateDeletionRequestStatus.SCHEDULED,
    scheduledFor: new Date("2027-01-01T00:00:00Z"),
  };
  const { service, repositories } = createService({
    deletionRequests: {
      find: async () => [],
      findOne: async () => existing,
      create: (request) => request,
      save: async () => {
        throw new Error("scheduled requests must not be duplicated");
      },
    },
  });
  repositories.deletionRequests.manager = {
    transaction: async (callback) =>
      callback({
        getRepository: () => ({
          findOne: async () => existing,
        }),
      }),
  };

  assert.deepEqual(await service.requestDeletion({ id: 2 }, {}), {
    id: 22,
    status: CandidateDeletionRequestStatus.SCHEDULED,
  });
});

test("candidate can cancel a scheduled deletion request transactionally", async () => {
  const scheduledRequest = {
    id: 25,
    requesterUserId: 2,
    status: CandidateDeletionRequestStatus.SCHEDULED,
    scheduledFor: new Date("2027-01-01T00:00:00Z"),
  };
  const { service, audits, repositories } = createService();
  const query = {
    where() {
      return this;
    },
    andWhere() {
      return this;
    },
    orderBy() {
      return this;
    },
    setLock() {
      return this;
    },
    getOne: async () => scheduledRequest,
  };
  repositories.deletionRequests.createQueryBuilder = () => query;
  repositories.deletionRequests.save = async (request) => request;

  const result = await service.cancelDeletionRequest({ id: 2 });

  assert.deepEqual(result, {
    id: 25,
    status: CandidateDeletionRequestStatus.CANCELLED,
  });
  assert.equal(scheduledRequest.status, CandidateDeletionRequestStatus.CANCELLED);
  assert.equal(audits[0].action, "candidate.deletion_request.cancelled");
});

test("admin approval schedules anonymization and records audit in the same transaction", async () => {
  const { service, audits, repositories } = createService();
  const request = {
    id: 33,
    requesterUserId: 2,
    status: CandidateDeletionRequestStatus.OPEN,
    scheduledFor: null,
    processingAttempts: 4,
    nextAttemptAt: new Date(),
    lastProcessingError: "processing_failed",
  };
  let usedRowLock = false;
  const query = {
    where() {
      return this;
    },
    setLock(mode) {
      usedRowLock = mode === "pessimistic_write";
      return this;
    },
    getOne: async () => request,
  };
  const requestRepository = {
    createQueryBuilder: () => query,
    save: async (value) => value,
  };
  repositories.deletionRequests.manager = {
    transaction: async (callback) =>
      callback({ getRepository: () => requestRepository }),
  };
  const previousRetentionDays = process.env.ACCOUNT_DELETION_RETENTION_DAYS;
  process.env.ACCOUNT_DELETION_RETENTION_DAYS = "5";

  try {
    const result = await service.reviewDeletionRequest(
      33,
      { status: CandidateDeletionRequestStatus.APPROVED },
      { id: 99 },
    );

    assert.equal(result.status, CandidateDeletionRequestStatus.SCHEDULED);
    assert.ok(result.scheduledFor.getTime() > Date.now());
    assert.equal(result.processingAttempts, 0);
    assert.equal(result.nextAttemptAt, null);
    assert.equal(result.lastProcessingError, null);
    assert.equal(usedRowLock, true);
    assert.equal(
      audits[0].action,
      "candidate.deletion_request.scheduled",
    );
  } finally {
    if (previousRetentionDays === undefined)
      delete process.env.ACCOUNT_DELETION_RETENTION_DAYS;
    else process.env.ACCOUNT_DELETION_RETENTION_DAYS = previousRetentionDays;
  }
});

test("admin deletion review cannot set a scheduled state without a scheduled date", async () => {
  const { service } = createService();

  await assert.rejects(
    service.reviewDeletionRequest(
      33,
      { status: CandidateDeletionRequestStatus.SCHEDULED },
      { id: 99 },
    ),
    /Unsupported privacy request action/,
  );
});
