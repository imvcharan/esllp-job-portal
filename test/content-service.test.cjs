const assert = require("node:assert/strict");
const { plainToInstance } = require("class-transformer");
const { validate } = require("class-validator");
const { test } = require("node:test");
const { NotFoundException } = require("@nestjs/common");
const { ContentService } = require("../dist/content/content.service.js");
const {
  ContentEntry,
  ContentType,
} = require("../dist/content/content-entry.entity.js");
const { ContentEntryRevision } = require("../dist/content/content-entry-revision.entity.js");
const { CreateContentEntryDto } = require("../dist/content/dto/create-content-entry.dto.js");

function createService(initial = []) {
  const entries = initial;
  const revisions = [];
  const audits = [];
  const repository = {
    create: (entry) => ({ ...entry }),
    find: async (query) => {
      repository.lastFind = query;
      return entries;
    },
    findAndCount: async (query) => {
      repository.lastFindAndCount = query;
      const matched = entries.filter(
        (entry) =>
          entry.type === query.where.type &&
          entry.isPublished === query.where.isPublished &&
          (!query.where.category || entry.category === query.where.category),
      );
      return [
        matched.slice(query.skip, query.skip + query.take),
        matched.length,
      ];
    },
    createQueryBuilder: () => {
      const builder = {
        whereCalls: [],
        select() {
          return this;
        },
        where() {
          return this;
        },
        andWhere(...args) {
          this.whereCalls.push(args);
          return this;
        },
        addOrderBy() {
          return this;
        },
        orderBy() {
          return this;
        },
        skip(value) {
          this.skipValue = value;
          return this;
        },
        take(value) {
          this.takeValue = value;
          return this;
        },
        async getRawMany() {
          return [...new Set(entries.map((entry) => entry.category).filter(Boolean))]
            .sort()
            .map((category) => ({ category }));
        },
        async getManyAndCount() {
          return [entries.slice(this.skipValue, this.skipValue + this.takeValue), entries.length];
        },
      };
      repository.lastQueryBuilder = builder;
      return builder;
    },
    findOne: async (query) => {
      repository.lastFindOne = query;
      if (query.where.id !== undefined) {
        return entries.find((entry) => entry.id === query.where.id) || null;
      }
      return entries.find(
        (entry) =>
          entry.slug === query.where.slug &&
          entry.isPublished &&
          entry.publishedAt instanceof Date &&
          entry.publishedAt <= query.where.publishedAt._value,
      ) || null;
    },
    findOneBy: async ({ id }) =>
      entries.find((entry) => entry.id === id) || null,
    save: async (entry) => {
      const saved = {
        ...entry,
        id: entry.id || Math.max(0, ...entries.map((item) => item.id || 0)) + 1,
      };
      const index = entries.findIndex((item) => item.id === saved.id);
      if (index >= 0) entries[index] = saved;
      else entries.push(saved);
      return saved;
    },
  };
  const revisionsRepository = {
    create: (revision) => ({ ...revision }),
    find: async ({ where }) =>
      revisions
        .filter((revision) => revision.contentEntryId === where.contentEntryId)
        .sort((left, right) => right.version - left.version)
        .slice(0, 100),
    findOne: async ({ where }) =>
      revisions
        .filter((revision) => revision.contentEntryId === where.contentEntryId)
        .sort((left, right) => right.version - left.version)[0] || null,
    findOneBy: async ({ id, contentEntryId }) =>
      revisions.find(
        (revision) =>
          revision.id === id && revision.contentEntryId === contentEntryId,
      ) || null,
    save: async (revision) => {
      const saved = {
        ...revision,
        id: revision.id || revisions.length + 1,
        createdAt: revision.createdAt || new Date(),
      };
      revisions.push(saved);
      return saved;
    },
  };
  const manager = {
    getRepository: (entity) =>
      entity === ContentEntry ? repository : revisionsRepository,
  };
  const dataSource = {
    transaction: async (callback) => callback(manager),
  };
  const service = new ContentService(
    repository,
    revisionsRepository,
    dataSource,
    {
      record: async (event, transactionManager) =>
        audits.push({ event, transactionManager }),
    },
  );
  return { service, entries, revisions, audits, repository, manager };
}

