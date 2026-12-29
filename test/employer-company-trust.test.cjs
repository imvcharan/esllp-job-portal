const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} = require("@nestjs/common");
const {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} = require("../dist/employers/organization-member.entity.js");
const { EmployersService } = require("../dist/employers/employers.service.js");
const {
  EmployerOrganization,
} = require("../dist/employers/organization.entity.js");
const {
  EmployerCompanyVerificationRequest,
} = require("../dist/employers/company-verification-request.entity.js");
const {
  EmployerCompanyVerificationDocument,
} = require("../dist/employers/company-verification-document.entity.js");
const {
  User,
  UserRole,
  EmployerApprovalStatus,
} = require("../dist/users/user.entity.js");

const activeOwnerMembership = (userId) => ({
  id: 100 + userId,
  userId,
  organizationId: 5,
  role: OrganizationMemberRole.OWNER,
  status: "active",
});

test("company profile rejects whitespace-only names after normalization", async () => {
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 5, name: "Example Corp" },
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};

  await assert.rejects(
    service.updateCompany({ id: 7 }, { name: "  " }),
    BadRequestException,
  );
});

test("company verification requests save evidence and audit the request", async () => {
  const organization = {
    id: 5,
    verificationStatus: "unsubmitted",
    verificationDetails: null,
    verificationNote: null,
    verificationRequestedAt: null,
    verifiedAt: null,
  };
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  const requests = [];
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganization
            ? {
                findOne: async () => organization,
                save: async (value) => value,
              }
            : entity === EmployerOrganizationMember
              ? { findOne: async () => activeOwnerMembership(7) }
              : {
                create: (value) => value,
                save: async (value) => {
                  const saved = { ...value, id: requests.length + 1 };
                  requests.push(saved);
                  return saved;
                },
              },
        query: async () => [],
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };

  const result = await service.requestCompanyVerification(
    { id: 7 },
    {
      legalName: "Example Corporation Limited",
      registrationNumber: "U12345KA2026PLC123456",
      jurisdiction: "India",
      evidenceUrl: "https://registry.example/company/5",
      details: "Registered with the local corporate registry.",
    },
  );

  assert.equal(result.verificationStatus, "pending");
  assert.match(organization.verificationDetails, /local corporate registry/);
  assert.equal(
    organization.verificationLegalName,
    "Example Corporation Limited",
  );
  assert.equal(requests.length, 1);
  assert.ok(organization.verificationRequestedAt instanceof Date);
  assert.equal(audits[0].action, "employer.company_verification_requested");
  await assert.rejects(
    service.requestCompanyVerification(
      { id: 7 },
      {
        legalName: "Example Corporation Limited",
        registrationNumber: "U12345KA2026PLC123456",
        jurisdiction: "India",
        evidenceUrl: "https://registry.example/company/5",
        details: "",
      },
    ),
    ConflictException,
  );
  assert.equal(requests.length, 1);
});

test("company profile updates synchronize member identity and omit billing fields", async () => {
  const organization = {
    id: 5,
    name: "Old Name",
    slug: "old-name-5",
    website: "https://old.example",
    industry: null,
    companySize: null,
    description: null,
    verificationStatus: "unsubmitted",
    verificationDetails: null,
    verificationNote: null,
    verificationRequestedAt: null,
    verifiedAt: null,
    planKey: "free",
    subscriptionStatus: "free",
    subscriptionCurrentPeriodEnd: null,
    billingTaxId: "PRIVATE-TAX-ID",
  };
  const queries = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.platformConfiguration = {
    assertTaxonomyValue: async () => {},
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganization
            ? {
                findOne: async () => organization,
                save: async (value) => value,
              }
            : entity === EmployerOrganizationMember
              ? { findOne: async () => activeOwnerMembership(7) }
            : entity.name === "Job"
              ? {
                  findBy: async () => [],
                  update: async () => {},
                }
              : null,
        query: async (...args) => queries.push(args),
      }),
  };
  service.auditService = { record: async () => {} };
  service.jobsService = { syncSearchIndex: async () => {} };

  const result = await service.updateCompany(
    { id: 7 },
    { name: "New Name", website: "https://new.example" },
  );

  assert.equal(result.name, "New Name");
  assert.equal(result.website, "https://new.example");
  assert.equal(result.billingTaxId, undefined);
  assert.match(queries[0][0], /UPDATE users/);
  assert.deepEqual(queries[0][1], [
    5,
    "New Name",
    "https://new.example",
    "Old Name",
    "https://old.example",
  ]);
});

