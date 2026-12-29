const assert = require("node:assert/strict");
const { test } = require("node:test");
const { JobsService } = require("../dist/jobs/jobs.service.js");
const {
  MIN_JOB_DESCRIPTION_LENGTH,
  jobPublicationError,
} = require("../dist/jobs/job.constants.js");

class QueryBuilder {
  constructor(result, rawResult = result) {
    this.calls = [];
    this.result = result;
    this.rawResult = rawResult;
  }

  where(...args) {
    return this.record("where", args);
  }
  andWhere(...args) {
    return this.record("andWhere", args);
  }
  take(...args) {
    return this.record("take", args);
  }
  skip(...args) {
    return this.record("skip", args);
  }
  orderBy(...args) {
    return this.record("orderBy", args);
  }
  addOrderBy(...args) {
    return this.record("addOrderBy", args);
  }
  select(...args) {
    return this.record("select", args);
  }
  addSelect(...args) {
    return this.record("addSelect", args);
  }

  record(method, args) {
    this.calls.push([method, ...args]);
    return this;
  }

  async getManyAndCount() {
    return this.result;
  }

  async getRawMany() {
    return this.rawResult;
  }
}

function createService({
  search = null,
  jobOptions = {},
  activeTaxonomies = [],
} = {}) {
  const job = { id: 7, title: "Engineer" };
  const builders = [];
  const jobsRepository = {
    createQueryBuilder() {
      const builder = new QueryBuilder(
        builders.length === 0 ? [[job], 1] : [{ company: "Example" }],
        builders.length === 0 ? activeTaxonomies : [{ company: "Example" }],
      );
      builders.push(builder);
      return builder;
    },
    manager: {
      query: async () => [],
    },
  };
  const service = new JobsService(
    jobsRepository,
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    {
      assertTaxonomyValue: async () => {},
      jobOptions: async () => jobOptions,
    },
    {
      billingPolicy: async () => ({ pastDueGraceDays: 0 }),
      employerPlans: async () => ({}),
    },
    null,
    search,
  );
  return { service, builders, job };
}

test("public search applies bounded pagination and returns live company options", async () => {
  const { service, builders, job } = createService();

  const result = await service.findAll({ page: 0, limit: 500 });

  assert.deepEqual(result, {
    items: [{ ...job, featuredPlacementTypes: [] }],
    total: 1,
    page: 1,
    limit: 100,
    companies: ["Example"],
  });
  assert.ok(
    builders[0].calls.some(
      ([method, value]) => method === "take" && value === 100,
    ),
  );
  assert.ok(
    builders[0].calls.some(
      ([method, value]) => method === "skip" && value === 0,
    ),
  );
});

test("public search caps extreme page numbers and uses an id tie-breaker", async () => {
  const { service, builders } = createService();
  const result = await service.findAll({ page: 99_999_999, sort: "newest" });

  assert.equal(result.page, 10_000);
  assert.ok(
    builders[0].calls.some(
      ([method, value]) => method === "skip" && value === 199_980,
    ),
  );
  assert.ok(
    builders[0].calls.some(
      ([method, field, direction]) =>
        method === "addOrderBy" && field === "job.id" && direction === "DESC",
    ),
  );
});

test("public company options are reused across distinct uncached searches", async () => {
  const { service, builders } = createService();

  await service.findAll({ query: "engineer" });
  await service.findAll({ query: "designer" });

  assert.equal(
    builders.filter((builder) =>
      builder.calls.some(
        ([method, field]) =>
          method === "select" && field === "DISTINCT job.company",
      ),
    ).length,
    1,
  );
});

test("remote location searches filter by workplace and do not constrain city search", async () => {
  const searchCalls = [];
  const { service, builders } = createService({
    search: {
      searchIds: async (filters) => {
        searchCalls.push(filters);
        return null;
      },
    },
  });

  await service.findAll({ query: "engineer", location: " Remote " });

  assert.deepEqual(searchCalls, [{ query: "engineer", location: undefined }]);
  assert.ok(
    builders[0].calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression === "job.workplaceType = :remoteWorkplaceType" &&
        parameters.remoteWorkplaceType === "remote",
    ),
  );
  assert.ok(
    !builders[0].calls.some(
      ([method, expression]) =>
        method === "andWhere" &&
        typeof expression === "string" &&
        expression.includes("job.location ILIKE"),
    ),
  );
});

