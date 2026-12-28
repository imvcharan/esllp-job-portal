const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateRecommendationsService,
} = require("../dist/users/candidate-recommendations.service.js");

const now = new Date();

function createService(profile, jobs, applications = []) {
  const queryCalls = [];
  const audits = [];
  const feedbackRows = [];
  return {
    service: new CandidateRecommendationsService(
      { findOneBy: async () => profile },
      {
        findOneBy: async ({ id, isActive }) =>
          jobs.find((item) => item.id === id && (!isActive || item.isActive)),
        createQueryBuilder() {
          let cursorId = null;
          let limit = jobs.length;
          const query = {
            where() {
              queryCalls.push(["where"]);
              return query;
            },
            andWhere(expression, parameters = {}) {
              queryCalls.push(["andWhere", parameters]);
              queryCalls.push(["andWhereExpression", expression]);
              cursorId = parameters.cursorId ?? cursorId;
              if (expression.includes("candidate_applications"))
                queryCalls.push(["excludeApplied", parameters.candidateUserId]);
              return query;
            },
            select() {
              queryCalls.push(["select"]);
              return query;
            },
            orderBy() {
              queryCalls.push(["orderBy"]);
              return query;
            },
            addOrderBy() {
              queryCalls.push(["addOrderBy"]);
              return query;
            },
            take(value) {
              queryCalls.push(["take", value]);
              limit = value;
              return query;
            },
            getMany: async () => {
              const eligible = jobs
                .filter(
                  (item) =>
                    cursorId === null ||
                    item.id < cursorId,
                )
                .filter(
                  (item) =>
                    !applications.some(
                      (application) =>
                        application.userId === 4 &&
                        application.jobId === item.id &&
                        application.status !== "withdrawn",
                    ),
                )
                .sort(
                  (left, right) => right.id - left.id,
                );
              return eligible.slice(0, limit);
            },
          };
          return query;
        },
      },
      {
        find: async ({ where }) =>
          feedbackRows.filter(
            (entry) =>
              entry.candidateUserId === where.candidateUserId &&
              entry.algorithm === where.algorithm,
          ),
        upsert: async (entry) => {
          const existingIndex = feedbackRows.findIndex(
            (current) =>
              current.candidateUserId === entry.candidateUserId &&
              current.jobId === entry.jobId &&
              current.algorithm === entry.algorithm,
          );
          if (existingIndex < 0) feedbackRows.push(entry);
          else feedbackRows[existingIndex] = entry;
        },
      },
      { record: async (event) => audits.push(event) },
    ),
    queryCalls,
    audits,
    feedbackRows,
  };
}

function profile(overrides = {}) {
  return {
    desiredJobTitles: ["Backend engineer"],
    skills: JSON.stringify(["TypeScript", "PostgreSQL"]),
    location: "Pune",
    preferredLocations: [],
    workplaceTypes: ["hybrid"],
    employmentTypes: ["full-time"],
    salaryPreferences: { minimum: 1_000_000, currency: "INR", period: "year" },
    ...overrides,
  };
}

function job(overrides = {}) {
  return {
    id: 8,
    title: "Backend Engineer",
    company: "Example",
    location: "Pune",
    workplaceType: "hybrid",
    employmentType: "full-time",
    skills: ["TypeScript", "PostgreSQL", "Cloud"],
    salaryMin: 1_500_000,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    description: "Build TypeScript services with PostgreSQL.",
    createdAt: now,
    isActive: true,
    ...overrides,
  };
}

test("recommendations rank published roles with explainable profile matches", async () => {
  const { service } = createService(profile(), [job()]);
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.personalized, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].score, 10);
  assert.ok(
    result.items[0].reasons.some((reason) => reason.includes("TypeScript")),
  );
  assert.deepEqual(result.items[0].skillGap.matchedSkills, [
    "TypeScript",
    "PostgreSQL",
  ]);
  assert.deepEqual(result.items[0].skillGap.missingSkills, ["Cloud"]);
  assert.deepEqual(result.searchSuggestions, [
    { label: "Backend engineer", query: "Backend engineer" },
    { label: "Backend Developer", query: "Backend Developer" },
    { label: "API Engineer", query: "API Engineer" },
    { label: "TypeScript", query: "TypeScript" },
    { label: "PostgreSQL", query: "PostgreSQL" },
  ]);
  assert.equal(result.items[0].feedbackHelpful, null);
});

