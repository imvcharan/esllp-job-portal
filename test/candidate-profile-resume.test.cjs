const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  ServiceUnavailableException,
} = require("@nestjs/common");
const {
  CandidateProfileService,
} = require("../dist/users/candidate-profile.service.js");
const {
  CandidateProfile,
} = require("../dist/users/candidate-profile.entity.js");
const {
  CandidateResumeVersion,
} = require("../dist/users/candidate-resume-version.entity.js");
const { User } = require("../dist/users/user.entity.js");

function createRestoreService(scanStatus) {
  const profile = {
    userId: 8,
    headline: "",
    location: "",
    preferredLocations: [],
    phone: "",
    summary: "",
    skills: "[]",
    desiredJobTitles: [],
    employmentTypes: [],
    workplaceTypes: [],
    experience: [],
    education: [],
    certifications: [],
    salaryPreferences: {},
    profileVisibility: "private",
    publicProfileEnabled: false,
    allowRecruiterContact: false,
    allowRecruiterResumeAccess: false,
    resumeBuilder: {},
    links: { linkedin: "", portfolio: "", github: "" },
    resumePath: null,
    resumeFileName: null,
  };
  const version = {
    id: 12,
    userId: 8,
    storagePath: "8/resume/previous.pdf",
    fileName: "previous.pdf",
    mimeType: "application/pdf",
    parsedText: "Previous resume",
    createdAt: new Date(),
  };
  let accountLookups = 0;
  const accounts = {
    findOneBy: async () => {
      accountLookups += 1;
      return {
        id: 8,
        isActive: true,
        displayName: "Candidate",
        email: "candidate@example.test",
      };
    },
  };
  const profiles = {
    findOneBy: async () => profile,
    findOne: async () => profile,
    create: (value) => ({ ...value }),
    save: async (value) => Object.assign(profile, value),
  };
  const versions = {
    findOneBy: async () => version,
    findOne: async () => version,
    find: async () => [],
  };
  const service = new CandidateProfileService(
    {
      transaction: async (callback) =>
        callback({
          getRepository: (entity) =>
            entity === CandidateProfile ? profiles : versions,
          query: async (query) =>
            query.includes("SELECT status")
              ? scanStatus
                ? [{ status: scanStatus }]
                : []
              : [],
        }),
    },
    {
      scanStatus: async () => scanStatus,
      scanStatuses: async () => new Map(),
      lockStoragePath: async () => {},
    },
    accounts,
    profiles,
    versions,
    { record: async () => {} },
    { assertTaxonomyValue: async () => {} },
  );
  return {
    service,
    profile,
    version,
    get accountLookups() {
      return accountLookups;
    },
  };
}

test("pending, failed, and infected resume versions cannot be restored", async () => {
  for (const status of ["pending", "failed", "infected", null]) {
    const fixture = createRestoreService(status);
    await assert.rejects(
      fixture.service.restoreResumeVersion({ id: 8 }, 12),
      status === "infected" ? BadRequestException : ServiceUnavailableException,
    );
    assert.equal(fixture.accountLookups, 0);
    assert.equal(fixture.profile.resumePath, null);
  }
});

test("clean resume versions can be restored", async () => {
  const fixture = createRestoreService("clean");
  const restored = await fixture.service.restoreResumeVersion({ id: 8 }, 12);

  assert.equal(fixture.profile.resumePath, fixture.version.storagePath);
  assert.equal(restored.resumeFileName, fixture.version.fileName);
});

