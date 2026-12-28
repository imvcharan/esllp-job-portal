const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  ConflictException,
  NotFoundException,
} = require("@nestjs/common");
const { SupportCasesService } = require("../dist/support/support-cases.service.js");
const { SupportCaseStatus } = require("../dist/support/support-case.entity.js");

test("customer support reads are restricted to the requester and hide internal notes", async () => {
  const calls = [];
  const supportCase = { id: 8, requesterUserId: 3, status: SupportCaseStatus.OPEN };
  const service = new SupportCasesService(
    {
      findOneBy: async (where) => {
        calls.push(["case", where]);
        return where.requesterUserId === 3 ? supportCase : null;
      },
    },
    {
      find: async (options) => {
        calls.push(["messages", options]);
        return [{ id: 1, caseId: 8, isInternal: false, body: "Reply" }];
      },
    },
    {},
    {},
    {},
  );

  const result = await service.getMine(3, 8);
  assert.equal(result.id, 8);
  assert.deepEqual(calls[0], ["case", { id: 8, requesterUserId: 3 }]);
  assert.deepEqual(calls[1][1].where, { caseId: 8, isInternal: false });
  await assert.rejects(service.getMine(4, 8), NotFoundException);
});

test("customers cannot add internal notes or reply to a closed case", async () => {
  const supportCase = { id: 8, requesterUserId: 3, status: SupportCaseStatus.CLOSED };
  const repositories = new Map([
    [
      require("../dist/support/support-case.entity.js").SupportCase,
      { findOne: async () => supportCase, save: async (value) => value },
    ],
    [
      require("../dist/support/support-case-message.entity.js").SupportCaseMessage,
      { save: async (value) => value },
    ],
  ]);
  const service = new SupportCasesService(
    {},
    {},
    {},
    { transaction: (callback) => callback({ getRepository: (entity) => repositories.get(entity) }) },
    { record: async () => {} },
  );

  supportCase.status = SupportCaseStatus.OPEN;
  await assert.rejects(
    service.addMineMessage(
      { id: 3 },
      8,
      { body: "Please reopen this", internal: true },
    ),
    BadRequestException,
  );
  supportCase.status = SupportCaseStatus.CLOSED;
  await assert.rejects(
    service.addMineMessage(
      { id: 3 },
      8,
      { body: "I still need help" },
    ),
    ConflictException,
  );
});
