const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateSavedSearchesService,
} = require("../dist/users/candidate-saved-searches.service.js");

function createService(searches) {
  return new CandidateSavedSearchesService(
    { findBy: async () => searches },
    { record: async () => {} },
  );
}

function withTransaction(repository) {
  return {
    ...repository,
    manager: {
      transaction: async (callback) =>
        callback({
          query: async () => [],
          getRepository: () => repository,
        }),
    },
  };
}

test("saved-search skill filters match job skills case-insensitively", async () => {
  const matchingSearch = {
    emailAlerts: true,
    query: "",
    location: "",
    filters: { skill: "script" },
  };
  const nonMatchingSearch = {
    emailAlerts: true,
    query: "",
    location: "",
    filters: { skill: "Java" },
  };
  const service = createService([matchingSearch, nonMatchingSearch]);

  const result = await service.matchingForJob({
    title: "Frontend developer",
    company: "Example",
    location: "Remote",
    skills: ["TypeScript", "React"],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: null,
    createdAt: new Date(),
  });

  assert.deepEqual(result, [matchingSearch]);
});

test("saved-search keywords also match structured job skills", async () => {
  const matchingSearch = {
    emailAlerts: true,
    query: "react",
    location: "",
    filters: {},
  };
  const service = createService([matchingSearch]);

  const result = await service.matchingForJob({
    title: "Frontend developer",
    company: "Example",
    location: "Remote",
    skills: ["React"],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: null,
    createdAt: new Date(),
  });

  assert.deepEqual(result, [matchingSearch]);
});

test("saved alerts match search-style AND keywords, range overlap, and categories", async () => {
  const search = {
    emailAlerts: true,
    query: "senior react",
    location: "",
    filters: {
      category: "Engineering",
      industry: "Technology",
      minimumSalary: 75_000,
      salaryCurrency: "INR",
      salaryPeriod: "year",
    },
  };
  const service = createService([search]);

  const result = await service.matchingForJob({
    title: "Senior engineer",
    company: "Example",
    location: "Bengaluru",
    description: "",
    skills: ["React"],
    experience: "3-5 years",
    category: "Engineering",
    industry: "Technology",
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: 50_000,
    salaryMax: 100_000,
    createdAt: new Date(),
  });

  assert.deepEqual(result, [search]);
});

test("saved-alert experience ranges use the same upper-bound bands as public search", async () => {
  const search = {
    emailAlerts: true,
    query: "",
    location: "",
    filters: { experience: "early" },
  };
  const service = createService([search]);
  const job = {
    title: "Engineer",
    company: "Example",
    location: "Pune",
    skills: [],
    experience: "1-3 years",
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: null,
    createdAt: new Date(),
  };

  assert.deepEqual(await service.matchingForJob(job), []);
  search.filters.experience = "mid";
  assert.deepEqual(await service.matchingForJob(job), [search]);
});

test("saved Remote searches match remote workplace type even when a city is listed", async () => {
  const search = {
    emailAlerts: true,
    query: "",
    location: "Remote",
    filters: {},
  };
  const service = createService([search]);
  const baseJob = {
    title: "Engineer",
    company: "Example",
    skills: [],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: null,
    createdAt: new Date(),
  };

  assert.deepEqual(
    await service.matchingForJob({
      ...baseJob,
      location: "Bengaluru",
      workplaceType: "remote",
    }),
    [search],
  );
  assert.deepEqual(
    await service.matchingForJob({
      ...baseJob,
      location: "Remote",
      workplaceType: "onsite",
    }),
    [],
  );
});

test("saved alerts match salary ranges with only an advertised maximum", async () => {
  const search = {
    emailAlerts: true,
    query: "",
    location: "",
    filters: { minimumSalary: 75_000 },
  };
  const service = createService([search]);

  const result = await service.matchingForJob({
    title: "Engineer",
    company: "Example",
    location: "Remote",
    skills: [],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: null,
    salaryMax: 90_000,
    createdAt: new Date(),
  });

  assert.deepEqual(result, [search]);
});

