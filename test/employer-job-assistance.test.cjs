const assert = require("node:assert/strict");
const { test } = require("node:test");
const { EmployersService } = require("../dist/employers/employers.service.js");

test("local employer assistance returns reviewable drafts and audits no job text", async () => {
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 8 },
    membership: {},
  });
  service.requireRole = () => {};
  service.auditService = {
    record: async (event) => audits.push(event),
  };

  const result = await service.localJobAssistance(
    { id: 7 },
    {
      title: "Data Engineer",
      description: "We build data products.",
      skills: ["SQL", "Python"],
      preferredSkills: ["Cloud"],
    },
  );

  assert.equal(result.provider, "local-rules-v1");
  assert.equal(result.reviewRequired, true);
  assert.ok(result.suggestions.some(({ code }) => code === "responsibilities"));
  assert.ok(result.descriptionOutline.includes("[List only essential skills"));
  assert.ok(
    result.interviewQuestions.some(({ question }) => question.includes("SQL")),
  );
  assert.ok(
    result.interviewQuestions.some(
      ({ criterion }) => criterion === "Preferred: Cloud",
    ),
  );
  assert.ok(
    result.interviewQuestions.every(({ criterion, question, rubric }) =>
      Boolean(criterion && question && rubric),
    ),
  );
  assert.equal(audits[0].action, "employer.local_job_assistance_generated");
  assert.equal(JSON.stringify(audits[0]).includes("We build data products."), false);
});

test("local employer assistance rejects inverted salary bounds", async () => {
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 8 },
    membership: {},
  });
  service.requireRole = () => {};

  await assert.rejects(
    service.localJobAssistance(
      { id: 7 },
      { title: "Engineer", salaryMin: 200, salaryMax: 100 },
    ),
    /Maximum salary must be greater than or equal to minimum salary/,
  );
});

test("job candidate matches restrict results to recruiter-visible active profiles", async () => {
  const calls = [];
  const candidate = {
    userId: 42,
    user: { displayName: "Candidate" },
    headline: "Data Engineer",
    location: "Pune",
    skills: '["SQL","Python"]',
    desiredJobTitles: ["Data Engineer"],
    experience: [{ title: "Data Engineer" }],
    profileVisibility: "recruiters",
  };
  const query = {
    innerJoin(...args) {
      calls.push(["innerJoin", ...args]);
      return this;
    },
    select(...args) {
      calls.push(["select", ...args]);
      return this;
    },
    where(...args) {
      calls.push(["where", ...args]);
      return this;
    },
    andWhere(...args) {
      calls.push(["andWhere", ...args]);
      return this;
    },
    addSelect(...args) {
      calls.push(["addSelect", ...args]);
      return this;
    },
    getCount: async () => 1,
    orderBy(...args) {
      calls.push(["orderBy", ...args]);
      return this;
    },
    addOrderBy(...args) {
      calls.push(["addOrderBy", ...args]);
      return this;
    },
    skip(...args) {
      calls.push(["skip", ...args]);
      return this;
    },
    take(...args) {
      calls.push(["take", ...args]);
      return this;
    },
    getRawAndEntities: async () => ({ entities: [candidate], raw: [] }),
  };
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 8 },
    membership: {},
  });
  service.requireRole = () => {};
  service.jobs = {
    findOneBy: async () => ({
      id: 11,
      title: "Data Engineer",
      skills: ["SQL", "Scala"],
      preferredSkills: ["Python"],
      organizationId: 8,
      isActive: true,
      applicationDeadline: null,
    }),
  };
  service.candidateProfiles = {
    createQueryBuilder: () => query,
  };
  service.candidateMatchReviews = { find: async () => [] };
  service.auditService = {
    record: async (event) => audits.push(event),
  };

  const result = await service.matchCandidatesToJob({ id: 7 }, 11);

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].candidateId, 42);
  assert.deepEqual(result.items[0].skillGap.matchedSkills, ["SQL"]);
  assert.deepEqual(result.items[0].skillGap.missingSkills, ["Scala"]);
  assert.deepEqual(result.items[0].skillGap.matchedPreferredSkills, ["Python"]);
  assert.equal(result.items[0].humanReview, null);
  assert.equal(Object.hasOwn(result.items[0], "resumePath"), false);
  assert.ok(
    calls.some(
      ([method, expression, parameters]) =>
        method === "where" &&
        expression.includes("profile.profileVisibility") &&
        parameters.visibility === "recruiters",
    ),
  );
  assert.ok(
    calls.some(
      ([method, expression]) =>
        method === "andWhere" &&
        expression.includes("candidate.role = :role AND candidate.isActive = true"),
    ),
  );
  const rankingExpression = calls.find(
    ([method]) => method === "addSelect",
  )[1];
  assert.match(rankingExpression, /profile\.skills/);
  assert.match(rankingExpression, /profile\.desired_job_titles/);
  assert.match(rankingExpression, /:...preferredSkill0/);
  assert.deepEqual(
    calls.find(
      ([method, expression]) =>
        method === "andWhere" &&
        expression.includes(":...preferredSkill0"),
    )[2].preferredSkill0,
    ["python"],
  );
  assert.doesNotMatch(
    rankingExpression,
    /displayName|location|age|gender|ethnicity|race/i,
  );
  const selectedFields = calls.find(([method]) => method === "select")[1][0];
  assert.equal(selectedFields.includes("profile.resumePath"), false);
  assert.equal(selectedFields.includes("candidate.email"), false);
  assert.equal(audits[0].action, "employer.job_candidate_matches_viewed");
  assert.equal(result.notice.includes("automatically reject"), true);
  assert.match(result.notice, /does not rank by location, education, experience duration/i);
  assert.ok(calls.some(([method, value]) => method === "skip" && value === 0));
  assert.ok(calls.some(([method, value]) => method === "take" && value === 20));
});

