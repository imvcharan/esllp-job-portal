const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} = require("@nestjs/common");
const {
  PublicContentPagesController,
} = require("../dist/content/public-content-pages.controller.js");
const { ContentController } = require("../dist/content/content.controller.js");
const {
  PublicJobPagesController,
} = require("../dist/jobs/public-job-pages.controller.js");
const { ContentType } = require("../dist/content/content-entry.entity.js");

function createResponse() {
  return {
    body: "",
    type(value) {
      this.contentType = value;
      return this;
    },
    set(name, value) {
      this.headers = { ...this.headers, [name]: value };
      return this;
    },
    status(value) {
      this.statusCode = value;
      return this;
    },
    redirect(status, location) {
      this.statusCode = status;
      this.redirectTo = location;
      return this;
    },
    send(value) {
      this.body = value;
      return this;
    },
  };
}

function createQueryBuilder({ count = 0, items = [], fail = false } = {}) {
  const calls = [];
  const builder = {
    calls,
    select(...args) {
      calls.push(["select", ...args]);
      return this;
    },
    where(...args) {
      calls.push(["where", ...args]);
      return this;
    },
    andWhere(...args) {
      calls.push(["andWhere", ...args]);
      return this;
    },
    orderBy(...args) {
      calls.push(["orderBy", ...args]);
      return this;
    },
    addOrderBy(...args) {
      calls.push(["addOrderBy", ...args]);
      return this;
    },
    skip(...args) {
      calls.push(["skip", ...args]);
      return this;
    },
    take(...args) {
      calls.push(["take", ...args]);
      return this;
    },
    async getCount() {
      if (fail) throw new Error("database unavailable");
      return count;
    },
    async getMany() {
      if (fail) throw new Error("database unavailable");
      return items;
    },
    async getRawMany() {
      if (fail) throw new Error("database unavailable");
      return items;
    },
  };
  return builder;
}

function controller({
  jobsService = {},
  jobsRepository = {},
  contentRepository = {},
  companyDirectory = {},
} = {}) {
  return new PublicJobPagesController(
    jobsService,
    jobsRepository,
    contentRepository,
    companyDirectory,
  );
}

