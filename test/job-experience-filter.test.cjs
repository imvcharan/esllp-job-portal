const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  jobExperienceFilterSql,
  matchesJobExperienceLevel,
} = require("../dist/jobs/job-experience-filter.js");

test("experience filters group ranges by their stated upper bound", () => {
  assert.equal(matchesJobExperienceLevel("0-2 years", "early"), true);
  assert.equal(matchesJobExperienceLevel("1-3 years", "early"), false);
  assert.equal(matchesJobExperienceLevel("1-3 years", "mid"), true);
  assert.equal(matchesJobExperienceLevel("3-5 years", "mid"), false);
  assert.equal(matchesJobExperienceLevel("3-5 years", "senior"), true);
  assert.equal(matchesJobExperienceLevel("5+ years", "senior"), true);
  assert.equal(matchesJobExperienceLevel("Not specified", "early"), false);
});

test("search SQL and alert filtering share the same experience boundaries", () => {
  const early = jobExperienceFilterSql("job.experience", "early");
  const mid = jobExperienceFilterSql("job.experience", "mid");
  const senior = jobExperienceFilterSql("job.experience", "senior");

  assert.match(early, /<= 2$/);
  assert.match(mid, />= 3 AND .*<= 4$/);
  assert.match(senior, />= 5$/);
});
