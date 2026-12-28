const assert = require("node:assert/strict");
const { test } = require("node:test");
const { HEADERS_METADATA } = require("@nestjs/common/constants");
const {
  CandidateSavedJobsController,
} = require("../dist/users/candidate-saved-jobs.controller.js");
const {
  CandidateSavedJobsService,
} = require("../dist/users/candidate-saved-jobs.service.js");

test("saved jobs cannot be added after the application deadline", async () => {
  const service = new CandidateSavedJobsService(
    {},
    {
      findOneBy: async () => ({
        id: 7,
        isActive: true,
        applicationDeadline: "2020-01-01",
      }),
    },
    { record: async () => {} },
  );

  await assert.rejects(
    service.add({ id: 3 }, 7),
    /Published job 7 was not found/,
  );
});

test("saved-job listing marks active records past deadline unavailable", async () => {
  const job = {
    id: 7,
    isActive: true,
    applicationDeadline: "2020-01-01",
  };
  const query = {
    innerJoinAndSelect() {
      return query;
    },
    where() {
      return query;
    },
    orderBy() {
      return query;
    },
    getMany: async () => [{ job, createdAt: new Date() }],
  };
  const service = new CandidateSavedJobsService(
    { createQueryBuilder: () => query },
    {},
    { record: async () => {} },
  );

  const result = await service.list({ id: 3 });

  assert.equal(result[0].isActive, false);
});

test("saved-job listing disables browser and intermediary caching", () => {
  const headers = Reflect.getMetadata(
    HEADERS_METADATA,
    CandidateSavedJobsController.prototype.list,
  );

  assert.ok(
    headers.some(
      ({ name, value }) =>
        name === "Cache-Control" && value === "private, no-store",
    ),
  );
});
