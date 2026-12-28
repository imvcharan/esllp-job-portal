const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  CandidateInterviewsService,
} = require("../dist/users/candidate-interviews.service.js");
const {
  EmployerInterviewParticipant,
} = require("../dist/employers/employer-interview-participant.entity.js");
const {
  EmployerInterview,
} = require("../dist/employers/employer-interview.entity.js");

test("candidate interview list is scoped to the signed-in candidate and excludes employer notes", async () => {
  const conditions = [];
  const interview = {
    id: 12,
    startsAt: new Date("2026-12-01T10:00:00Z"),
    durationMinutes: 45,
    roundName: "Technical interview",
    roundNumber: 2,
    location: "Video call",
    meetingUrl: "https://meet.example.test/room",
    status: "scheduled",
    notes: "Internal hiring notes",
    createdAt: new Date("2026-11-12T10:00:00Z"),
    application: {
      userId: 7,
      job: { id: 3, title: "Engineer", company: "Example" },
    },
  };
  const query = {
    innerJoinAndSelect() {
      return this;
    },
    where(expression, values) {
      conditions.push({ expression, values });
      return this;
    },
    orderBy() {
      return this;
    },
    addOrderBy() {
      return this;
    },
    skip(value) {
      this.offset = value;
      return this;
    },
    take(value) {
      this.pageSize = value;
      return this;
    },
    getManyAndCount: async () => [[interview], 3],
  };
  const service = new CandidateInterviewsService({
    createQueryBuilder: () => query,
  });
  const result = await service.listForCandidate({ id: 7 }, 2, 1);

  assert.deepEqual(conditions[0].values, { userId: 7 });
  assert.equal(result.items[0].job.title, "Engineer");
  assert.equal(result.items[0].meetingUrl, interview.meetingUrl);
  assert.equal(result.items[0].roundName, "Technical interview");
  assert.equal(result.items[0].roundNumber, 2);
  assert.equal(result.page, 2);
  assert.equal(result.limit, 1);
  assert.equal(result.total, 3);
  assert.equal(result.maxPage, 3);
  assert.equal(result.hasMore, true);
  assert.equal("notes" in result.items[0], false);
});

test("candidate interview responses lock the interview and notify only once", async () => {
  const interview = {
    id: 12,
    startsAt: new Date(Date.now() + 60_000),
    status: "scheduled",
    candidateResponse: "pending",
    scheduledByUserId: 9,
    application: {
      userId: 7,
      job: { title: "Engineer" },
    },
  };
  let lockMode;
  const notifications = [];
  const interviewRepository = {
    createQueryBuilder() {
      const query = {
        innerJoinAndSelect() {
          return query;
        },
        where() {
          return query;
        },
        andWhere() {
          return query;
        },
        setLock(mode) {
          lockMode = mode;
          return query;
        },
        getOne: async () => interview,
      };
      return query;
    },
    save: async (entity) => entity,
  };
  const notificationRepository = {
    create: (entity) => entity,
    save: async (entities) => notifications.push(...[].concat(entities)),
  };
  const participantRepository = {
    find: async () => [{ interviewId: 12, userId: 10 }],
  };
  const manager = {
    getRepository(entity) {
      if (entity === EmployerInterview) return interviewRepository;
      if (entity === EmployerInterviewParticipant) return participantRepository;
      return notificationRepository;
    },
  };
  const service = new CandidateInterviewsService({
    manager: {
      transaction: async (callback) => callback(manager),
    },
  });

  assert.deepEqual(
    await service.respond(
      { id: 7, displayName: "Candidate", email: "candidate@example.test" },
      12,
      {
        response: "reschedule_requested",
        note: "Tuesday after 2 PM in Asia/Kolkata",
      },
    ),
    { success: true, response: "reschedule_requested" },
  );
  assert.equal(lockMode, "pessimistic_write");
  assert.equal(interview.candidateResponse, "reschedule_requested");
  assert.equal(
    interview.candidateResponseNote,
    "Tuesday after 2 PM in Asia/Kolkata",
  );
  assert.equal(notifications.length, 2);
  assert.deepEqual(
    notifications.map(({ userId }) => userId),
    [9, 10],
  );
  assert.match(notifications[0].message, /Tuesday after 2 PM/);

  await service.respond(
    { id: 7 },
    12,
    { response: "reschedule_requested" },
  );
  assert.equal(notifications.length, 2);
  await assert.rejects(
    service.respond({ id: 7 }, 12, { response: "declined" }),
    /already responded/,
  );
});