test("resume upload audit failure rolls back profile changes and cleans the uploaded object", async () => {
  const account = {
    id: 8,
    isActive: true,
    displayName: "Candidate",
    phoneVerified: false,
    phoneE164: null,
  };
  const profile = {
    userId: 8,
    headline: "",
    location: "",
    preferredLocations: [],
    phone: "",
    summary: "",
    skills: "[]",
    desiredJobTitles: [],
    employmentTypes: [],
    workplaceTypes: [],
    experience: [],
    education: [],
    certifications: [],
    salaryPreferences: {},
    profileVisibility: "private",
    publicProfileEnabled: false,
    allowRecruiterContact: false,
    allowRecruiterResumeAccess: false,
    resumeBuilder: {},
    links: { linkedin: "", portfolio: "", github: "" },
    resumePath: null,
    resumeFileName: null,
  };
  const versions = [];
  const removed = [];
  let auditManager;
  const users = {
    findOneBy: async () => account,
  };
  const profiles = {
    findOneBy: async () => profile,
    findOne: async () => profile,
    save: async (value) => Object.assign(profile, value),
  };
  const resumeVersions = {
    findOneBy: async () => null,
    save: async (value) => {
      versions.push(value);
      return value;
    },
  };
  const manager = {
    getRepository: (entity) =>
      entity === CandidateProfile ? profiles : resumeVersions,
    query: async (query, parameters) => {
      if (query.includes("INSERT INTO candidate_resume_versions")) {
        versions.push({
          userId: parameters[0],
          storagePath: parameters[1],
          fileName: parameters[2],
          mimeType: parameters[3],
          parsedText: parameters[4],
          contentSha256: parameters[5],
        });
        return [{ id: 1 }];
      }
      return [];
    },
  };
  const dataSource = {
    transaction: async (callback) => {
      const previousProfile = { ...profile };
      const previousVersionCount = versions.length;
      try {
        return await callback(manager);
      } catch (error) {
        Object.assign(profile, previousProfile);
        versions.length = previousVersionCount;
        throw error;
      }
    },
  };
  const storage = {
    newObjectPath: () => "8/resume/upload.pdf",
    upload: async () => {},
    markClean: async () => {},
    remove: async (path) => removed.push(path),
  };
  const service = new CandidateProfileService(
    dataSource,
    storage,
    users,
    profiles,
    resumeVersions,
    {
      record: async (_event, transactionManager) => {
        auditManager = transactionManager;
        throw new Error("audit database unavailable");
      },
    },
    { assertTaxonomyValue: async () => {} },
  );
  service.extractResumeText = async () => "Parsed resume text";

  await assert.rejects(
    service.uploadResume(
      { id: 8 },
      Buffer.from("%PDF-test"),
      "resume.pdf",
      "application/pdf",
    ),
    /audit database unavailable/,
  );

  assert.equal(auditManager, manager);
  assert.equal(profile.resumePath, null);
  assert.equal(versions.length, 0);
  assert.deepEqual(removed, ["8/resume/upload.pdf"]);
});

test("re-uploading identical resume bytes reuses the existing version", async () => {
  const content = Buffer.from("%PDF-same-content");
  const version = {
    id: 21,
    userId: 8,
    storagePath: "8/resume/original.pdf",
    fileName: "original.pdf",
    mimeType: "application/pdf",
    parsedText: "Same resume",
    contentSha256: require("node:crypto")
      .createHash("sha256")
      .update(content)
      .digest("hex"),
    createdAt: new Date(),
  };
  const profile = {
    userId: 8,
    resumePath: null,
    resumeFileName: null,
  };
  const uploaded = [];
  const markedClean = [];
  const users = {
    findOneBy: async () => ({
      id: 8,
      isActive: true,
      displayName: "Candidate",
      email: "candidate@example.test",
    }),
  };
  const profiles = {
    findOneBy: async () => profile,
    findOne: async () => profile,
    save: async (value) => Object.assign(profile, value),
  };
  const versions = {
    findOneBy: async ({ contentSha256, storagePath }) =>
      contentSha256 === version.contentSha256 ||
      storagePath === version.storagePath
        ? version
        : null,
    findOne: async () => version,
    find: async () => [version],
  };
  const manager = {
    getRepository: (entity) =>
      entity === CandidateProfile ? profiles : versions,
    query: async (query) =>
      query.includes("SELECT status") ? [{ status: "clean" }] : [],
  };
  const storage = {
    newObjectPath: () => "8/resume/duplicate.pdf",
    upload: async (...args) => uploaded.push(args),
    scanStatus: async () => "clean",
    scanStatuses: async () =>
      new Map([[version.storagePath, "clean"]]),
    markClean: async (...args) => markedClean.push(args),
    lockStoragePath: async () => {},
  };
  const service = new CandidateProfileService(
    { transaction: async (callback) => callback(manager) },
    storage,
    users,
    profiles,
    versions,
    { record: async () => {} },
    { assertTaxonomyValue: async () => {} },
  );
  service.extractResumeText = async () => "Same resume";

  const result = await service.uploadResume(
    { id: 8 },
    content,
    "another-name.pdf",
    "application/pdf",
  );

  assert.equal(result.resumeUploadReused, true);
  assert.equal(profile.resumePath, version.storagePath);
  assert.equal(profile.resumeFileName, version.fileName);
  assert.equal(uploaded.length, 0);
  assert.equal(markedClean.length, 0);
});

