const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  NotFoundException,
  ServiceUnavailableException,
} = require("@nestjs/common");
const {
  PublicCompaniesApiController,
  PublicCompanyPagesController,
} = require("../dist/employers/public-company-pages.controller.js");
const {
  PublicCompanyDirectoryService,
} = require("../dist/jobs/public-company-directory.service.js");

const company = {
  id: 12,
  slug: "example-company",
  name: "Example Company",
  description: "An example organization.",
  industry: "Technology",
  companySize: null,
  website: null,
  logoUrl: null,
  verificationStatus: "unsubmitted",
};

const createDirectory = (overrides = {}) => ({
  findBySlug: async () => company,
  findById: async () => company,
  currentJobs: async () => ({ items: [], total: 0, page: 1, limit: 20 }),
  list: async () => ({ items: [], total: 0, page: 1, limit: 12 }),
  ...overrides,
});

const createResponse = (onSend) => ({
  type() {
    return this;
  },
  set() {
    return this;
  },
  status() {
    return this;
  },
  end() {
    return onSend(null);
  },
  send(value) {
    return onSend(value);
  },
});

test("company profile renders canonical, responsive metadata and the public site shell", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test/";
  let html = "";

  try {
    await new PublicCompanyPagesController(createDirectory()).bySlug(
      "example-company",
      1,
      createResponse((value) => {
        html = value;
      }),
    );
    assert.match(
      html,
      /<link rel="canonical" href="https:\/\/example\.test\/companies\/example-company">/,
    );
    assert.match(html, /"@type":"Organization"/);
    assert.match(html, /Example Company/);
    assert.match(html, /href="\/public-pages\.css"/);
    assert.match(html, /Skip to main content/);
    assert.match(html, /href="\/companies">Companies hiring now/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("unapproved companies and companies without current jobs are not publicly resolvable", async () => {
  const controller = new PublicCompanyPagesController(
    createDirectory({ findBySlug: async () => null }),
  );
  await assert.rejects(
    controller.bySlug(
      "not-approved",
      1,
      createResponse(() => {}),
    ),
    NotFoundException,
  );
});

test("company directory is paginated and only links to company profile pages", async () => {
  const directory = createDirectory({
    list: async (page, limit) => ({
      items: [
        {
          ...company,
          openJobCount: 2,
          updatedAt: new Date("2026-01-01T00:00:00Z"),
        },
      ],
      total: 13,
      page,
      limit,
    }),
  });
  let html = "";
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";

  try {
    await new PublicCompanyPagesController(directory).directoryPage(
      2,
      createResponse((value) => {
        html = value;
      }),
    );
    assert.match(html, /Companies hiring now/);
    assert.match(html, /Example Company/);
    assert.match(html, /2 current roles/);
    assert.match(html, /Page 2 of 2/);
    assert.match(html, /href="\/companies\/example-company"/);
    assert.match(html, /rel="prev" href="\/companies"/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("public company API applies the page and limit parameters", async () => {
  let received;
  const api = new PublicCompaniesApiController(
    createDirectory({
      list: async (page, limit) => {
        received = { page, limit };
        return { items: [], total: 0, page, limit };
      },
    }),
  );

  await api.list(2, 6);
  assert.deepEqual(received, { page: 2, limit: 6 });
  assert.throws(() => api.list(1, 0), /positive integers/);
});

test("company registration match hints only return public-directory matches", async () => {
  let received;
  const api = new PublicCompaniesApiController(
    createDirectory({
      potentialMatches: async (name, website) => {
        received = { name, website };
        return {
          items: [{ id: 12, slug: "example-company", name: "Example Company" }],
        };
      },
    }),
  );

  const matches = await api.matches("Example Company", "https://example.com");

  assert.deepEqual(received, {
    name: "Example Company",
    website: "https://example.com",
  });
  assert.equal(matches.items[0].slug, "example-company");
});

test("public company logos are served only after a clean scan", async () => {
  let receivedImage;
  const api = new PublicCompaniesApiController(
    createDirectory({
      findById: async () => ({
        ...company,
        logoStoragePath: "7/company_logo/logo.webp",
      }),
    }),
    {
      scanStatus: async () => "clean",
      downloadForScan: async () => Buffer.from("logo-bytes"),
    },
  );

  await api.logo(
    12,
    { get: () => undefined },
    createResponse((value) => {
      receivedImage = value;
    }),
  );
  assert.equal(receivedImage.toString(), "logo-bytes");

  const uncleanApi = new PublicCompaniesApiController(
    createDirectory({
      findById: async () => ({
        ...company,
        logoStoragePath: "7/company_logo/logo.webp",
      }),
    }),
    {
      scanStatus: async () => "pending",
      downloadForScan: async () => {
        throw new Error("A pending logo must not be downloaded.");
      },
    },
  );
  await assert.rejects(
    uncleanApi.logo(
      12,
      { get: () => undefined },
      createResponse(() => {}),
    ),
    ServiceUnavailableException,
  );
});

test("public company logos honor ETags without re-downloading unchanged files", async () => {
  let downloads = 0;
  let statusCode = 200;
  let etag;
  const api = new PublicCompaniesApiController(
    createDirectory({
      findById: async () => ({
        ...company,
        logoStoragePath: "7/company_logo/logo.webp",
      }),
    }),
    {
      scanStatus: async () => "clean",
      downloadForScan: async () => {
        downloads += 1;
        return Buffer.from("logo-bytes");
      },
    },
  );
  const response = {
    type() {
      return this;
    },
    set(name, value) {
      if (name === "ETag") etag = value;
      return this;
    },
    status(value) {
      statusCode = value;
      return this;
    },
    end() {
      return this;
    },
    send() {
      return this;
    },
  };

  await api.logo(12, { get: () => undefined }, response);
  assert.ok(etag);
  await api.logo(12, { get: () => etag }, response);
  assert.equal(statusCode, 304);
  assert.equal(downloads, 1);
});

test("company ID URLs permanently redirect to the canonical slug and preserve pagination", async () => {
  let redirect;
  const response = {
    redirect(status, location) {
      redirect = { status, location };
    },
  };

  await new PublicCompanyPagesController(createDirectory()).byId(
    12,
    3,
    response,
  );

  assert.deepEqual(redirect, {
    status: 301,
    location: "/companies/example-company?jobsPage=3",
  });
});

test("company job cards include available salary, experience, and skill context", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = "https://example.test";
  let html = "";
  const directory = createDirectory({
    currentJobs: async () => ({
      items: [
        {
          id: 21,
          title: "Platform Engineer",
          location: "Bengaluru",
          workplaceType: "hybrid",
          employmentType: "full-time",
          experience: "3-4 years",
          salaryMin: 50000,
          salaryMax: 80000,
          salaryCurrency: "INR",
          salaryPeriod: "month",
          skills: ["TypeScript", "PostgreSQL", "AWS", "Docker"],
          description: "Build reliable services.",
        },
      ],
      total: 1,
      page: 1,
      limit: 20,
    }),
  });

  try {
    await new PublicCompanyPagesController(directory).bySlug(
      "example-company",
      1,
      createResponse((value) => {
        html = value;
      }),
    );
    assert.match(html, /INR 50000–80000 \/ month/);
    assert.match(html, /3-4 years/);
    assert.match(html, /TypeScript · PostgreSQL · AWS/);
    assert.doesNotMatch(html, /TypeScript · PostgreSQL · AWS · Docker/);
  } finally {
    if (previousOrigin === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousOrigin;
  }
});

test("public directory visibility requires an approved, active, verified owner and a current job", async () => {
  const joins = [];
  const query = {
    innerJoin(...args) {
      joins.push(args);
      return this;
    },
    andWhere() {
      return this;
    },
    select() {
      return this;
    },
    distinct() {
      return this;
    },
    getRawOne: async () => ({ id: 12 }),
  };
  const service = new PublicCompanyDirectoryService(
    {
      createQueryBuilder: () => query,
      findOneBy: async () => company,
    },
    {},
  );

  assert.equal(await service.findBySlug("example-company"), company);
  const predicates = joins.map((join) => join[2]).join(" ");
  assert.match(predicates, /membership\.role = :ownerRole/);
  assert.match(predicates, /membership\.status = :memberStatus/);
  assert.match(predicates, /owner\.isActive = true/);
  assert.match(predicates, /owner\.emailVerified = true/);
  assert.match(predicates, /owner\.employerApprovalStatus = :approvalStatus/);
  assert.match(predicates, /job\.isActive = true/);
  assert.match(predicates, /job\.applicationDeadline/);
});

test("public company match lookup normalizes company names and website hosts", async () => {
  let matchOptions;
  const query = {
    innerJoin() {
      return this;
    },
    select() {
      return this;
    },
    addSelect() {
      return this;
    },
    distinct() {
      return this;
    },
    andWhere(predicate, parameters) {
      matchOptions = { predicate, parameters };
      return this;
    },
    orderBy() {
      return this;
    },
    take(limit) {
      assert.equal(limit, 5);
      return this;
    },
    getRawMany: async () => [
      { id: "12", slug: "example-company", name: "Example Company" },
    ],
  };
  const service = new PublicCompanyDirectoryService(
    { createQueryBuilder: () => query },
    {},
  );

  const result = await service.potentialMatches(
    "Example Company",
    "https://www.example.com/about",
  );

  assert.equal(matchOptions.parameters.normalizedName, "examplecompany");
  assert.equal(matchOptions.parameters.host, "example.com");
  assert.match(matchOptions.predicate, /organization\.website/);
  assert.deepEqual(result.items, [
    { id: 12, slug: "example-company", name: "Example Company" },
  ]);
  await service.potentialMatches("東京 株式会社", "");
  assert.equal(matchOptions.parameters.normalizedName, "東京株式会社");
});

test("company pages refuse to emit a broken canonical URL without PUBLIC_APP_URL", async () => {
  const previousOrigin = process.env.PUBLIC_APP_URL;
  delete process.env.PUBLIC_APP_URL;

  try {
    await assert.rejects(
      new PublicCompanyPagesController(createDirectory()).bySlug(
        "example-company",
        1,
        createResponse(() => {}),
      ),
      ServiceUnavailableException,
    );
  } finally {
    if (previousOrigin !== undefined) {
      process.env.PUBLIC_APP_URL = previousOrigin;
    }
  }
});