test("company profile writes revalidate the actor role inside the transaction", async () => {
  const organization = {
    id: 5,
    name: "Example Corp",
    slug: "example-corp-5",
    website: null,
    industry: null,
    companySize: null,
    description: null,
    verificationStatus: "unsubmitted",
    planKey: "free",
    subscriptionStatus: "free",
    subscriptionCurrentPeriodEnd: null,
  };
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.ADMIN },
  });
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganization
            ? { findOne: async () => organization }
            : entity === EmployerOrganizationMember
              ? {
                  findOne: async () => ({
                    ...activeOwnerMembership(7),
                    role: OrganizationMemberRole.RECRUITER,
                  }),
                }
              : null,
      }),
  };

  await assert.rejects(
    service.updateCompany({ id: 7 }, { name: "Unauthorized change" }),
    ForbiddenException,
  );
  assert.equal(organization.name, "Example Corp");
});

test("verified company registration details can be submitted for correction", async () => {
  const organization = {
    id: 5,
    verificationStatus: "verified",
    verificationDetails: null,
    verificationNote: null,
    verificationRequestedAt: null,
    verifiedAt: new Date(),
  };
  const requests = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization)
            return {
              findOne: async () => organization,
              save: async (value) => value,
            };
          if (entity === EmployerOrganizationMember)
            return { findOne: async () => activeOwnerMembership(7) };
          if (entity === EmployerCompanyVerificationRequest)
            return {
              create: (value) => value,
              save: async (value) => {
                const saved = { ...value, id: 32 };
                requests.push(saved);
                return saved;
              },
            };
          return null;
        },
      }),
  };
  service.auditService = { record: async () => {} };

  const result = await service.requestCompanyVerification(
    { id: 7 },
    {
      legalName: "Corrected Corporation Limited",
      registrationNumber: "CORRECTED-123",
      jurisdiction: "India",
      evidenceUrl: "https://registry.example/company/5",
      details: "Corrected registration entry.",
    },
  );

  assert.equal(result.verificationStatus, "pending");
  assert.equal(organization.verifiedAt, null);
  assert.equal(requests[0].status, "pending");
});

test("changing company identity supersedes pending verification and queues evidence cleanup", async () => {
  const organization = {
    id: 5,
    name: "Old Name",
    slug: "old-name-5",
    website: "https://old.example",
    industry: null,
    companySize: null,
    description: null,
    verificationStatus: "pending",
    verificationDetails: "Pending review",
    verificationNote: null,
    verificationRequestedAt: new Date(),
    verifiedAt: null,
    planKey: "free",
    subscriptionStatus: "free",
    subscriptionCurrentPeriodEnd: null,
  };
  const request = { id: 31, organizationId: 5, status: "pending" };
  const evidence = [
    {
      id: 42,
      requestId: 31,
      storagePath: "7/company_verification/registry.pdf",
    },
  ];
  const cleanups = [];
  const audits = [];
  let requestUpdateExecuted = false;
  const updateQuery = {
    update() {
      return this;
    },
    set() {
      return this;
    },
    where() {
      return this;
    },
    andWhere() {
      return this;
    },
    execute: async () => {
      requestUpdateExecuted = true;
    },
  };
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.fileStorage = {
    enqueueCleanup: async (paths, manager) => cleanups.push({ paths, manager }),
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization) {
            return {
              findOne: async () => organization,
              save: async (value) => value,
            };
          }
          if (entity === EmployerOrganizationMember) {
            return { findOne: async () => activeOwnerMembership(7) };
          }
          if (entity === EmployerCompanyVerificationRequest) {
            return {
              findBy: async () => [request],
              createQueryBuilder: () => updateQuery,
            };
          }
          if (entity === EmployerCompanyVerificationDocument) {
            return {
              findBy: async () => evidence,
              remove: async () => {},
            };
          }
          if (entity.name === "Job") {
            return {
              findBy: async () => [],
              update: async () => {},
            };
          }
          return null;
        },
        query: async () => {},
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };
  service.jobsService = { syncSearchIndex: async () => {} };

  const result = await service.updateCompany({ id: 7 }, { name: "New Name" });

  assert.equal(result.verificationStatus, "unsubmitted");
  assert.equal(result.verificationInvalidated, true);
  assert.equal(requestUpdateExecuted, true);
  assert.deepEqual(cleanups[0].paths, [
    "7/company_verification/registry.pdf",
  ]);
  assert.equal(
    audits.find(
      ({ action }) => action === "employer.company_verification_invalidated",
    ).details.removedPendingEvidenceCount,
    1,
  );
});

