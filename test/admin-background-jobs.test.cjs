const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test } = require("node:test");
const {
  AdminBackgroundJobsController,
} = require("../dist/admin/admin-background-jobs.controller.js");
const {
  CandidatePrivateFileProcessor,
} = require("../dist/users/candidate-private-file-processor.service.js");

test("background jobs dashboard aggregates integration and backlog status", async () => {
  const controller = new AdminBackgroundJobsController(
    {
      operationalStatus: async () => ({
        enabled: true,
        ready: true,
        activeWorkerInstances: 1,
        queues: [],
      }),
    },
    {
      operationalStatus: async () => ({
        enabled: true,
        jobs: { ready: false, pending: 12, due: 4, highAttempts: 1 },
        candidates: { ready: true, pending: 0, due: 0, highAttempts: 0 },
        recentFailures: [],
      }),
    },
    { enabled: true, ready: true },
    {
      outboxOperationalStatus: async () => ({
        counts: { queued: 3, failed: 1 },
        due: 2,
      }),
    },
    { record: async () => undefined },
    {
      operationalStatus: async () => ({
        storage: { configured: true, ready: true },
        scanner: { configured: true, ready: true },
        counts: {
          scans: { pending: 2, infected: 1, retrying: 0 },
          cleanup: { pending: 3, highAttempts: 1 },
        },
        workerEnabled: true,
      }),
    },
  );

  const status = await controller.status();

  assert.equal(status.queues.activeWorkerInstances, 1);
  assert.equal(status.indexing.jobs.pending, 12);
  assert.equal(status.emailOutbox.due, 2);
  assert.equal(status.privateFiles.counts.scans.pending, 2);
  assert.deepEqual(status.cache, { enabled: true, ready: true });
});

test("manual index retry is audited with the supplied reason", async () => {
  let auditEvent;
  const controller = new AdminBackgroundJobsController(
    {},
    { retryIndexingRecord: async () => ({ entityType: "job" }) },
    {},
    {},
    { record: async (event) => (auditEvent = event) },
  );

  assert.deepEqual(
    await controller.retryIndexingRecord(
      19,
      { reason: "Retry after OpenSearch recovery" },
      { id: 7 },
    ),
    { queued: true },
  );
  assert.equal(auditEvent.action, "admin.search_index_record_retried");
  assert.equal(auditEvent.targetId, 19);
  assert.equal(auditEvent.details.reason, "Retry after OpenSearch recovery");
});

test("failed private-file scans are requeued and audited in one transaction", async () => {
  const manager = {};
  let auditEvent;
  let auditManager;
  const controller = new AdminBackgroundJobsController(
    {},
    {},
    {},
    {},
    {
      record: async (event, transactionManager) => {
        auditEvent = event;
        auditManager = transactionManager;
      },
    },
    {
      retryFailedScans: async (transactionManager) => {
        assert.equal(transactionManager, manager);
        return 2;
      },
    },
    {
      transaction: async (callback) => callback(manager),
    },
  );

  assert.deepEqual(
    await controller.retryFailedPrivateFileScans(
      { reason: "Scanner recovered" },
      { id: 7 },
    ),
    { queued: 2 },
  );
  assert.equal(auditManager, manager);
  assert.equal(auditEvent.action, "admin.private_file_scans_retried");
  assert.equal(auditEvent.details.reason, "Scanner recovered");
  assert.equal(auditEvent.details.queued, 2);
});

test("private-file retry resets only terminal failed scan records", async () => {
  let query;
  const processor = new CandidatePrivateFileProcessor({}, {}, {});
  const retried = await processor.retryFailedScans({
    query: async (sql) => {
      query = sql;
      return [{ storage_path: "8/resume/legacy.pdf" }];
    },
  });

  assert.equal(retried, 1);
  assert.match(query, /WHERE status = 'failed'/);
  assert.match(query, /SET status = 'pending'/);
  assert.match(query, /attempts = 0/);
});

test("legacy resume versions are hashed in bounded batches", async () => {
  const file = Buffer.from("legacy resume fixture");
  const queries = [];
  const processor = new CandidatePrivateFileProcessor(
    {
      query: async (sql, parameters) => {
        queries.push({ sql, parameters });
        if (sql.includes("SELECT id, storage_path")) {
          return [{ id: 12, storagePath: "8/resume/legacy.pdf" }];
        }
        return [];
      },
    },
    {
      downloadForScan: async (path) => {
        assert.equal(path, "8/resume/legacy.pdf");
        return file;
      },
    },
    {},
  );

  await processor.backfillResumeHashes();

  assert.match(queries[0].sql, /LIMIT 10/);
  assert.match(queries[1].sql, /SET content_sha256 = \$2/);
  assert.equal(queries[1].parameters[0], 12);
  assert.equal(
    queries[1].parameters[1],
    createHash("sha256").update(file).digest("hex"),
  );
});

test("private-file cleanup holds the storage-path lock through reference check and removal", async () => {
  const order = [];
  let transactionActive = false;
  const processor = new CandidatePrivateFileProcessor(
    {
      query: async () => [
        { id: "14", storagePath: "8/resume/older.pdf", attempts: 0 },
      ],
      transaction: async (callback) => {
        transactionActive = true;
        try {
          return await callback({
            query: async (sql) => {
              if (sql.includes("SELECT id") && sql.includes("claim_token")) {
                order.push("claim");
                return [{ id: "14" }];
              }
              if (sql.includes("SELECT EXISTS")) {
                order.push("reference-check");
                return [{ referenced: false }];
              }
              order.push("database-cleanup");
              return [];
            },
          });
        } finally {
          transactionActive = false;
        }
      },
    },
    {
      lockStoragePath: async (_manager, path) => {
        assert.equal(path, "8/resume/older.pdf");
        order.push("path-lock");
      },
      remove: async () => {
        assert.equal(transactionActive, true);
        order.push("object-remove");
      },
      deleteScanState: async () => {
        order.push("scan-state-delete");
      },
    },
    {},
  );

  await processor.processCleanupOutbox();

  assert.deepEqual(order, [
    "claim",
    "path-lock",
    "reference-check",
    "object-remove",
    "database-cleanup",
    "scan-state-delete",
  ]);
});
