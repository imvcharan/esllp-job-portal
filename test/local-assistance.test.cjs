const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  analyzeSkillGap,
  candidateSearchSuggestions,
  interviewQuestionDrafts,
  jobDescriptionOutline,
  resumeImprovementSuggestions,
  reviewJobDescription,
} = require("../dist/intelligence/local-assistance.js");

test("skill gaps normalize known aliases and separate required from preferred coverage", () => {
  assert.deepEqual(
    analyzeSkillGap(
      [" TS ", "react.js", "postgres"],
      ["typescript", "React", "React Native"],
      ["PostgreSQL", "Cloud", "React"],
    ),
    {
      requiredSkills: ["typescript", "React", "React Native"],
      matchedSkills: ["typescript", "React"],
      missingSkills: ["React Native"],
      coveragePercent: 67,
      preferredSkills: ["PostgreSQL", "Cloud"],
      matchedPreferredSkills: ["PostgreSQL"],
      missingPreferredSkills: ["Cloud"],
      preferredCoveragePercent: 50,
    },
  );
  assert.equal(analyzeSkillGap(["SQL"], []).coveragePercent, null);
  assert.equal(
    analyzeSkillGap(["SQL"], [], ["SQL"]).preferredCoveragePercent,
    100,
  );
});

test("resume feedback is factual, specific, and avoids inventing credentials", () => {
  const suggestions = resumeImprovementSuggestions({
    headline: "",
    summary: "Short",
    skills: [],
    experience: [{ title: "Engineer", description: "" }],
    education: [{ qualification: "Degree", institution: "" }],
  });

  assert.deepEqual(
    suggestions.map(({ code }) => code),
    ["headline", "summary", "skills", "experience-details", "education-details"],
  );
  assert.ok(
    suggestions.some(({ message }) => /can support/i.test(message)),
  );
  assert.ok(
    suggestions.some(({ message }) => /where accurate/i.test(message)),
  );
  assert.ok(
    suggestions.some(({ message }) => /where that information is available/i.test(message)),
  );
});

test("job review checks role-specific information without drafting unsupported claims", () => {
  const suggestions = reviewJobDescription({
    title: "Engineer",
    description: "A short description.",
    skills: [],
    salaryMin: null,
    salaryMax: null,
  });

  assert.deepEqual(
    suggestions.map(({ code }) => code),
    [
      "responsibilities",
      "requirements",
      "conditions",
      "specificity",
      "skills",
      "compensation",
    ],
  );
});

test("interview questions are job-related and bounded", () => {
  const questions = interviewQuestionDrafts("Data Engineer", [
    "SQL",
    "Python",
    "Cloud",
    "Spark",
  ]);
  assert.equal(questions.length, 5);
  assert.ok(questions.some(({ question }) => question.includes("SQL")));
  assert.ok(questions.every(({ rubric }) => rubric.length > 10));
  assert.ok(
    questions.every(({ question, rubric }) =>
      !/age|marital|religion/i.test(`${question} ${rubric}`),
    ),
  );
  const withPreferred = interviewQuestionDrafts(
    "Data Engineer",
    ["SQL"],
    ["Cloud"],
  );
  assert.ok(
    withPreferred.some(({ criterion }) => criterion === "Preferred: Cloud"),
  );
});

test("job description outline uses only provided title and marked placeholders", () => {
  const outline = jobDescriptionOutline("Site Reliability Engineer");
  assert.match(outline, /^Site Reliability Engineer/);
  assert.match(outline, /\[List only essential skills and experience\.\]/);
  assert.match(outline, /\[Add the salary range/);
});

test("candidate search suggestions are deduplicated and bounded", () => {
  assert.deepEqual(
    candidateSearchSuggestions({
      desiredJobTitles: ["Backend Engineer", "backend engineer"],
      skills: ["TypeScript", "PostgreSQL"],
    }),
    [
      { label: "Backend Engineer", query: "Backend Engineer" },
      { label: "Backend Developer", query: "Backend Developer" },
      { label: "API Engineer", query: "API Engineer" },
      { label: "TypeScript", query: "TypeScript" },
      { label: "PostgreSQL", query: "PostgreSQL" },
    ],
  );
});
