const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  PublicJobPagesController,
} = require("../dist/jobs/public-job-pages.controller.js");

const job = {
  id: 21,
  title: "Product Designer",
  company: "Example Company",
  location: "Mumbai",
  description: "Design user-focused products.",
  employmentType: "full-time",
  workplaceType: "hybrid",
  experience: "mid",
  numberOfOpenings: 1,
  applicationDeadline: null,
  salaryMin: 1800000,
  salaryMax: 2400000,
  salaryCurrency: "INR",
  salaryPeriod: "year",
  createdAt: new Date("2026-12-01T00:00:00Z"),
  organizationId: 12,
  featuredPlacementTypes: ["homepage"],
};

const createController = ({
  jobs = [job],
  discovery = { categories: ["Design"], locations: ["Mumbai"] },
  companies = [
    {
      id: 12,
      slug: "example-company",
      name: "Example Company",
      industry: "Technology",
      openJobCount: 1,
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    },
  ],
} = {}) =>
  new PublicJobPagesController(
    {
      findAll: async () => ({ items: jobs }),
      publicDiscoveryOptions: async () => discovery,
    },
    {},
    {},
    {
      list: async () => ({ items: companies, total: companies.length }),
    },
  );

const createResponse = (onSend) => ({
  type() {
    return this;
  },
  set() {
    return this;
  },
  send(value) {
    return onSend(value);
  },
});

test("homepage server-renders active jobs, taxonomies, and approved hiring companies", async () => {
  let html = "";
  await createController().homepage(
    createResponse((value) => {
      html = value;
    }),
  );

  assert.match(html, /Product Designer/);
  assert.match(html, /Featured/);
  assert.match(html, /href="\/jobs\/categories\/design"/);
  assert.match(html, /href="\/jobs\/locations\/mumbai"/);
  assert.match(html, /href="\/companies\/example-company"/);
  assert.match(html, /id="homepage-employer-grid"/);
  assert.match(html, /href="\/index\.css"/);
});

test("homepage remains useful when live discovery data is unavailable", async () => {
  const controller = new PublicJobPagesController(
    {
      findAll: async () => {
        throw new Error("database unavailable");
      },
      publicDiscoveryOptions: async () => {
        throw new Error("database unavailable");
      },
    },
    {},
    {},
    {
      list: async () => {
        throw new Error("database unavailable");
      },
    },
  );
  let html = "";
  await controller.homepage(
    createResponse((value) => {
      html = value;
    }),
  );

  assert.match(html, /No published roles are available right now/);
  assert.match(html, /No current published roles match this category list/);
  assert.match(html, /No approved hiring companies with current published roles/);
});