test("public discovery facets only expose configured values with active jobs", async () => {
  const { service } = createService({
    jobOptions: {
      categories: ["Engineering", "Design"],
      locations: ["Bengaluru", "Remote", "Pune"],
      industries: ["Technology", "Healthcare"],
      employmentTypes: ["full-time", "contract"],
      workplaceTypes: ["remote", "onsite", "hybrid"],
    },
    activeTaxonomies: [
      {
        category: "Engineering",
        location: "Bengaluru, Karnataka",
        industry: "Technology",
        employmentType: "full-time",
        workplaceType: "remote",
      },
    ],
  });

  assert.deepEqual(await service.publicDiscoveryOptions(), {
    categories: ["Engineering"],
    locations: ["Bengaluru", "Remote"],
    industries: ["Technology"],
    employmentTypes: ["full-time"],
    workplaceTypes: ["remote"],
  });
});

test("admin job listing applies bounded server-side filters and pagination", async () => {
  const { service, builders, job } = createService();
  const result = await service.findAllForAdministration(2, 10, {
    query: "nurse",
    status: "active",
    company: "Clinic",
  });

  assert.deepEqual(result, {
    items: [{ ...job, expired: false }],
    total: 1,
    page: 2,
    limit: 10,
  });
  assert.ok(builders[0].calls.some(([method, value]) => method === "skip" && value === 10));
  assert.ok(builders[0].calls.some(([method, value]) => method === "take" && value === 10));
  assert.ok(builders[0].calls.some(([method, sql]) => method === "andWhere" && sql.includes("job.title ILIKE")));
  assert.ok(builders[0].calls.some(([method, sql]) => method === "andWhere" && sql.includes("job.applicationDeadline")));
  await assert.rejects(
    service.findAllForAdministration(1, 25, { status: "unknown" }),
    /Choose a supported job status/,
  );
});

test("public skill filtering rejects unsupported or oversized input", async () => {
  const { service } = createService();

  await assert.rejects(
    service.findAll({ skill: "x".repeat(61) }),
    /60 characters or fewer/,
  );
  await assert.rejects(service.findAll({ skill: ["React"] }), /must be text/);
});

test("public salary bounds filter overlapping ranges and reject invalid filters", async () => {
  const { service, builders } = createService();
  await service.findAll({
    minimumSalary: 50_000,
    maximumSalary: 100_000,
  });
  assert.ok(
    builders[0].calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression ===
          "COALESCE(job.salaryMax, job.salaryMin) >= :minimumSalary" &&
        parameters.minimumSalary === 50_000,
    ),
  );
  assert.ok(
    builders[0].calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression ===
          "COALESCE(job.salaryMin, job.salaryMax) <= :maximumSalary" &&
        parameters.maximumSalary === 100_000,
    ),
  );
  await assert.rejects(
    service.findAll({ minimumSalary: 100, maximumSalary: 50 }),
    /Maximum salary cannot be lower/,
  );
  await assert.rejects(service.findAll({ experience: "expert" }), /experience range/);
  await assert.rejects(service.findAll({ sort: "random" }), /sort order/);
  await assert.rejects(service.findAll({ salaryCurrency: "XYZ" }), /currency/);
});

test("experience filters use mutually exclusive 0–2, 3–4, and 5+ boundaries", async () => {
  const cases = [
    ["early", " <= 2"],
    ["mid", " <= 4"],
    ["senior", " >= 5"],
  ];

  for (const [experience, expectedBoundary] of cases) {
    const { service, builders } = createService();
    await service.findAll({ experience });
    const conditions = builders[0].calls
      .filter(([method]) => method === "andWhere")
      .map(([, condition]) => String(condition));
    assert.ok(
      conditions.some((condition) => condition.includes(expectedBoundary)),
      `${experience} experience uses its exclusive upper/lower boundary`,
    );
    if (experience === "mid") {
      assert.ok(conditions.some((condition) => condition.includes(" >= 3")));
    }
  }
});