test("team invitation acceptance locks and consumes the invitation atomically", async () => {
  const member = {
    id: 9,
    organizationId: 5,
    userId: null,
    email: "recruiter@example.test",
    role: OrganizationMemberRole.RECRUITER,
    status: "invited",
    invitationTokenHash: null,
    invitationExpiresAt: new Date(Date.now() + 60_000),
    organization: { id: 5, name: "Example Corp" },
  };
  const service = Object.create(EmployersService.prototype);
  const token = "single-use-token";
  member.invitationTokenHash = service.hashToken(token);
  service.assertEmployerAccess = async () => {};
  service.addNotification = async () => {};
  service.auditService = { record: async () => {} };
  let findOptions;
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) =>
          entity === EmployerOrganizationMember
            ? {
                findOne: async (options) => {
                  findOptions = options;
                  return member;
                },
                save: async (value) => value,
              }
            : null,
      }),
  };

  const result = await service.acceptTeamInvite(
    { id: 7, email: member.email },
    token,
  );

  assert.equal(findOptions.lock.mode, "pessimistic_write");
  assert.equal(member.status, "active");
  assert.equal(member.invitationTokenHash, null);
  assert.deepEqual(result, {
    organizationId: 5,
    organizationName: "Example Corp",
  });
});

test("verification documents are stored privately and return no storage path", async () => {
  const organization = { id: 5, verificationStatus: "pending" };
  const request = { id: 31, organizationId: 5, status: "pending" };
  const records = [];
  const storageCalls = [];
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization,
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.fileStorage = {
    newObjectPath: () => "7/company_verification/clean.pdf",
    upload: async (...args) => storageCalls.push(["upload", ...args]),
    markClean: async (...args) => storageCalls.push(["markClean", ...args]),
    enqueueCleanup: async (...args) =>
      storageCalls.push(["enqueueCleanup", ...args]),
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization) {
            return { findOne: async () => organization };
          }
          if (entity === EmployerOrganizationMember) {
            return { findOne: async () => activeOwnerMembership(7) };
          }
          if (entity === EmployerCompanyVerificationRequest) {
            return { findOne: async () => request };
          }
          if (entity === EmployerCompanyVerificationDocument) {
            return {
              countBy: async () => 0,
              create: (value) => value,
              save: async (value) => {
                const saved = { ...value, id: records.length + 1 };
                records.push(saved);
                return saved;
              },
            };
          }
          return null;
        },
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };

  const result = await service.uploadCompanyVerificationDocument(
    { id: 7 },
    Buffer.from("%PDF-test"),
    "C:\\private\\registry.pdf",
    "application/pdf",
    "pdf",
  );

  assert.equal(result.originalName, "C:_private_registry.pdf");
  assert.equal(result.status, "clean");
  assert.equal(result.storagePath, undefined);
  assert.equal(records[0].storagePath, "7/company_verification/clean.pdf");
  assert.equal(storageCalls[0][0], "upload");
  assert.equal(storageCalls[1][0], "markClean");
  assert.equal(audits[0].action, "employer.company_verification_document_uploaded");
});

