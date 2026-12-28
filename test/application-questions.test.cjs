const assert = require("node:assert/strict");
const { test } = require("node:test");
const { BadRequestException } = require("@nestjs/common");
const {
  collectApplicationAnswers,
} = require("../dist/users/application-questions.js");
const { EmployersService } = require("../dist/employers/employers.service.js");

const questions = [
  { id: "q1", question: "Why are you interested?", required: true },
  { id: "q2", question: "When can you start?", required: false },
];

test("application answers are normalized and retain their question snapshot", () => {
  assert.deepEqual(
    collectApplicationAnswers(questions, {
      q1: "  I enjoy the work.  ",
      q2: " Next month ",
    }),
    [
      {
        id: "q1",
        question: "Why are you interested?",
        required: true,
        type: "text",
        answer: "I enjoy the work.",
      },
      {
        id: "q2",
        question: "When can you start?",
        required: false,
        type: "text",
        answer: "Next month",
      },
    ],
  );
});

test("application answers reject missing required, unknown, and oversized values", () => {
  assert.throws(
    () => collectApplicationAnswers(questions, {}),
    BadRequestException,
  );
  assert.throws(
    () => collectApplicationAnswers(questions, { q1: "Ready", extra: "No" }),
    BadRequestException,
  );
  assert.throws(
    () => collectApplicationAnswers(questions, { q1: "a".repeat(2001) }),
    BadRequestException,
  );
});

test("employer job questions must have unique non-empty identifiers and prompts", () => {
  const service = Object.create(EmployersService.prototype);
  assert.deepEqual(
    service.normalizeApplicationQuestions([
      { id: "q1", question: "  Why?  ", required: true },
    ]),
    [{ id: "q1", question: "Why?", required: true, type: "text" }],
  );
  assert.throws(
    () =>
      service.normalizeApplicationQuestions([
        { id: "q1", question: "First", required: true },
        { id: "q1", question: "Second", required: false },
      ]),
    /unique/,
  );
});

test("structured screening questions validate choices and flag configured ineligible answers", () => {
  const configured = [
    {
      id: "eligible",
      question: "Are you authorized to work here?",
      required: true,
      type: "yes_no",
      eligibilityCheck: true,
      ineligibleAnswer: "no",
    },
    {
      id: "location",
      question: "Preferred office?",
      required: true,
      type: "single_choice",
      options: ["North", "South"],
    },
  ];

  assert.deepEqual(
    collectApplicationAnswers(configured, {
      eligible: "no",
      location: "North",
    }).map(({ id, eligibilityReview }) => ({ id, eligibilityReview })),
    [
      { id: "eligible", eligibilityReview: true },
      { id: "location", eligibilityReview: undefined },
    ],
  );
  assert.throws(
    () =>
      collectApplicationAnswers(configured, {
        eligible: "yes",
        location: "West",
      }),
    /listed answers/,
  );
});
