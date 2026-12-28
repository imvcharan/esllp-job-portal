const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ConflictException } = require("@nestjs/common");
const {
  AdminEmployersController,
} = require("../dist/admin/admin-employers.controller.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");

test("company verification is locked and audited in the same transaction", async () => {
  const organization = {
    id: 12,
    verificationStatus: "pending",
    verificationNote: null,
    verifiedAt: null,
  };
  const calls = [];
  const repository = {
    findOne: async (options) => {
      calls.push(["findOne", options]);
      return organization;
    },
    save: async (value) => value,
  };
  const manager = { getRepository: (entity) => entity === EmployerOrganization ? repository : null };
  const controller = new AdminEmployersController(
    {},
    { manager: { transaction: (callback) => callback(manager) } },
    {
      record: async (entry, transactionManager) => {
        calls.push(["audit", entry, transactionManager]);
      },
    },
  );

  const result = await controller.reviewCompanyVerification(
    12,
    { status: "verified", reason: "Public registration evidence checked." },
    { id: 7 },
  );
  assert.equal(result.verificationStatus, "verified");
  assert.equal(calls[0][1].lock.mode, "pessimistic_write");
  assert.equal(calls[1][1].action, "admin.company_verification_verified");
  assert.equal(calls[1][2], manager);
  await assert.rejects(
    controller.reviewCompanyVerification(
      12,
      { status: "rejected", reason: "Already reviewed." },
      { id: 8 },
    ),
    ConflictException,
  );
});