test("re-uploading a duplicate refreshes a version that is not clean instead of clearing its scan status", async () => {
  const content = Buffer.from("%PDF-same-content");
  const version = {
    id: 22,
    userId: 8,
    storagePath: "8/resume/old.pdf",
    fileName: "old.pdf",
    mimeType: "application/pdf",
    parsedText: "Old text",
    contentSha256: require("node:crypto")
      .createHash("sha256")
      .update(content)
      .digest("hex"),
    createdAt: new Date(),
  };
  const profile = { userId: 8, resumePath: null, resumeFileName: null };
  const profileRepository = {
    findOne: async () => profile,
    save: async (value) => Object.assign(profile, value),
  };
  const versionRepository = {
    findOneBy: async () => version,
    findOne: async () => version,
    find: async () => [version],
  };
  const markedClean = [];
  const enqueued = [];
  const queries = [];
  const manager = {
    getRepository: (entity) =>
      entity === CandidateProfile ? profileRepository : versionRepository,
    query: async (query, parameters) => {
      queries.push({ query, parameters });
      if (query.includes("INSERT INTO candidate_resume_versions")) return [];
      if (query.includes("SELECT id, storage_path")) {
        return [
          {
            id: version.id,
            storagePath: version.storagePath,
            fileName: version.fileName,
            mimeType: version.mimeType,
          },
        ];
      }
      if (query.includes("SELECT status"))
        return [{ status: "infected" }];
      return [];
    },
  };
  const service = new CandidateProfileService(
    { transaction: async (callback) => callback(manager) },
    {
      newObjectPath: () => "8/resume/refreshed.pdf",
      upload: async () => {},
      scanStatus: async () => "infected",
      lockStoragePath: async () => {},
      markClean: async (...args) => markedClean.push(args),
      enqueueCleanup: async (...args) => enqueued.push(args),
    },
    { findOneBy: async () => ({ id: 8, isActive: true }) },
    {
      findOneBy: async () => profile,
      findOne: async () => profile,
      save: async (value) => Object.assign(profile, value),
    },
    versionRepository,
    { record: async () => {} },
    { assertTaxonomyValue: async () => {} },
  );
  service.extractResumeText = async () => "Freshly parsed text";
  service.get = async () => ({ resumePath: profile.resumePath });

  const result = await service.uploadResume(
    { id: 8 },
    content,
    "replacement.pdf",
    "application/pdf",
  );

  assert.equal(result.resumeUploadReused, false);
  assert.equal(profile.resumePath, "8/resume/refreshed.pdf");
  assert.equal(markedClean.length, 1);
  assert.equal(markedClean[0][0], "8/resume/refreshed.pdf");
  assert.deepEqual(enqueued[0][0], ["8/resume/old.pdf"]);
  assert.ok(
    queries.some(({ query }) =>
      query.includes("UPDATE candidate_resume_versions"),
    ),
  );
});

test("profile update audit failure rolls back the profile and account changes", async () => {
  const account = {
    id: 8,
    isActive: true,
    displayName: "Candidate",
    phoneVerified: false,
    phoneE164: null,
  };
  const profile = {
    userId: 8,
    headline: "Old headline",
    updatedAt: new Date("2026-12-01T10:00:00.000Z"),
  };
  const users = {
    findOneBy: async () => account,
    save: async (value) => Object.assign(account, value),
  };
  const profiles = {
    findOneBy: async () => profile,
    findOne: async () => profile,
    save: async (value) => Object.assign(profile, value),
  };
  const manager = {
    getRepository: (entity) => (entity === User ? users : profiles),
    query: async () => [],
  };
  const dataSource = {
    transaction: async (callback) => {
      const previousAccount = { ...account };
      const previousProfile = { ...profile };
      try {
        return await callback(manager);
      } catch (error) {
        Object.assign(account, previousAccount);
        Object.assign(profile, previousProfile);
        throw error;
      }
    },
  };
  let auditManager;
  const service = new CandidateProfileService(
    dataSource,
    {},
    users,
    profiles,
    {},
    {
      record: async (_event, transactionManager) => {
        auditManager = transactionManager;
        throw new Error("audit database unavailable");
      },
    },
    { assertTaxonomyValue: async () => {} },
  );

  await assert.rejects(
    service.update({ id: 8 }, { displayName: "Updated candidate" }),
    /audit database unavailable/,
  );

  assert.equal(auditManager, manager);
  assert.equal(account.displayName, "Candidate");
  assert.equal(profile.headline, "Old headline");
});