test("candidate match reviews require a job-related reason and do not alter applications", async () => {
  const savedReviews = [];
  const audits = [];
  const candidateProfile = {
    userId: 42,
    skills: '["SQL"]',
    desiredJobTitles: [],
    experience: [],
    headline: "",
  };
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 8 },
    membership: {},
  });
  service.requireRole = () => {};
  service.jobs = {
    findOneBy: async () => ({
      id: 11,
      title: "Data Engineer",
      skills: ["SQL"],
      preferredSkills: [],
      organizationId: 8,
      isActive: true,
      applicationDeadline: null,
    }),
  };
  service.users = {
    findOneBy: async () => ({ id: 42 }),
  };
  service.candidateProfiles = {
    findOneBy: async () => candidateProfile,
  };
  service.candidateMatchReviews = {
    upsert: async (review) => {
      savedReviews.push(review);
      return { identifiers: [{ id: 7 }] };
    },
  };
  service.auditService = {
    record: async (event) => audits.push(event),
  };

  const result = await service.saveCandidateMatchReview(
    { id: 7 },
    11,
    {
      candidateUserId: 42,
      decision: "follow_up",
      reason: "Relevant SQL experience",
    },
  );

  assert.equal(result.saved, true);
  assert.equal(result.reviewId, 7);
  assert.match(result.message, /does not change.*application status/i);
  assert.deepEqual(savedReviews[0], {
    organizationId: 8,
    jobId: 11,
    candidateUserId: 42,
    reviewerUserId: 7,
    decision: "follow_up",
    reason: "Relevant SQL experience",
    algorithm: "local-rules-v1",
  });
  assert.equal(audits[0].action, "employer.candidate_match_review_saved");
});

test("candidate match review rejects profiles without a current job relevance signal", async () => {
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 8 },
    membership: {},
  });
  service.requireRole = () => {};
  service.jobs = {
    findOneBy: async () => ({
      id: 11,
      title: "Data Engineer",
      skills: ["SQL"],
      preferredSkills: [],
      organizationId: 8,
      isActive: true,
      applicationDeadline: null,
    }),
  };
  service.users = { findOneBy: async () => ({ id: 42 }) };
  service.candidateProfiles = {
    findOneBy: async () => ({
      userId: 42,
      skills: "[]",
      desiredJobTitles: [],
      experience: [],
      headline: "",
    }),
  };
  service.candidateMatchReviews = { upsert: async () => assert.fail() };

  await assert.rejects(
    service.saveCandidateMatchReview(
      { id: 7 },
      11,
      {
        candidateUserId: 42,
        decision: "not_relevant",
        reason: "No role relevance",
      },
    ),
    /Only candidates returned by the current match signals/,
  );
});
