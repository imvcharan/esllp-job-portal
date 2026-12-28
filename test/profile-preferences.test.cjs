const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  matchesCandidateLocation,
  matchSalaryPreference,
} = require("../dist/jobs/profile-preferences.js");
const {
  matchesCareerEvidence,
  matchesRoleTitle,
} = require("../dist/users/candidate-profile-matching.js");

test("salary preferences keep undisclosed and partial pay eligible unless disclosed bounds conflict", () => {
  const preference = {
    minimum: 100,
    maximum: 200,
    currency: "INR",
    period: "year",
  };
  assert.equal(matchSalaryPreference({}, preference), "unknown");
  assert.equal(
    matchSalaryPreference({ salaryMin: 150, salaryCurrency: "INR", salaryPeriod: "year" }, preference),
    "unknown",
  );
  assert.equal(
    matchSalaryPreference({ salaryMax: 90, salaryCurrency: "INR", salaryPeriod: "year" }, preference),
    "incompatible",
  );
  assert.equal(
    matchSalaryPreference({ salaryMin: 201, salaryCurrency: "INR", salaryPeriod: "year" }, preference),
    "incompatible",
  );
  assert.equal(
    matchSalaryPreference({ salaryMin: 150, salaryMax: 180, salaryCurrency: "INR", salaryPeriod: "year" }, preference),
    "overlap",
  );
});

test("location preferences match whole normalized location components and remote-only work", () => {
  assert.equal(
    matchesCandidateLocation("Bengaluru / Karnataka", "hybrid", ["Bengaluru"], "Pune"),
    true,
  );
  assert.equal(
    matchesCandidateLocation("New York City", "onsite", ["New York"], ""),
    false,
  );
  assert.equal(
    matchesCandidateLocation("Remote / India", "remote", ["Remote"], ""),
    true,
  );
  assert.equal(
    matchesCandidateLocation("Remote", "hybrid", ["Remote"], ""),
    false,
  );
});

test("career evidence matching uses whole phrases from education and certifications", () => {
  const profile = {
    education: [{ qualification: "Master of Design", fieldOfStudy: "Interaction Design" }],
    certifications: [{ name: "AWS Solutions Architect" }],
  };
  assert.equal(matchesCareerEvidence(profile, "We need an AWS Solutions Architect to join."), true);
  assert.equal(matchesCareerEvidence(profile, "Position is for a masterful design engineer."), false);
  assert.equal(matchesRoleTitle("Site Reliability Engineer", "Reliability Engineer"), true);
  assert.equal(matchesRoleTitle("IT", "Site Reliability Engineer"), false);
});
