const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateNotificationsService,
} = require("../dist/users/candidate-notifications.service.js");

test("candidate notifications include unread totals and cap extreme offsets", async () => {
  const calls = [];
  const service = new CandidateNotificationsService({
    findAndCount: async (options) => {
      calls.push(options);
      return [[], 12_000];
    },
    countBy: async (criteria) =>
      criteria.readAt ? 7 : 12_000,
  });

  const result = await service.list({ id: 4 }, 900_000);

  assert.equal(result.page, 401);
  assert.equal(result.limit, 25);
  assert.equal(result.total, 12_000);
  assert.equal(result.unreadCount, 7);
  assert.equal(result.maxPage, 401);
  assert.equal(calls[0].skip, 10_000);
  assert.equal(calls[0].where.userId, 4);
});

test("mark-all-read only updates unread notifications owned by the candidate", async () => {
  let criteria;
  let update;
  const service = new CandidateNotificationsService({
    update: async (where, values) => {
      criteria = where;
      update = values;
      return { affected: 2 };
    },
  });

  assert.deepEqual(await service.markAllRead({ id: 4 }), { success: true });
  assert.equal(criteria.userId, 4);
  assert.equal(criteria.readAt._type, "isNull");
  assert.ok(update.readAt instanceof Date);
});