test("preferred skills contribute a smaller explainable signal than required skills", async () => {
  const { service } = createService(
    profile({ skills: JSON.stringify(["js", "AWS"]) }),
    [
      job({
        skills: ["JavaScript"],
        preferredSkills: ["AWS"],
      }),
    ],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].skillGap.coveragePercent, 100);
  assert.equal(result.items[0].skillGap.preferredCoveragePercent, 100);
  assert.deepEqual(result.items[0].skillGap.matchedPreferredSkills, ["AWS"]);
  assert.ok(
    result.items[0].reasons.some((reason) => reason.includes("Preferred job skills match: AWS")),
  );
});

test("candidate skill ranking uses structured job skills rather than incidental description terms", async () => {
  const { service } = createService(
    profile(),
    [
      job({
        skills: [],
        description: "TypeScript is mentioned in a non-requirement paragraph.",
      }),
    ],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items.length, 1);
  assert.equal(
    result.items[0].reasons.some((reason) => reason.includes("TypeScript")),
    false,
  );
  assert.deepEqual(result.items[0].skillGap.requiredSkills, []);
});

test("candidate role relevance matches whole normalized phrases instead of incidental substrings", async () => {
  const { service } = createService(
    profile({
      desiredJobTitles: ["IT"],
      skills: "[]",
      experience: [],
    }),
    [
      job({
        title: "Site Reliability Engineer",
        skills: [],
        description: "",
      }),
    ],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.ok(
    result.items.every((item) =>
      item.reasons.every((reason) => !reason.startsWith("Role or experience")),
    ),
  );
});

test("recommendation prefilter keeps shorter job titles contained in a candidate role", async () => {
  const { service, queryCalls } = createService(
    profile({
      desiredJobTitles: ["Senior Backend Engineer"],
      skills: "[]",
      experience: [],
      education: [],
      certifications: [],
      salaryPreferences: {},
    }),
    [job({ title: "Backend Engineer", skills: [], description: "" })],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items[0].job.title, "Backend Engineer");
  assert.ok(
    queryCalls.some(
      ([method, parameters]) =>
        method === "andWhere" &&
        Object.values(parameters).includes("%Backend Engineer%"),
    ),
  );
});

test("salary preferences exclude incompatible jobs", async () => {
  const { service } = createService(profile(), [
    job({ salaryCurrency: "USD" }),
    job({ salaryMin: 900_000, salaryMax: 900_000 }),
  ]);
  const result = await service.getForCandidate({ id: 4 });

  assert.deepEqual(result.items, []);
  assert.equal(result.personalized, true);
});

test("recommendations retain undisclosed salary and explain it", async () => {
  const { service } = createService(profile(), [
    job({
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: "INR",
      salaryPeriod: "year",
    }),
  ]);
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items.length, 1);
  assert.ok(
    result.items[0].reasons.includes(
      "Salary is not fully disclosed; check the listing",
    ),
  );
});

test("preferred job locations are separate from the candidate's current city", async () => {
  const { service } = createService(
    profile({
      location: "Pune",
      preferredLocations: ["Hyderabad"],
    }),
    [job({ location: "Hyderabad" })],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items.length, 1);
  assert.ok(
    result.items[0].reasons.includes("Location matches your preference"),
  );
});

test("salary ranges match overlapping advertised ranges and exclude out-of-range jobs", async () => {
  const { service } = createService(
    profile({
      salaryPreferences: {
        minimum: 1_000_000,
        maximum: 2_000_000,
        currency: "INR",
        period: "year",
      },
    }),
    [
      job({ salaryMin: 2_100_000, salaryMax: 2_500_000 }),
      job({ salaryMin: 1_500_000, salaryMax: 2_100_000 }),
    ],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].job.salaryMin, 1_500_000);
  assert.ok(
    result.items[0].reasons.includes("Salary overlaps your preferences"),
  );
});

test("recommendations invite candidates with no saved preferences to update profile", async () => {
  const { service } = createService(
    profile({
      desiredJobTitles: [],
      skills: "[]",
      location: "",
      preferredLocations: [],
      workplaceTypes: [],
      employmentTypes: [],
      salaryPreferences: {},
    }),
    [job()],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.personalized, false);
  assert.deepEqual(result.items, []);
  assert.match(result.message, /Add your skills/);
});

