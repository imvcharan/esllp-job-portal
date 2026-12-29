const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ConflictException } = require("@nestjs/common");
const {
  AdminEmployersController,
} = require("../dist/admin/admin-employers.controller.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");
const {
  EmployerCompanyVerificationRequest,
} = require("../dist/employers/company-verification-request.entity.js");
const {
  UserNotification,
} = require("../dist/employers/user-notification.entity.js");
const {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} = require("../dist/employers/organization-member.entity.js");
const { User, UserRole, EmployerApprovalStatus } = require("../dist/users/user.entity.js");

test("company verification is locked and audited in the same transaction", async () => {
  const organization = {
    id: 12,
    name: "Example Company",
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
  const verificationRequest = {
    id: 31,
    organizationId: 12,
    status: "pending",
    requestedByUserId: 55,
    reviewNote: null,
    reviewedAt: null,
    reviewedByUserId: null,
  };
  const requestRepository = {
    findOne: async () => verificationRequest,
    save: async (value) => value,
  };
  const notifications = [];
  const notificationRepository = {
    create: (value) => value,
    save: async (value) => notifications.push(value),
  };
  const manager = {
    getRepository: (entity) =>
      entity === EmployerOrganization
        ? repository
        : entity === EmployerCompanyVerificationRequest
          ? requestRepository
          : entity === UserNotification
            ? notificationRepository
          : null,
  };
  const controller = new AdminEmployersController(
    {},
    { manager: { transaction: (callback) => callback(manager) } },
    {
      record: async (entry, transactionManager) => {
        calls.push(["audit", entry, transactionManager]);
      },
    },
    undefined,
  );

  const result = await controller.reviewCompanyVerification(
    12,
    { status: "verified", reason: "Public registration evidence checked." },
    { id: 7 },
  );
  assert.equal(result.verificationStatus, "verified");
  assert.equal(verificationRequest.status, "verified");
  assert.equal(verificationRequest.reviewedByUserId, 7);
  assert.equal(calls[0][1].lock.mode, "pessimistic_write");
  assert.equal(calls[1][1].action, "admin.company_verification_verified");
  assert.equal(calls[1][2], manager);
  assert.deepEqual(notifications[0], {
    userId: 55,
    type: "company_verification_verified",
    title: "Company verification verified",
    message: "Example Company: Public registration evidence checked.",
    link: "/#dashboard/company",
    readAt: null,
  });

  test("admin ownership recovery only targets eligible active employer members", async () => {
    const organization = { id: 12, name: "Example Company" };
    const targetUser = {
      id: 8,
      role: UserRole.EMPLOYER,
      isActive: true,
      emailVerified: true,
      employerApprovalStatus: EmployerApprovalStatus.APPROVED,
    };
    const target = {
      id: 30,
      organizationId: 12,
      userId: 8,
      email: "admin@example.test",
      role: OrganizationMemberRole.ADMIN,
      status: "active",
    };
    const previousOwner = {
      id: 20,
      organizationId: 12,
      userId: 7,
      role: OrganizationMemberRole.OWNER,
      status: "active",
    };
    const records = [];
    const members = {
      findOne: async () => target,
      find: async () => [previousOwner],
      save: async (value) => value,
    };
    const manager = {
      getRepository: (entity) =>
        entity === EmployerOrganization
          ? { findOne: async () => organization }
          : entity === EmployerOrganizationMember
            ? members
            : entity === User
              ? { findOne: async () => targetUser }
              : entity === UserNotification
                ? {
                    create: (value) => value,
                    save: async () => {},
                  }
              : null,
    };
    const controller = new AdminEmployersController(
      {},
      { manager: { transaction: (callback) => callback(manager) } },
      { record: async (entry) => records.push(entry) },
      undefined,
    );

    const result = await controller.recoverOrganizationOwnership(
      12,
      { memberId: 30 },
      { id: 1 },
    );

    assert.equal(previousOwner.role, OrganizationMemberRole.ADMIN);
    assert.equal(target.role, OrganizationMemberRole.OWNER);
    assert.equal(result.email, "admin@example.test");
    assert.equal(records[0].action, "admin.organization_ownership_recovered");
    target.role = OrganizationMemberRole.ADMIN;
    targetUser.employerApprovalStatus = EmployerApprovalStatus.REJECTED;
    await assert.rejects(
      controller.recoverOrganizationOwnership(12, { memberId: 30 }, { id: 1 }),
      /active, email-verified, approved employer member/,
    );
  });
  await assert.rejects(
    controller.reviewCompanyVerification(
      12,
      { status: "rejected", reason: "Already reviewed." },
      { id: 8 },
    ),
    ConflictException,
  );
});