test("public search bounds text and numeric filters before querying providers", async () => {
  const { service, builders } = createService();

  await assert.rejects(
    service.findAll({ query: "x".repeat(121) }),
    /120 characters or fewer/,
  );
  await assert.rejects(
    service.findAll({ location: ["Remote"] }),
    /must be text/,
  );
  await assert.rejects(
    service.findAll({ minimumSalary: 2_000_000_001 }),
    /outside the supported range/,
  );
  await assert.rejects(
    service.findAll({ freshnessDays: 3_651 }),
    /between 0 and 3650/,
  );
  assert.equal(builders.length, 0);
});

test("public search enforces publication eligibility and combines search filters", async () => {
  const { service, builders } = createService();

  const result = await service.findAll({
    query: "  engineer  ",
    location: " Bengaluru ",
    workplaceType: "remote",
    employmentType: "full-time",
    category: "Engineering",
    industry: "Technology",
    company: "Example",
    minimumSalary: 50000,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    freshnessDays: 30,
    sort: "salary",
    skill: " React ",
    page: 2,
    limit: 10,
  });

  test("job publication requires title, location, and a description of at least 100 characters", () => {
    const base = {
      title: "Engineer",
      location: "Pune",
      description: "x".repeat(MIN_JOB_DESCRIPTION_LENGTH),
    };

    assert.equal(MIN_JOB_DESCRIPTION_LENGTH, 100);
    assert.equal(jobPublicationError(base), null);
    assert.match(
      jobPublicationError({ ...base, description: "x".repeat(99) }),
      /at least 100 characters/,
    );
    assert.match(
      jobPublicationError({ ...base, location: " " }),
      /title and location/,
    );
  });

  const calls = builders[0].calls;
  const serializedCalls = JSON.stringify(calls);
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression === "job.category = :category" &&
        parameters.category === "Engineering",
    ),
  );
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression === "job.industry = :industry" &&
        parameters.industry === "Technology",
    ),
  );
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression === "LOWER(job.company) = LOWER(:company)" &&
        parameters.company === "Example",
    ),
  );
  assert.equal(result.page, 2);
  assert.equal(result.limit, 10);
  assert.match(serializedCalls, /job\.isActive/);
  assert.match(serializedCalls, /job\.applicationDeadline/);
  assert.match(serializedCalls, /Bengaluru/);
  assert.match(serializedCalls, /remote/);
  assert.match(serializedCalls, /full-time/);
  assert.match(serializedCalls, /minimumSalary/);
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        expression ===
          "COALESCE(job.salaryMax, job.salaryMin) >= :minimumSalary" &&
        parameters.minimumSalary === 50000,
    ),
  );
  assert.match(serializedCalls, /freshnessDays/);
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "andWhere" &&
        typeof expression === "string" &&
        expression.includes("jsonb_array_elements_text(job.skills)") &&
        parameters.skill === "%React%",
    ),
  );
  assert.ok(
    calls.some(
      ([method, field]) =>
        method === "addOrderBy" && field === "job.salaryCurrency",
    ),
  );
  const searchBrackets = calls.find(
    ([method, brackets]) =>
      method === "andWhere" && typeof brackets?.whereFactory === "function",
  )?.[1];
  const searchConditions = [];
  const whereBuilder = {
    where(...args) {
      searchConditions.push(["where", ...args]);
      return this;
    },
    orWhere(...args) {
      searchConditions.push(["orWhere", ...args]);
      return this;
    },
  };
  searchBrackets.whereFactory(whereBuilder);
  assert.deepEqual(searchConditions, [
    [
      "where",
      "job.title ILIKE :queryTerm0 ESCAPE '\\'",
      { queryTerm0: "%engineer%" },
    ],
    [
      "orWhere",
      "job.company ILIKE :queryTerm0 ESCAPE '\\'",
      { queryTerm0: "%engineer%" },
    ],
    [
      "orWhere",
      "job.description ILIKE :queryTerm0 ESCAPE '\\'",
      { queryTerm0: "%engineer%" },
    ],
    [
      "orWhere",
      `EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(job.skills) AS job_skill(skill)
                WHERE job_skill.skill ILIKE :queryTerm0 ESCAPE '\\'
              )`,
      { queryTerm0: "%engineer%" },
    ],
  ]);
});

