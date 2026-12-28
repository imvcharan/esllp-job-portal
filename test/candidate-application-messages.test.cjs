const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateApplicationsService,
} = require("../dist/users/candidate-applications.service.js");

test("candidate message history returns bounded chronological pages for owned applications", async () => {
  const messages = [
    {
      id: 20,
      applicationId: 33,
      message: "Latest message",
      senderUserId: 9,
      sender: { displayName: "Recruiter" },
      createdAt: new Date("2026-01-02T10:00:00Z"),
    },
    {
      id: 21,
      applicationId: 33,
      message: "Earlier message",
      senderUserId: 2,
      sender: { displayName: "Candidate" },
      createdAt: new Date("2026-01-01T10:00:00Z"),
    },
  ];
  let findOptions;
  const service = Object.create(CandidateApplicationsService.prototype);
  service.applicationsRepository = {
    findOneBy: async (criteria) =>
      criteria.userId === 2 ? { id: 33 } : null,
  };
  service.messagesRepository = {
    findAndCount: async (options) => {
      findOptions = options;
      return [[messages[1]], 81];
    },
  };

  const result = await service.listMessages({ id: 2 }, 33, 2, 1);

  assert.deepEqual(findOptions.where, { applicationId: 33 });
  assert.deepEqual(findOptions.order, { createdAt: "DESC", id: "DESC" });
  assert.equal(findOptions.skip, 1);
  assert.equal(findOptions.take, 1);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].message, "Earlier message");
  assert.equal(result.hasMore, true);
  assert.equal(result.total, 81);
});

test("candidate message history cannot be read from another candidate's application", async () => {
  const service = Object.create(CandidateApplicationsService.prototype);
  service.applicationsRepository = { findOneBy: async () => null };
  service.messagesRepository = {
    findAndCount: async () => {
      throw new Error("messages must not be queried");
    },
  };

  await assert.rejects(
    service.listMessages({ id: 7 }, 33),
    /Application was not found/,
  );
});

test("application listings do not fetch complete message threads", async () => {
  const service = Object.create(CandidateApplicationsService.prototype);
  service.offersRepository = { find: async () => [] };
  service.messagesRepository = {
    find: async () => {
      throw new Error("application listing must not fetch message history");
    },
  };

  const records = await service.getWorkflowRecords([
    { id: 33 },
    { id: 34 },
  ]);

  assert.equal(records.messages.get(33).length, 0);
  assert.equal(records.messages.get(34).length, 0);
});