test("saved salary ranges match overlapping advertised ranges", async () => {
  const search = {
    emailAlerts: true,
    query: "",
    location: "",
    filters: { minimumSalary: 70_000, maximumSalary: 100_000 },
  };
  const service = createService([search]);

  const matching = await service.matchingForJob({
    title: "Engineer",
    company: "Example",
    location: "Remote",
    skills: [],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: 50_000,
    salaryMax: 80_000,
    createdAt: new Date(),
  });
  const nonMatching = await service.matchingForJob({
    title: "Engineer",
    company: "Example",
    location: "Remote",
    skills: [],
    experience: null,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    salaryMin: 110_000,
    salaryMax: 130_000,
    createdAt: new Date(),
  });

  assert.deepEqual(matching, [search]);
  assert.deepEqual(nonMatching, []);
});

test("saved-search skill filters can be cleared through the update endpoint", async () => {
  const savedSearch = {
    id: 8,
    userId: 3,
    name: "Frontend roles",
    query: "",
    location: "",
    filters: { skill: "React", category: "Engineering" },
    emailAlerts: true,
  };
  const service = new CandidateSavedSearchesService(
    {
      findOneBy: async () => savedSearch,
      save: async (value) => value,
    },
    { record: async () => {} },
  );

  const result = await service.update({ id: 3 }, 8, { skill: "" });

  assert.deepEqual(result.filters, { category: "Engineering" });
});

test("saved-search updates clear filters and reject blank names", async () => {
  const savedSearch = {
    id: 8,
    userId: 3,
    name: "Frontend roles",
    query: "React",
    location: "",
    filters: {
      skill: "React",
      category: "Engineering",
      minimumSalary: 75_000,
      freshnessDays: 30,
    },
    emailAlerts: true,
  };
  const service = new CandidateSavedSearchesService(
    {
      findOneBy: async () => savedSearch,
      countBy: async () => 0,
      save: async (value) => value,
      create: (value) => value,
    },
    { record: async () => {} },
  );

  const updated = await service.update({ id: 3 }, 8, {
    skill: null,
    category: null,
    minimumSalary: null,
    freshnessDays: null,
  });
  assert.deepEqual(updated.filters, {});
  await assert.rejects(
    service.create({ id: 3 }, { name: "   " }),
    /Search name cannot be empty/,
  );
});

test("saved-search creation omits null fields used to clear default filters", async () => {
  const service = new CandidateSavedSearchesService(
    withTransaction({
      countBy: async () => 0,
      create: (value) => value,
      save: async (value) => value,
    }),
    { record: async () => {} },
  );

  const saved = await service.create(
    { id: 3 },
    {
      name: "All current jobs",
      minimumSalary: null,
      maximumSalary: null,
      freshnessDays: null,
    },
  );

  assert.deepEqual(saved.filters, {});
});

test("concurrent saved-search creation serializes the 25-search limit", async () => {
  let count = 24;
  let transactionTail = Promise.resolve();
  const lockKeys = [];
  const repository = {
    create: (value) => value,
    countBy: async () => count,
    save: async (value) => {
      count += 1;
      return value;
    },
  };
  const service = new CandidateSavedSearchesService(
    {
      manager: {
        transaction: (callback) => {
          const transaction = transactionTail.then(() =>
            callback({
              query: async (_sql, parameters) => lockKeys.push(parameters[0]),
              getRepository: () => repository,
            }),
          );
          transactionTail = transaction.catch(() => {});
          return transaction;
        },
      },
    },
    { record: async () => {} },
  );

  const results = await Promise.allSettled([
    service.create({ id: 3 }, { name: "Search 1" }),
    service.create({ id: 3 }, { name: "Search 2" }),
  ]);

  assert.equal(results.filter(({ status }) => status === "fulfilled").length, 1);
  assert.equal(results.filter(({ status }) => status === "rejected").length, 1);
  assert.equal(count, 25);
  assert.deepEqual(lockKeys, [
    "candidate-saved-search-limit:3",
    "candidate-saved-search-limit:3",
  ]);
});