test("saved-search alerts are independent of unrelated profile matching", async () => {
  const { service, job } = createService();
  const emails = [];
  const savedSearch = { userId: 8, name: "Remote React jobs" };
  service.profilesRepository = { findBy: async () => [] };
  service.savedSearchesService = {
    matchingForJob: async () => [savedSearch],
  };
  service.usersRepository = {
    findBy: async (conditions) => {
      assert.deepEqual(conditions, [{ id: 8, isActive: true }]);
      return [{ id: 8, email: "candidate@example.test" }];
    },
  };
  service.emailDelivery = {
    sendNotification: async (...args) => emails.push(args),
  };

  const result = await service.notifyMatchingCandidates({
    ...job,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    company: "Example",
    location: "Bengaluru",
  }, 2);

  assert.deepEqual(result, { queued: 1, failed: 0 });
  assert.equal(emails.length, 1);
  assert.equal(emails[0][5].savedSearchNames, " (Remote React jobs)");
  assert.equal(emails[0][3], `job-alert:${job.id}:8:generation-2`);
});

test("profile job alerts use preferred locations and overlapping salary ranges", async () => {
  const { service, job } = createService();
  const emails = [];
  const createdAt = new Date("2026-01-01T00:00:00Z");
  service.profilesRepository = {
    findBy: async () => [
      {
        userId: 8,
        desiredJobTitles: ["Engineer"],
        preferredLocations: ["Bengaluru"],
        location: "Pune",
        workplaceTypes: [],
        employmentTypes: [],
        salaryPreferences: {
          minimum: 75_000,
          maximum: 125_000,
          currency: "INR",
          period: "year",
        },
      },
    ],
  };
  service.savedSearchesService = { matchingForJob: async () => [] };
  service.usersRepository = {
    findBy: async () => [{ id: 8, email: "candidate@example.test" }],
  };
  service.emailDelivery = {
    sendNotification: async (...args) => emails.push(args),
  };

  const result = await service.notifyMatchingCandidates({
    ...job,
    title: "Senior Engineer",
    location: "Bengaluru",
    salaryMin: 50_000,
    salaryMax: 100_000,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    createdAt,
  });

  assert.deepEqual(result, { queued: 1, failed: 0 });
  assert.equal(emails.length, 1);
  assert.equal(
    emails[0][3],
    `job-alert:${job.id}:8:${createdAt.toISOString()}`,
  );
});

test("profile job alerts match skills and retain jobs with undisclosed salary", async () => {
  const { service, job } = createService();
  const emails = [];
  service.profilesRepository = {
    findBy: async () => [
      {
        userId: 8,
        desiredJobTitles: [],
        experience: [],
        skills: JSON.stringify(["TypeScript"]),
        preferredLocations: [],
        location: "",
        workplaceTypes: [],
        employmentTypes: [],
        salaryPreferences: {
          minimum: 1_000_000,
          currency: "INR",
          period: "year",
        },
      },
    ],
  };
  service.savedSearchesService = { matchingForJob: async () => [] };
  service.usersRepository = {
    findBy: async () => [{ id: 8, email: "candidate@example.test" }],
  };
  service.emailDelivery = {
    sendNotification: async (...args) => emails.push(args),
  };

  const result = await service.notifyMatchingCandidates({
    ...job,
    title: "Frontend developer",
    description: "Build interfaces with TypeScript.",
    skills: ["TypeScript"],
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  });

  assert.deepEqual(result, { queued: 1, failed: 0 });
  assert.equal(emails.length, 1);
});

test("job alert delivery queues recipients in bounded batches", async () => {
  const { service, job } = createService();
  const recipientCount = 120;
  let active = 0;
  let maximumConcurrent = 0;
  service.profilesRepository = { findBy: async () => [] };
  service.savedSearchesService = {
    matchingForJob: async () =>
      Array.from({ length: recipientCount }, (_, index) => ({
        userId: index + 1,
        name: `Search ${index + 1}`,
      })),
  };
  service.usersRepository = {
    findBy: async (conditions) =>
      conditions.map(({ id }) => ({
        id,
        email: `candidate-${id}@example.test`,
      })),
  };
  service.emailDelivery = {
    sendNotification: async () => {
      active += 1;
      maximumConcurrent = Math.max(maximumConcurrent, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active -= 1;
    },
  };

  const result = await service.notifyMatchingCandidates({
    ...job,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    company: "Example",
    location: "Bengaluru",
  });

  assert.deepEqual(result, { queued: recipientCount, failed: 0 });
  assert.equal(maximumConcurrent, 50);
});