test("company managers can delete reviewed evidence while preserving its decision", async () => {
  const document = {
    id: 42,
    organizationId: 5,
    requestId: 31,
    storagePath: "7/company_verification/reviewed.pdf",
  };
  const request = {
    id: 31,
    organizationId: 5,
    status: "rejected",
  };
  const removed = [];
  const cleanups = [];
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 5 },
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.fileStorage = {
    enqueueCleanup: async (paths, manager) =>
      cleanups.push({ paths, manager }),
  };
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization)
            return { findOne: async () => ({ id: 5 }) };
          if (entity === EmployerOrganizationMember)
            return { findOne: async () => activeOwnerMembership(7) };
          if (entity === EmployerCompanyVerificationDocument)
            return {
              findOne: async () => document,
              remove: async (value) => removed.push(value),
            };
          if (entity === EmployerCompanyVerificationRequest)
            return { findOneBy: async () => request };
          return null;
        },
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };

  assert.deepEqual(
    await service.removeCompanyVerificationDocument({ id: 7 }, 42),
    { success: true },
  );
  assert.deepEqual(removed, [document]);
  assert.deepEqual(cleanups[0].paths, [document.storagePath]);
  assert.equal(request.status, "rejected");
  assert.equal(audits[0].details.requestStatus, "rejected");
});

test("team invite revocation locks the row and clears the single-use token", async () => {
  const member = {
    id: 9,
    organizationId: 5,
    userId: null,
    email: "recruiter@example.test",
    role: OrganizationMemberRole.RECRUITER,
    status: "invited",
    invitationTokenHash: "one-time-hash",
    invitationExpiresAt: new Date(Date.now() + 60_000),
  };
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 5 },
    membership: { role: OrganizationMemberRole.OWNER },
  });
  service.requireRole = () => {};
  service.auditService = { record: async () => {} };
  let findOptions;
  const actorMembership = activeOwnerMembership(7);
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization)
            return { findOne: async () => ({ id: 5 }) };
          if (entity === EmployerOrganizationMember)
            return {
              findOne: async (options) => {
                findOptions = options;
                return options.where.userId === 7 ? actorMembership : member;
              },
              save: async (value) => value,
            };
          return null;
        },
      }),
  };

  const result = await service.updateTeamMember({ id: 7 }, 9, {
    role: "removed",
  });

  assert.equal(findOptions.lock.mode, "pessimistic_write");
  assert.equal(result.status, "removed");
  assert.equal(member.invitationTokenHash, null);
});

test("ownership transfer changes both member roles atomically and is audited", async () => {
  const owner = {
    id: 1,
    userId: 7,
    organizationId: 5,
    role: OrganizationMemberRole.OWNER,
    status: "active",
  };
  const nextOwner = {
    id: 2,
    userId: 8,
    organizationId: 5,
    role: OrganizationMemberRole.ADMIN,
    status: "active",
  };
  const members = [owner, nextOwner];
  const audits = [];
  const service = Object.create(EmployersService.prototype);
  service.getContext = async () => ({
    organization: { id: 5 },
    membership: owner,
  });
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        getRepository: (entity) => {
          if (entity === EmployerOrganization)
            return { findOne: async () => ({ id: 5 }) };
          if (entity === EmployerOrganizationMember)
            return {
              findOne: async ({ where }) =>
                where.userId === 7
                  ? owner
                  : members.find((member) => member.id === where.id) || null,
              save: async (member) => member,
            };
          if (entity === User)
            return {
              findOne: async () => ({
                id: 8,
                role: UserRole.EMPLOYER,
                isActive: true,
                emailVerified: true,
                employerApprovalStatus: EmployerApprovalStatus.APPROVED,
              }),
            };
          return null;
        },
      }),
  };
  service.auditService = {
    record: async (entry) => audits.push(entry),
  };

  const result = await service.transferOrganizationOwnership(
    { id: 7 },
    nextOwner.id,
  );

  assert.equal(owner.role, OrganizationMemberRole.ADMIN);
  assert.equal(nextOwner.role, OrganizationMemberRole.OWNER);
  assert.equal(result.newOwnerMemberId, nextOwner.id);
  assert.equal(audits[0].action, "employer.organization_ownership_transferred");
});
