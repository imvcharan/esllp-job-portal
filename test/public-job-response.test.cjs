const assert = require("node:assert/strict");
const { test } = require("node:test");
const { toPublicJobResponse } = require("../dist/jobs/public-job-response.js");

test("public job responses allowlist listing fields and redact internal application data", () => {
  const response = toPublicJobResponse({
    id: 8,
    title: "Engineer",
    company: "Example",
    location: "Remote",
    category: "Engineering",
    industry: "Technology",
    skills: ["TypeScript"],
    preferredSkills: [],
    workplaceType: "remote",
    employmentType: "full-time",
    salaryMin: 100,
    salaryMax: 200,
    salaryCurrency: "INR",
    salaryPeriod: "year",
    applicationDeadline: null,
    numberOfOpenings: 1,
    experience: "3-4 years",
    description: "Build useful software.",
    applicationQuestions: [
      {
        id: "q1",
        question: "Can you work remotely?",
        required: true,
        type: "yes-no",
        options: ["Yes", "No"],
        eligibilityCheck: true,
        ineligibleAnswer: "No",
      },
    ],
    requiredDocuments: [
      {
        id: "resume",
        label: "Resume",
        required: true,
        storageKey: "private/document/key",
      },
    ],
    organizationId: 12,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    featuredPlacementTypes: ["homepage"],
    moderationNotes: "Internal review",
    paymentStatus: "paid",
  });

  assert.deepEqual(response.applicationQuestions, [
    {
      id: "q1",
      question: "Can you work remotely?",
      required: true,
      type: "yes-no",
      options: ["Yes", "No"],
      eligibilityCheck: true,
    },
  ]);
  assert.deepEqual(response.requiredDocuments, [
    { id: "resume", label: "Resume", required: true },
  ]);
  assert.equal(response.featuredPlacementTypes[0], "homepage");
  assert.equal("moderationNotes" in response, false);
  assert.equal("paymentStatus" in response, false);
});
