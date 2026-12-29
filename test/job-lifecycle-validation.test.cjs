const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validate } = require("class-validator");
const { plainToInstance } = require("class-transformer");
const { CreateJobDto } = require("../dist/jobs/dto/create-job.dto.js");
const { ModerateJobDto } = require("../dist/jobs/dto/moderate-job.dto.js");
const {
  CreateEmployerJobDto,
} = require("../dist/employers/dto/employer-job.dto.js");
const { JobsService } = require("../dist/jobs/jobs.service.js");

test("job drafts reject whitespace-only required fields", async () => {
  const adminErrors = await validate(
    plainToInstance(CreateJobDto, {
      title: "   ",
      company: "Example Corp",
      location: "Remote",
    }),
  );
  const employerErrors = await validate(
    plainToInstance(CreateEmployerJobDto, {
      title: "Engineer",
      location: "   ",
    }),
  );

  assert.ok(adminErrors.some((error) => error.property === "title"));
  assert.ok(employerErrors.some((error) => error.property === "location"));
});

test("job moderation rejects whitespace-only reasons", async () => {
  const errors = await validate(
    plainToInstance(ModerateJobDto, {
      status: "rejected",
      reason: "   ",
    }),
  );

  assert.ok(errors.some((error) => error.property === "reason"));
});

test("job revision history is bounded and newest-first", async () => {
  const revisions = Object.create(JobsService.prototype);
  const expected = {
    items: [{ revisionNumber: 101 }, { revisionNumber: 100 }],
    total: 101,
  };
  revisions.jobsRepository = {
    exist: async () => true,
    manager: {
      getRepository: () => ({
        findAndCount: async (options) => {
          assert.equal(options.take, 100);
          assert.equal(options.order.revisionNumber, "DESC");
          return [expected.items, expected.total];
        },
      }),
    },
  };

  const result = await revisions.getJobRevisions(9);

  assert.equal(result.total, 101);
  assert.equal(result.items[0].revisionNumber, 101);
});
