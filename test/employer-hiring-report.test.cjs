const assert = require("node:assert/strict");
const { test } = require("node:test");
const { EmployersService } = require("../dist/employers/employers.service.js");

test("hiring report attributes interview and hire conversion by source and campaign", async () => {
  const calls = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 21 },
    membership: { role: "recruiter" },
  });
  service.requireRole = () => undefined;
  service.jobs = { findOneBy: async () => null };
  service.platformConfiguration = {
    get: async () => ({
      applicationStages: [
        { key: "submitted", label: "Submitted", transitions: [] },
        { key: "phone_screen", label: "Phone screen", transitions: [] },
        { key: "interview", label: "Interview", transitions: [] },
        { key: "rejected", label: "Rejected", transitions: [] },
      ],
    }),
  };
  service.dataSource = {
    query: async (sql, parameters) => {
      calls.push({ sql, parameters });
      if (sql.includes("source_attribution ->>")) {
        return [
          {
            source: "linkedin",
            medium: "paid-social",
            campaign: "spring-launch",
            applicants: "10",
            interviews: "4",
            hires: "2",
            averageDaysToHire: "20.5",
          },
          {
            source: "unknown",
            medium: "unknown",
            campaign: "unknown",
            applicants: "2",
            interviews: "0",
            hires: "0",
            averageDaysToHire: null,
          },
        ];
      }
      if (sql.includes("SELECT stage AS status")) {
        return [
          { status: "interview", count: "4" },
          { status: "rejected", count: "2" },
          { status: "phone_screen", count: "8" },
          { status: "submitted", count: "12" },
        ];
      }
      if (sql.includes('"averageDaysToHire"')) {
        return [
          {
            hired: "2",
            averageDaysToHire: "20.5",
            medianDaysToHire: "18",
          },
        ];
      }
      if (sql.includes('"assignedCount"')) return [];
      if (sql.includes("candidate_response")) return [];
      return [{ total: "12" }];
    },
  };

  const report = await service.hiringReport(
    { id: 8 },
    { from: "2026-01-01", to: "2026-01-31" },
  );

  assert.deepEqual(report.sourcePerformance, [
    {
      source: "linkedin",
      medium: "paid-social",
      campaign: "spring-launch",
      applicants: 10,
      interviews: 4,
      hires: 2,
      averageDaysToHire: 20.5,
      interviewRate: 40,
      hireRate: 20,
    },
    {
      source: "unknown",
      medium: "unknown",
      campaign: "unknown",
      applicants: 2,
      interviews: 0,
      hires: 0,
      averageDaysToHire: null,
      interviewRate: 0,
      hireRate: 0,
    },
  ]);
  assert.deepEqual(
    report.funnel.map((entry) => entry.status),
    ["submitted", "phone_screen", "interview", "rejected"],
  );
  const sourceQuery = calls.find(({ sql }) =>
    sql.includes("source_attribution ->>"),
  );
  assert.ok(sourceQuery.sql.includes("job.organization_id = $4"));
  assert.ok(sourceQuery.sql.includes("LIMIT 100"));
  assert.deepEqual(sourceQuery.parameters, [
    "2026-01-01",
    "2026-01-31",
    null,
    21,
    [
      "submitted",
      "phone_screen",
      "interview",
      "rejected",
      "offer_accepted",
      "offer_declined",
      "hired",
      "withdrawn",
      "withdrawal_requested",
    ],
  ]);
});