test("content DTO accepts ISO publication times and rejects malformed times", async () => {
  const valid = plainToInstance(CreateContentEntryDto, {
    type: ContentType.PAGE,
    slug: "scheduled-page",
    title: "Scheduled page",
    body: "Content.",
    isPublished: true,
    publishAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.deepEqual(await validate(valid), []);

  const invalid = plainToInstance(CreateContentEntryDto, {
    type: ContentType.PAGE,
    slug: "scheduled-page",
    title: "Scheduled page",
    body: "Content.",
    isPublished: true,
    publishAt: "tomorrow",
  });
  assert.ok((await validate(invalid)).some((error) => error.property === "publishAt"));
});

test("public content queries filter drafts and optional content type", async () => {
  const { service, repository } = createService();
  await service.listPublished(ContentType.FAQ);
  assert.equal(repository.lastFind.where.type, ContentType.FAQ);
  assert.equal(repository.lastFind.where.isPublished, true);
  assert.equal(
    repository.lastFind.where.publishedAt._type,
    "lessThanOrEqual",
  );
  await service.listPublished();
  assert.equal(repository.lastFind.where.isPublished, true);
  assert.equal(repository.lastFind.where.publishedAt._type, "lessThanOrEqual");
  assert.equal(repository.lastFind.take, 100);
});

test("content slug history resolves a published replacement for old links", async () => {
  const { service, repository } = createService();
  repository.createQueryBuilder = () => ({
    innerJoin() {
      return this;
    },
    select() {
      return this;
    },
    where() {
      return this;
    },
    andWhere() {
      return this;
    },
    orderBy() {
      return this;
    },
    async getRawOne() {
      return { slug: "new-guide" };
    },
  });

  assert.equal(await service.findPublishedSlugRedirect("old-guide"), "new-guide");
});

test("reserved informational slugs cannot be reassigned to another CMS type", async () => {
  const { service, entries, repository } = createService([
    {
      id: 8,
      type: ContentType.PAGE,
      slug: "about",
      title: "About",
      body: "Content",
      isPublished: true,
      reviewStatus: "published",
    },
  ]);
  await assert.rejects(
    service.update(12, 8, { slug: "new-about" }),
    /must keep their reserved slug/,
  );
  assert.equal(entries[0].slug, "about");
  await assert.rejects(
    service.create(12, {
      type: ContentType.BLOG,
      slug: "about",
      title: "About",
      body: "Content",
    }),
    /only be used by public pages/,
  );
  assert.equal(repository.lastFindOne.where.id, 8);
});

test("public content pages return bounded pages and available blog categories", async () => {
  const entries = Array.from({ length: 12 }, (_, index) => ({
    id: index + 1,
    type: ContentType.BLOG,
    category: index < 6 ? "Career advice" : "Job search",
    isPublished: true,
  }));
  const { service, repository } = createService(entries);

  const result = await service.listPublishedPage(
    ContentType.BLOG,
    2,
    5,
    "Career advice",
  );

  assert.equal(result.page, 2);
  assert.equal(result.limit, 5);
  assert.equal(result.total, 6);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.categories, ["Career advice", "Job search"]);
  assert.equal(repository.lastFindAndCount.skip, 5);
  assert.equal(repository.lastFindAndCount.take, 5);
});

test("public content pagination rejects invalid page sizes and FAQ categories", async () => {
  const { service } = createService();
  await assert.rejects(
    service.listPublishedPage(ContentType.FAQ, 0),
    /positive whole number/,
  );
  await assert.rejects(
    service.listPublishedPage(ContentType.FAQ, 1, 51),
    /between 1 and 50/,
  );
  await assert.rejects(
    service.listPublishedPage(ContentType.FAQ, 1, 10, "Other"),
    /only available for blog posts/,
  );
});

test("admin content lists apply text/type/status filters and bounded page offsets", async () => {
  const { service, repository } = createService();
  const result = await service.listAdminPage(
    3,
    25,
    "policy",
    ContentType.PAGE,
    "in_review",
  );
  assert.equal(result.page, 3);
  assert.equal(result.limit, 25);
  assert.equal(repository.lastQueryBuilder.skipValue, 50);
  assert.equal(repository.lastQueryBuilder.takeValue, 25);
  assert.deepEqual(repository.lastQueryBuilder.whereCalls, [
    ["content.type = :type", { type: ContentType.PAGE }],
    ["content.review_status = :status", { status: "in_review" }],
    [
      "(content.title ILIKE :search OR content.slug ILIKE :search OR content.body ILIKE :search)",
      { search: "%policy%" },
    ],
  ]);
});

test("global SEO settings save through an audited singleton configuration", async () => {
  const { service, audits } = createService();
  service.dataSource.transaction = async (callback) =>
    callback({
      query: async (_sql, parameters) => [{
        siteTitle: parameters[0],
        siteDescription: parameters[1],
        defaultSeoTitle: parameters[2],
        defaultSeoDescription: parameters[3],
      }],
    });
  const saved = await service.updateSeoSettings(12, {
    siteTitle: "Example",
    siteDescription: "Find work",
    defaultSeoTitle: "Careers",
    defaultSeoDescription: "Career site",
  });
  assert.equal(saved.siteTitle, "Example");
  assert.equal(audits[0].event.action, "content.seo_settings.update");
  assert.equal(audits[0].event.actorUserId, 12);
});

test("unpublished content is not available by public slug", async () => {
  const { service } = createService([
    { id: 1, slug: "draft-policy", isPublished: false },
  ]);
  await assert.rejects(
    service.findPublished("draft-policy"),
    NotFoundException,
  );
});

test("content publishing timestamps and audit records track editorial changes", async () => {
  const { service, entries, revisions, audits, manager } = createService();
  const draft = await service.create(7, {
    type: ContentType.PAGE,
    slug: "about-us",
    title: "About us",
    body: "First paragraph.",
  });
  assert.equal(draft.isPublished, false);
  assert.equal(draft.publishedAt, null);
  assert.equal(audits[0].event.actorUserId, 7);
  assert.equal(audits[0].event.action, "content.create");
  await assert.rejects(
    service.update(7, draft.id, { isPublished: true }),
    /approved by a different reviewer/,
  );

  const submitted = await service.submitForReview(7, draft.id);
  assert.equal(submitted.reviewStatus, "in_review");
  await assert.rejects(
    service.review(7, draft.id, true, "Reviewed"),
    /Authors cannot review/,
  );
  const approved = await service.review(8, draft.id, true, "Reviewed");
  assert.equal(approved.reviewStatus, "approved");
  assert.equal(approved.reviewedByUserId, 8);
  const published = await service.update(8, draft.id, { isPublished: true });
  assert.equal(published.isPublished, true);
  assert.equal(published.reviewStatus, "published");
  assert.ok(published.publishedAt instanceof Date);
  const unpublished = await service.update(8, draft.id, { isPublished: false });
  assert.equal(unpublished.isPublished, false);
  assert.equal(unpublished.reviewStatus, "draft");
  assert.equal(unpublished.publishedAt, null);
  assert.equal(audits.length, 6);
  assert.deepEqual(
    revisions.map((revision) => revision.version),
    [1, 2, 3, 4, 5],
  );
  assert.ok(audits.every((audit) => audit.transactionManager === manager));
  assert.equal(entries[0].slug, "about-us");
});

test("scheduled content requires independent approval and stays hidden until its publication time", async () => {
  const { service, entries, audits, repository } = createService();
  const publishAt = new Date(Date.now() + 60_000).toISOString();
  const draft = await service.create(7, {
    type: ContentType.PAGE,
    slug: "launch-announcement",
    title: "Launch announcement",
    body: "Coming soon.",
  });
  await service.submitForReview(7, draft.id);
  await service.review(8, draft.id, true, "Approved for launch");
  const scheduled = await service.update(8, draft.id, {
    isPublished: true,
    publishAt,
  });

  assert.equal(scheduled.publishedAt.toISOString(), publishAt);
  assert.equal(
    audits.find((audit) => audit.event.action === "content.update").event.details.scheduledAt,
    publishAt,
  );
  await assert.rejects(
    service.findPublished("launch-announcement"),
    NotFoundException,
  );
  assert.equal(
    repository.lastFindOne.where.publishedAt._type,
    "lessThanOrEqual",
  );
  assert.ok(
    repository.lastFindOne.where.publishedAt._value < scheduled.publishedAt,
  );
  assert.equal(entries.length, 1);
});

test("content history is scoped to its item and restores as a new audited revision", async () => {
  const { service, entries, revisions, audits } = createService();
  const original = await service.create(7, {
    type: ContentType.PAGE,
    slug: "team",
    title: "Our team",
    body: "Original copy.",
  });
  const revised = await service.update(8, original.id, {
    title: "Meet the team",
    body: "Updated copy.",
  });
  const history = await service.listRevisions(original.id);
  assert.deepEqual(history.map((revision) => revision.version), [2, 1]);
  assert.equal(history[0].title, revised.title);

  const restored = await service.restoreRevision(
    9,
    original.id,
    history[1].id,
  );
  assert.equal(restored.title, "Our team");
  assert.equal(restored.body, "Original copy.");
  assert.equal(entries[0].title, "Our team");
  assert.deepEqual(
    revisions.map((revision) => revision.version),
    [1, 2, 3],
  );
  assert.equal(audits.at(-1).event.action, "content.restore");
  assert.equal(audits.at(-1).event.actorUserId, 9);
});

test("content history cannot restore a revision belonging to another item", async () => {
  const { service } = createService();
  const first = await service.create(7, {
    type: ContentType.PAGE,
    slug: "first",
    title: "First page",
    body: "First.",
  });
  const second = await service.create(7, {
    type: ContentType.PAGE,
    slug: "second",
    title: "Second page",
    body: "Second.",
  });
  const firstRevision = (await service.listRevisions(first.id))[0];
  await assert.rejects(
    service.restoreRevision(7, second.id, firstRevision.id),
    /Content revision not found/,
  );
});

test("editing published content returns it to draft and requires a new review", async () => {
  const publishedAt = new Date(Date.now() - 60_000);
  const { service, entries } = createService([
    {
      id: 1,
      type: ContentType.PAGE,
      slug: "live-page",
      title: "Live page",
      body: "Existing content.",
      isPublished: true,
      reviewStatus: "published",
      reviewedByUserId: 8,
      publishedAt,
    },
    {
      id: 2,
      type: ContentType.PAGE,
      slug: "scheduled-page",
      title: "Scheduled page",
      body: "Future content.",
      isPublished: true,
      reviewStatus: "published",
      reviewedByUserId: 8,
      publishedAt: new Date(Date.now() + 60_000),
    },
  ]);
  const live = await service.update(7, 1, {
    title: "Updated live page",
  });
  assert.equal(live.isPublished, false);
  assert.equal(live.publishedAt, null);
  assert.equal(live.reviewStatus, "draft");
  assert.equal(live.reviewedByUserId, null);
  assert.equal(entries[0].publishedAt, null);
});

test("unpublished content cannot carry a future publication timestamp", async () => {
  const { service } = createService();
  await assert.rejects(
    service.create(7, {
      type: ContentType.PAGE,
      slug: "invalid-schedule",
      title: "Invalid schedule",
      body: "Draft.",
      isPublished: false,
      publishAt: new Date(Date.now() + 60_000).toISOString(),
    }),
    /must be marked published/,
  );
});

test("banner content requires structured placement and safe URLs", async () => {
  const { service } = createService();
  await assert.rejects(
    service.create(7, {
      type: ContentType.BANNER,
      slug: "summer-banner",
      title: "Summer",
      body: "Offer",
      bannerPlacement: "home_hero",
      imageUrl: "javascript:alert(1)",
      imageAlt: "Summer offer",
    }),
    /safe HTTP\(S\)/,
  );
  await assert.rejects(
    service.create(7, {
      type: ContentType.BANNER,
      slug: "missing-alt",
      title: "Summer",
      body: "Offer",
      bannerPlacement: "home_hero",
    }),
    /placement, image URL, and descriptive image alt text/,
  );
  const banner = await service.create(7, {
    type: ContentType.BANNER,
    slug: "summer-banner",
    title: "Summer",
    body: "Offer",
    bannerPlacement: "home_hero",
    imageUrl: "/images/summer.webp",
    imageAlt: "Summer offer",
    ctaLabel: "Browse",
    ctaUrl: "https://example.test/jobs",
  });
  assert.equal(banner.imageUrl, "/images/summer.webp");
  assert.equal(banner.ctaUrl, "https://example.test/jobs");
});