test("public content pages escape editable text and publish canonical metadata", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test/";
  const response = createResponse();
  const pages = new PublicContentPagesController({
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Find work with esllp.",
    }),
    findPublished: async () => ({
      type: ContentType.PAGE,
      slug: "welcome",
      title: "<script>alert(1)</script>",
      summary: "A & B",
      body: "<img src=x onerror=alert(1)>",
      seoTitle: null,
      seoDescription: null,
    }),
  });

  try {
    await pages.show("welcome", response);
    assert.match(response.body, /https:\/\/example\.test\/pages\/welcome/);
    assert.match(response.body, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(response.body, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(response.body, /<script>alert\(1\)<\/script>/);
    assert.match(response.body, />Back to esllp</);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("reserved CMS pages render at one server-rendered canonical URL", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    findPublished: async (slug) => ({
      type: ContentType.PAGE,
      slug,
      title: "About esllp",
      summary: "About the service.",
      body: "A useful job portal.",
      seoTitle: null,
      seoDescription: null,
      publishedAt: new Date("2026-12-01T00:00:00Z"),
      updatedAt: new Date("2026-12-02T00:00:00Z"),
    }),
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Find work with esllp.",
    }),
  });
  const response = createResponse();

  try {
    await pages.about(response);
    assert.match(response.body, /https:\/\/example\.test\/about/);
    assert.match(response.body, /<h1>About esllp<\/h1>/);
    const aliasResponse = createResponse();
    await pages.show("about", aliasResponse);
    assert.equal(aliasResponse.statusCode, 301);
    assert.equal(aliasResponse.redirectTo, "/about");
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("published CMS contact page includes a guest contact route", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    findPublished: async (slug) => ({
      type: ContentType.PAGE,
      slug,
      title: "Contact esllp",
      summary: "Get in touch.",
      body: "Contact the team.",
      seoTitle: null,
      seoDescription: null,
    }),
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Find work with esllp.",
    }),
  });
  const response = createResponse();

  try {
    await pages.contact(response);
    assert.match(response.body, /mailto:hello@esllp\.in/);
    assert.match(response.body, /#contact/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("published blog articles include BlogPosting structured metadata", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    findPublished: async () => ({
      type: ContentType.BLOG,
      slug: "career-planning",
      title: "Career planning",
      summary: "Plan your next move.",
      body: "Make a plan.",
      authorName: "Editorial team",
      tags: ["career", "planning"],
      seoTitle: null,
      seoDescription: null,
      publishedAt: new Date("2026-12-01T00:00:00Z"),
      updatedAt: new Date("2026-12-02T00:00:00Z"),
    }),
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Find work with esllp.",
    }),
  });
  const response = createResponse();

  try {
    await pages.show("career-planning", response);
    assert.match(response.body, /"@type":"BlogPosting"/);
    assert.match(response.body, /"datePublished":"2026-12-01T00:00:00.000Z"/);
    assert.match(response.body, /"dateModified":"2026-12-02T00:00:00.000Z"/);
    assert.match(response.body, /"keywords":"career, planning"/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("missing legal policy pages are marked unavailable instead of showing incomplete policy copy", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    findPublished: async () => {
      throw new NotFoundException("Content not found");
    },
  });
  const response = createResponse();

  try {
    await pages.privacy(response);
    assert.equal(response.statusCode, 503);
    assert.match(response.body, /noindex,follow/);
    assert.match(response.body, /not currently available/);
    assert.doesNotMatch(response.body, /not a complete privacy policy/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("published FAQ and blog collections are server-rendered with canonical URLs", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Answers and career resources.",
    }),
    listPublishedPage: async (type, page, limit, category) => ({
      items: [
        {
          type,
          slug: "getting-started",
          title: "Getting started",
          summary: "A short guide",
          body: "First answer",
          category,
          authorName: "Editorial team",
          tags: ["interviews"],
        },
      ],
      total: 1,
      page,
      limit,
      categories: ["Career advice"],
    }),
  });

  try {
    const faqResponse = createResponse();
    await pages.faqs(1, faqResponse);
    assert.match(faqResponse.body, /https:\/\/example\.test\/faqs/);
    assert.match(faqResponse.body, /FAQPage/);
    assert.match(faqResponse.body, /Getting started/);

    const blogResponse = createResponse();
    await pages.blog(1, undefined, undefined, undefined, blogResponse);
    assert.match(blogResponse.body, /https:\/\/example\.test\/blog/);
    assert.match(blogResponse.body, /href="\/pages\/getting-started"/);
    assert.match(blogResponse.body, /Editorial team/);
    assert.match(blogResponse.body, /Career advice/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("blog pages preserve search filters across canonical pagination links", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = new PublicContentPagesController({
    getSeoSettings: async () => ({
      siteTitle: "esllp",
      siteDescription: "Find work.",
      defaultSeoTitle: "Find your next move",
      defaultSeoDescription: "Answers and career resources.",
    }),
    listPublishedPage: async (type, page, limit, category, query, tag) => ({
      items: [
        {
          type,
          slug: "career-planning",
          title: "Career planning",
          category,
          authorName: null,
          tags: [tag],
        },
      ],
      total: 21,
      page,
      limit,
      categories: ["Career advice"],
    }),
  });
  const response = createResponse();

  try {
    await pages.blog(2, "Career advice", "resume", "careers", response);
    assert.match(response.body, /rel="canonical" href="https:\/\/example\.test\/blog\?category=Career\+advice&amp;q=resume&amp;tag=careers&amp;page=2"/);
    assert.match(response.body, /href="\/blog\?category=Career\+advice&amp;q=resume&amp;tag=careers"/);
    assert.match(response.body, /Page 2 of 3/);
    assert.match(response.body, /Career resources and the esllp blog/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("public CMS API paginates blog content and rejects unsupported collection types", async () => {
  const content = new ContentController({
    listPublishedPage: async (type, page, limit, category) => ({
      items: [
        {
          type,
          slug: "career-planning",
          title: "Career planning",
          category,
          tags: ["career"],
        },
      ],
      total: 14,
      page,
      limit,
      categories: ["Career advice"],
    }),
    listPublished: async () => [],
  });

  test("public CMS banner responses include the validated structured fields", async () => {
    const content = new ContentController({
      listPublished: async () => [{
        type: ContentType.BANNER,
        slug: "launch-banner",
        title: "Launch",
        bannerPlacement: "home_hero",
        imageUrl: "/images/launch.webp",
        imageAlt: "Launch artwork",
        ctaLabel: "Explore",
        ctaUrl: "/jobs",
      }],
    });
    const [banner] = await content.list(ContentType.BANNER);
    assert.equal(banner.bannerPlacement, "home_hero");
    assert.equal(banner.imageAlt, "Launch artwork");
    assert.equal(banner.ctaUrl, "/jobs");
  });

  const result = await content.list(ContentType.BLOG, "2", "10", "Career advice");
  assert.equal(result.page, 2);
  assert.equal(result.total, 14);
  assert.equal(result.items[0].category, "Career advice");
  assert.deepEqual(result.items[0].tags, ["career"]);
  await assert.rejects(
    content.list(ContentType.BANNER, "1"),
    BadRequestException,
  );
});

test("public CMS API signals an old slug replacement to the SPA", async () => {
  const content = new ContentController({
    findPublished: async () => {
      throw new NotFoundException("Content not found");
    },
    findPublishedSlugRedirect: async () => "new-career-guide",
  });

  assert.deepEqual(await content.get("old-career-guide"), {
    redirectSlug: "new-career-guide",
  });
});

test("FAQ entries are not exposed as individual CMS article pages", async () => {
  const pages = new PublicContentPagesController({
    findPublished: async () => ({
      type: ContentType.FAQ,
      slug: "account-help",
    }),
  });
  await assert.rejects(pages.show("account-help", {}), NotFoundException);
});

test("sitemap index splits jobs, companies, and CMS pages into compliant files", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const jobsQuery = createQueryBuilder({ count: 40_001 });
  const contentQuery = createQueryBuilder({ count: 40_001 });
  const pages = controller({
    jobsRepository: { createQueryBuilder: () => jobsQuery },
    contentRepository: { createQueryBuilder: () => contentQuery },
    companyDirectory: { count: async () => 40_001 },
  });
  const response = createResponse();

  try {
    await pages.sitemapIndex(response);
    assert.match(response.body, /<sitemapindex/);
    assert.match(response.body, /sitemap-static\.xml/);
    assert.match(response.body, /sitemap-taxonomy\.xml/);
    assert.match(response.body, /sitemap-jobs\.xml\?page=2/);
    assert.match(response.body, /sitemap-companies\.xml\?page=2/);
    assert.match(response.body, /sitemap-content\.xml\?page=2/);
    assert.ok(
      contentQuery.calls.some(
        ([method, expression, parameters]) =>
          method === "andWhere" &&
          parameters?.reservedPageSlugs?.includes("privacy"),
      ),
    );
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("job sitemap pages are bounded and include last-modified timestamps", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const countQuery = createQueryBuilder({ count: 40_001 });
  const rowsQuery = createQueryBuilder({
    items: [
      {
        id: 8,
        createdAt: new Date("2026-01-03T00:00:00Z"),
        updatedAt: new Date("2026-02-03T00:00:00Z"),
      },
    ],
  });
  const pages = controller({
    jobsRepository: {
      createQueryBuilder: (() => {
        const queries = [countQuery, rowsQuery];
        return () => queries.shift();
      })(),
    },
  });
  const response = createResponse();

  try {
    await pages.jobsSitemap("2", response);
    assert.match(response.body, /https:\/\/example\.test\/share\/jobs\/8/);
    assert.match(response.body, /2026-02-03T00:00:00\.000Z/);
    assert.ok(
      rowsQuery.calls.some(
        ([method, value]) => method === "skip" && value === 40_000,
      ),
    );
    await assert.rejects(
      pages.jobsSitemap("0", createResponse()),
      BadRequestException,
    );
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("company sitemap includes canonical organization profile URLs", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = controller({
    companyDirectory: {
      count: async () => 1,
      sitemapPage: async () => [
        {
          slug: "example-company",
          updatedAt: new Date("2026-02-01T00:00:00Z"),
        },
      ],
    },
  });
  const response = createResponse();

  try {
    await pages.companiesSitemap("1", response);
    assert.match(
      response.body,
      /https:\/\/example\.test\/companies\/example-company/,
    );
    assert.match(response.body, /2026-02-01T00:00:00\.000Z/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("sitemap inventory failures return a service error rather than partial XML", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = controller({
    jobsRepository: {
      createQueryBuilder: () => createQueryBuilder({ fail: true }),
    },
  });

  try {
    await assert.rejects(
      pages.sitemapIndex(createResponse()),
      ServiceUnavailableException,
    );
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("category landing pages paginate and generate page-specific canonicals", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  let searchFilters;
  const pages = controller({
    jobsService: {
      jobOptions: async () => ({
        categories: ["Engineering"],
        locations: [],
      }),
      findAll: async (filters) => {
        searchFilters = filters;
        return {
          total: 51,
          items: [
            {
              id: 21,
              title: "Engineer",
              company: "Example",
              location: "Pune",
              workplaceType: "remote",
            },
          ],
        };
      },
    },
  });
  const response = createResponse();

  try {
    await pages.categoryLanding("engineering", "2", response);
    assert.deepEqual(searchFilters, {
      category: "Engineering",
      page: 2,
      limit: 50,
      sort: "newest",
    });
    assert.match(response.body, /canonical" href="https:\/\/example\.test\/jobs\/categories\/engineering\?page=2"/);
    assert.match(response.body, /Page 2 of 2/);
    assert.match(response.body, /rel="prev"/);
    assert.match(response.body, /position":51/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("remote location landing uses workplace type rather than a location keyword", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  let searchFilters;
  const pages = controller({
    jobsService: {
      jobOptions: async () => ({
        categories: [],
        locations: ["Remote"],
      }),
      findAll: async (filters) => {
        searchFilters = filters;
        return { total: 0, items: [] };
      },
    },
  });

  try {
    await pages.locationLanding("remote", undefined, createResponse());
    assert.deepEqual(searchFilters, {
      workplaceType: "remote",
      page: 1,
      limit: 50,
      sort: "newest",
    });
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("JobPosting schema uses the actual publication date", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  const pages = controller({
    jobsService: {
      findOne: async () => ({
        id: 8,
        title: "Engineer",
        company: "Example",
        location: "Bengaluru",
        workplaceType: "hybrid",
        employmentType: "full-time",
        numberOfOpenings: 1,
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: "INR",
        salaryPeriod: "year",
        applicationDeadline: null,
        description: "Build useful software.",
        createdAt: new Date("2026-01-03T00:00:00Z"),
        publishedAt: new Date("2026-03-03T00:00:00Z"),
      }),
    },
  });
  const response = createResponse();

  try {
    await pages.share(8, response);
    assert.match(response.body, /"datePosted":"2026-03-03T00:00:00.000Z"/);
    assert.doesNotMatch(response.body, /"datePosted":"2026-01-03T00:00:00.000Z"/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});
