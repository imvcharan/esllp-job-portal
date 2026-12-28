const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  AdminInsightsService,
} = require("../dist/admin/admin-insights.service.js");

function createService(...results) {
  const calls = [];
  let resultIndex = 0;
  const service = Object.create(AdminInsightsService.prototype);
  service.applicationStatuses = {
    createQueryBuilder: () => {
      const query = {
        innerJoin: (...args) => { calls.push(["innerJoin", ...args]); return query; },
        select: (...args) => { calls.push(["select", ...args]); return query; },
        addSelect: (...args) => { calls.push(["addSelect", ...args]); return query; },
        where: (...args) => { calls.push(["where", ...args]); return query; },
        andWhere: (...args) => { calls.push(["andWhere", ...args]); return query; },
        getRawOne: async () => results[resultIndex++],
      };
      return query;
    },
  };
  return { service, calls };
}

test("hiring metrics report average time to accepted offer without claiming a hire", async () => {
  const { service, calls } = createService(
    { acceptedOffers: "4", averageDaysToAcceptance: "12.75" },
    { hires: "2", averageDaysToHire: "26.5" },
  );

  assert.deepEqual(await service.hiringMetrics(), {
    acceptedOffers: 4,
    averageDaysToAcceptance: 12.75,
    hires: 2,
    averageDaysToHire: 26.5,
  });
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("history.toStatus = 'offer_accepted'")));
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("history.fromStatus = 'offer'")));
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("history.toStatus = 'hired'")));
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("history.fromStatus = 'offer_accepted'")));
});

test("hiring metrics return zeros when no offers have been accepted", async () => {
  const { service } = createService(null, null);

  assert.deepEqual(await service.hiringMetrics(), {
    acceptedOffers: 0,
    averageDaysToAcceptance: 0,
    hires: 0,
    averageDaysToHire: 0,
  });
});

test("matching quality metrics report voluntary feedback without claiming fairness", async () => {
  const service = Object.create(AdminInsightsService.prototype);
  const calls = [];
  const feedbackQuery = {
    select(...args) {
      calls.push(["select", ...args]);
      return feedbackQuery;
    },
    addSelect(...args) {
      calls.push(["addSelect", ...args]);
      return feedbackQuery;
    },
    where(...args) {
      calls.push(["where", ...args]);
      return feedbackQuery;
    },
    andWhere(...args) {
      calls.push(["andWhere", ...args]);
      return feedbackQuery;
    },
    getRawOne: async () => ({
      helpful: "3",
      notHelpful: "1",
    }),
  };
  const auditQuery = {
    select(...args) {
      calls.push(["auditSelect", ...args]);
      return auditQuery;
    },
    where(...args) {
      calls.push(["auditWhere", ...args]);
      return auditQuery;
    },
    andWhere(...args) {
      calls.push(["auditAndWhere", ...args]);
      return auditQuery;
    },
    getRawOne: async () => ({ employerMatchViews: "7" }),
  };
  const reviewQuery = {
    select(...args) {
      calls.push(["reviewSelect", ...args]);
      return reviewQuery;
    },
    addSelect(...args) {
      calls.push(["reviewAddSelect", ...args]);
      return reviewQuery;
    },
    where(...args) {
      calls.push(["reviewWhere", ...args]);
      return reviewQuery;
    },
    getRawOne: async () => ({
      reviewCount: "4",
      followUpCount: "1",
      notRelevantCount: "2",
      reviewedCount: "1",
    }),
  };
  service.recommendationFeedback = {
    createQueryBuilder: () => feedbackQuery,
  };
  service.auditLogs = { createQueryBuilder: () => auditQuery };
  service.candidateMatchReviews = {
    createQueryBuilder: () => reviewQuery,
  };

  assert.deepEqual(await service.matchingQuality(), {
    windowDays: 30,
    candidateRecommendationFeedback: {
      helpful: 3,
      notHelpful: 1,
      feedbackCount: 4,
      helpfulPercent: 75,
    },
    employerMatchResultViews: 7,
    humanMatchReviews: {
      reviewCount: 4,
      followUpCount: 1,
      notRelevantCount: 2,
      reviewedCount: 1,
    },
    algorithm: "rules-v1",
    automatedHiringDecisions: false,
    fairnessEvaluation:
      "Not measured from user feedback. No protected traits are collected for ranking; any demographic fairness audit requires a separately approved, privacy-reviewed evaluation.",
    limitation:
      "Feedback is voluntary and self-selected; it is a quality signal, not a representative accuracy or fairness measure.",
  });
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("INTERVAL '30 days'")));
  assert.ok(calls.some(([, expression]) =>
    String(expression).includes("feedback.updatedAt")));
});