test("candidate recommendation feedback is restricted to matched live jobs and audited", async () => {
  const { service, audits } = createService(profile(), [job()]);
  const result = await service.recordFeedback({ id: 4 }, 8, false);

  assert.equal(result.recorded, true);
  assert.deepEqual(audits[0].details, {
    helpful: false,
    algorithm: "rules-v1",
  });
  const { service: unmatchedService } = createService(profile(), [
    job({
      id: 9,
      title: "Unrelated role",
      description: "No matching terms.",
      salaryCurrency: "USD",
    }),
  ]);
  await assert.rejects(
    unmatchedService.recordFeedback({ id: 4 }, 9, true),
    /only available for a current personalized recommendation/,
  );
});

test("candidate feedback updates one current response and is returned with recommendations", async () => {
  const { service, feedbackRows } = createService(profile(), [job()]);

  await service.recordFeedback({ id: 4 }, 8, false);
  await service.recordFeedback({ id: 4 }, 8, true);
  const result = await service.getForCandidate({ id: 4 });

  assert.equal(feedbackRows.length, 1);
  assert.equal(feedbackRows[0].helpful, true);
  assert.equal(result.items[0].feedbackHelpful, true);
});

test("recommendations exclude jobs with an active application but keep withdrawn roles", async () => {
  const { service, queryCalls } = createService(
    profile(),
    [job({ id: 8 }), job({ id: 9 })],
    [
      { userId: 4, jobId: 8, status: "submitted" },
      { userId: 4, jobId: 9, status: "withdrawn" },
    ],
  );
  const result = await service.getForCandidate({ id: 4 });

  assert.deepEqual(
    result.items.map(({ job: recommendedJob }) => recommendedJob.id),
    [9],
  );
  assert.ok(
    queryCalls.some(
      ([method, userId]) => method === "excludeApplied" && userId === 4,
    ),
  );
});

test("negative recommendation feedback hides the job while keeping it available to restore", async () => {
  const { service, feedbackRows } = createService(
    profile({ salaryPreferences: {} }),
    [
    job({ id: 8 }),
    job({
      id: 9,
      title: "Operations coordinator",
      location: "Wellington",
      skills: [],
      preferredSkills: [],
      salaryMin: null,
      workplaceType: "hybrid",
    }),
    ],
  );
  feedbackRows.push({
    candidateUserId: 4,
    jobId: 8,
    helpful: false,
    algorithm: "rules-v1",
  });

  const result = await service.getForCandidate({ id: 4 });

  assert.equal(result.items[0].job.id, 9);
  assert.equal(
    result.items.some(({ job: recommendedJob }) => recommendedJob.id === 8),
    false,
  );
  assert.equal(result.dismissedItems[0].job.id, 8);
  assert.equal(
    result.dismissedItems[0].feedbackHelpful,
    false,
  );
});

test("recommendation ranking considers relevant open jobs beyond the newest 500", async () => {
  const oldRelevantJob = job({
    id: 1,
    createdAt: new Date("2020-01-01T00:00:00Z"),
  });
  const recentUnmatchedJobs = Array.from({ length: 500 }, (_, index) =>
    job({
      id: index + 501,
      title: "Unrelated role",
      description: "No relevant skills listed.",
      location: "Other city",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    }),
  );
  const { service, queryCalls } = createService(profile(), [
    ...recentUnmatchedJobs,
    oldRelevantJob,
  ]);
  const result = await service.getForCandidate({ id: 4 });

  assert.ok(
    result.items.some(({ job: recommendedJob }) =>
      recommendedJob.id === oldRelevantJob.id,
    ),
  );
  assert.equal(queryCalls.filter(([method]) => method === "take").length, 3);
  assert.ok(
    queryCalls.some(
      ([method, expression]) =>
        method === "andWhereExpression" &&
        expression.includes("jsonb_array_elements_text"),
    ),
  );
  assert.ok(
    queryCalls.some(
      ([method, parameters]) =>
        method === "andWhere" &&
        Array.isArray(parameters.candidateSkillVariants),
    ),
  );
  assert.ok(
    queryCalls.some(
      ([method, parameters]) =>
        method === "andWhere" && parameters.cursorId !== undefined,
    ),
  );
});
