import {
  BadRequestException,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { InjectRepository } from "@nestjs/typeorm";
import { Response } from "express";
import { Repository, SelectQueryBuilder } from "typeorm";
import { Job } from "./job.entity";
import { JobsService } from "./jobs.service";
import { ContentEntry, ContentType } from "../content/content-entry.entity";
import { RESERVED_PUBLIC_PAGE_SLUGS } from "../content/content.constants";
import {
  PublicCompany,
  PublicCompanyDirectoryService,
} from "./public-company-directory.service";

const SITEMAP_PAGE_SIZE = 40_000;

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const escapeXml = (value: string): string =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&apos;",
    };
    return entities[character];
  });

const plainText = (value: string): string =>
  value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 5000);

const landingSlug = (value: string): string =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const uniqueLandingValues = (values: string[]): string[] => {
  const slugs = new Map<string, number>();
  values.forEach((value) => {
    const slug = landingSlug(value);
    if (slug) slugs.set(slug, (slugs.get(slug) ?? 0) + 1);
  });
  return values.filter((value) => {
    const slug = landingSlug(value);
    return slug && slugs.get(slug) === 1;
  });
};

const publicOrigin = (): string => {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (!configured) {
    throw new ServiceUnavailableException(
      "PUBLIC_APP_URL must be configured to serve canonical job pages.",
    );
  }
  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new ServiceUnavailableException(
      "PUBLIC_APP_URL must be a valid absolute URL.",
    );
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new ServiceUnavailableException(
      "PUBLIC_APP_URL must use HTTP or HTTPS.",
    );
  }
  return url.origin;
};

@Controller()
export class PublicJobPagesController {
  private readonly logger = new Logger(PublicJobPagesController.name);

  constructor(
    private readonly jobsService: JobsService,
    @InjectRepository(Job)
    private readonly jobsRepository: Repository<Job>,
    @InjectRepository(ContentEntry)
    private readonly contentRepository: Repository<ContentEntry>,
    private readonly companyDirectory: PublicCompanyDirectoryService,
  ) {}

  @Get()
  async homepage(@Res() response: Response): Promise<void> {
    let html: string;
    try {
      html = await readFile(
        resolve(process.cwd(), "public", "index.html"),
        "utf8",
      );
    } catch (error) {
      this.logger.error(
        `Homepage template could not be read (${error instanceof Error ? error.name : "unknown error"}).`,
      );
      throw new ServiceUnavailableException(
        "The homepage is temporarily unavailable.",
      );
    }

    const [jobsResult, discoveryResult, companiesResult] =
      await Promise.allSettled([
        this.jobsService.findAll({ page: 1, limit: 20 }),
        this.jobsService.publicDiscoveryOptions(),
        this.companyDirectory.list(1, 6),
      ]);
    const jobs =
      jobsResult.status === "fulfilled" ? jobsResult.value.items.slice(0, 3) : [];
    const discovery =
      discoveryResult.status === "fulfilled"
        ? discoveryResult.value
        : { categories: [], locations: [] };
    const companies =
      companiesResult.status === "fulfilled"
        ? companiesResult.value.items
        : [];
    for (const [name, result] of [
      ["featured jobs", jobsResult],
      ["job discovery", discoveryResult],
      ["company discovery", companiesResult],
    ] as const) {
      if (result.status === "rejected") {
        this.logger.warn(
          `Homepage ${name} could not be rendered (${result.reason instanceof Error ? result.reason.name : "unknown error"}).`,
        );
      }
    }

    const categories = uniqueLandingValues(discovery.categories)
      .map(
        (category) =>
          `<a class="category" href="/jobs/categories/${landingSlug(category)}"><span class="category-icon" aria-hidden="true">✳</span><span><span class="category-name">${escapeHtml(category)}</span><span class="category-count">Explore ${escapeHtml(category.toLowerCase())} roles</span></span></a>`,
      )
      .join("");
    const locations = uniqueLandingValues(discovery.locations)
      .map(
        (location) =>
          `<a class="category" href="/jobs/locations/${landingSlug(location)}"><span class="category-icon" aria-hidden="true">⌖</span><span><span class="category-name">${escapeHtml(location)}</span><span class="category-count">Explore jobs in ${escapeHtml(location)}</span></span></a>`,
      )
      .join("");
    const employerCards = companies
      .map(
        (company) =>
          `<a class="category employer-discovery-card" href="/companies/${encodeURIComponent(company.slug)}"><span class="category-icon" aria-hidden="true">${escapeHtml(company.name.trim().charAt(0) || "?")}</span><span><span class="category-name">${escapeHtml(company.name)}</span><span class="category-count">${escapeHtml(company.industry || "Hiring team")} · ${company.openJobCount} current role${company.openJobCount === 1 ? "" : "s"}</span></span></a>`,
      )
      .join("");

    html = this.replaceElementContents(
      html,
      "homepage-category-grid",
      categories ||
        '<p class="discovery-empty">No current published roles match this category list.</p>',
    );
    html = this.replaceElementContents(
      html,
      "homepage-location-grid",
      locations ||
        '<p class="discovery-empty">No current published roles match these locations.</p>',
    );
    html = this.replaceElementContents(
      html,
      "homepage-employer-grid",
      employerCards ||
        '<p class="discovery-empty">No approved hiring companies with current published roles yet.</p>',
    );
    html = this.replaceElementContents(
      html,
      "job-list",
      jobs.length
        ? jobs.map((job) => this.homepageJobCard(job)).join("")
        : '<div class="empty-state"><p>No published roles are available right now.</p></div>',
    );
    response
      .type("html")
      .set("Cache-Control", "public, max-age=30, stale-while-revalidate=60")
      .send(html);
  }

  @Get("share/jobs/:id")
  async share(
    @Param("id", ParseIntPipe) id: number,
    @Res() response: Response,
  ): Promise<void> {
    const job = await this.jobsService.findOne(id);
    if (!job) throw new NotFoundException("This job is no longer available.");

    const origin = publicOrigin();
    const canonical = `${origin}/share/jobs/${job.id}`;
    const appJobUrl = `${origin}/job/${encodeURIComponent(job.id)}`;
    const description =
      plainText(job.description ?? "") ||
      `${job.title} at ${job.company} in ${job.location}.`;
    const title = `${job.title} at ${job.company} — esllp`;
    const structuredData = {
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: job.title,
      description,
      identifier: {
        "@type": "PropertyValue",
        name: job.company,
        value: job.id,
      },
      datePosted: (job.publishedAt ?? job.createdAt).toISOString(),
      employmentType: this.schemaEmploymentType(job.employmentType),
      numberOfOpenings: job.numberOfOpenings,
      validThrough: job.applicationDeadline
        ? new Date(`${job.applicationDeadline}T23:59:59+05:30`).toISOString()
        : undefined,
      hiringOrganization: { "@type": "Organization", name: job.company },
      jobLocationType:
        job.workplaceType === "remote" ? "TELECOMMUTE" : undefined,
      jobLocation:
        job.workplaceType === "remote"
          ? undefined
          : {
              "@type": "Place",
              address: {
                "@type": "PostalAddress",
                addressLocality: job.location,
              },
            },
      baseSalary:
        job.salaryMin === null && job.salaryMax === null
          ? undefined
          : {
              "@type": "MonetaryAmount",
              currency: job.salaryCurrency,
              value: {
                "@type": "QuantitativeValue",
                ...(job.salaryMin === null ? {} : { minValue: job.salaryMin }),
                ...(job.salaryMax === null ? {} : { maxValue: job.salaryMax }),
                unitText: job.salaryPeriod.toUpperCase(),
              },
            },
      url: canonical,
    };
    const jsonLd = JSON.stringify(structuredData).replace(/</g, "\\u003c");
    response
      .type("html")
      .set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
      .send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description.slice(0, 300))}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description.slice(0, 300))}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description.slice(0, 300))}">
  <script type="application/ld+json">${jsonLd}</script>
  <link rel="stylesheet" href="/public-pages.css">
</head>
<body><a class="public-skip-link" href="#main-content">Skip to main content</a><header class="public-header"><nav class="public-nav" aria-label="Main navigation"><a class="public-brand" href="/">esllp</a><div class="public-nav-links"><a href="/search">Find a job</a><a href="/companies">Companies</a><a href="/for-employers">For employers</a><a href="/sign-in">Sign in</a></div></nav></header><main class="public-main" id="main-content"><p class="public-muted">esllp · Job opportunity</p><h1>${escapeHtml(job.title)}</h1><p>${escapeHtml(job.company)} · ${escapeHtml(job.location)}</p><p>${escapeHtml(job.workplaceType)} · ${escapeHtml(job.employmentType)}${job.experience ? ` · ${escapeHtml(job.experience)}` : ""} · ${job.numberOfOpenings} opening${job.numberOfOpenings === 1 ? "" : "s"}${job.applicationDeadline ? ` · Apply by ${escapeHtml(job.applicationDeadline)}` : ""}${job.salaryMin !== null || job.salaryMax !== null ? ` · ${escapeHtml(job.salaryCurrency)} ${job.salaryMin ?? ""}${job.salaryMin !== null && job.salaryMax !== null ? "–" : ""}${job.salaryMax ?? ""} / ${escapeHtml(job.salaryPeriod)}` : ""}</p><p>${escapeHtml(description)}</p><a class="public-badge" href="${escapeHtml(appJobUrl)}">View job and apply</a></main><footer class="public-footer"><div class="public-footer-inner"><span>© 2026 esllp</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></span></div></footer></body>
</html>`);
  }

  @Get("jobs/categories/:slug")
  async categoryLanding(
    @Param("slug") slug: string,
    @Query("page") pageValue: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const page = this.parsePage(pageValue);
    const options = await this.jobsService.jobOptions();
    const matches = options.categories.filter(
      (category) => landingSlug(category) === slug,
    );
    if (matches.length !== 1) {
      throw new NotFoundException("This job category page was not found.");
    }
    await this.showTaxonomyLanding(
      "category",
      matches[0],
      slug,
      page,
      response,
    );
  }

  @Get("jobs/locations/:slug")
  async locationLanding(
    @Param("slug") slug: string,
    @Query("page") pageValue: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const page = this.parsePage(pageValue);
    const options = await this.jobsService.jobOptions();
    const matches = options.locations.filter(
      (location) => landingSlug(location) === slug,
    );
    if (matches.length !== 1) {
      throw new NotFoundException("This job location page was not found.");
    }
    await this.showTaxonomyLanding(
      "location",
      matches[0],
      slug,
      page,
      response,
    );
  }

  @Get("sitemap.xml")
  async sitemapIndex(@Res() response: Response): Promise<void> {
    const origin = publicOrigin();
    let jobCount: number;
    let companyCount: number;
    let contentCount: number;
    try {
      jobCount = await this.jobsRepository
        .createQueryBuilder("job")
        .where("job.isActive = :isActive", { isActive: true })
        .andWhere(
          "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
        )
        .getCount();
      companyCount = await this.companyDirectory.count();
      contentCount = await this.contentRepository
        .createQueryBuilder("content")
        .where("content.isPublished = :isPublished", { isPublished: true })
        .andWhere(
          "content.publishedAt IS NOT NULL AND content.publishedAt <= CURRENT_TIMESTAMP",
        )
        .andWhere("content.type IN (:...types)", {
          types: [ContentType.PAGE, ContentType.BLOG],
        })
        .andWhere(
          "(content.type <> :pageType OR content.slug NOT IN (:...reservedPageSlugs))",
          {
            pageType: ContentType.PAGE,
            reservedPageSlugs: [...RESERVED_PUBLIC_PAGE_SLUGS],
          },
        )
        .getCount();
    } catch (error) {
      this.logger.error(
        `Sitemap inventory query failed (${error instanceof Error ? error.name : "unknown error"}).`,
      );
      throw new ServiceUnavailableException(
        "Sitemap data is temporarily unavailable.",
      );
    }

    const sitemapUrls = [
      `${origin}/sitemap-static.xml`,
      `${origin}/sitemap-taxonomy.xml`,
    ];
    this.addSitemapPages(sitemapUrls, origin, "sitemap-jobs.xml", jobCount);
    this.addSitemapPages(
      sitemapUrls,
      origin,
      "sitemap-companies.xml",
      companyCount,
    );
    this.addSitemapPages(
      sitemapUrls,
      origin,
      "sitemap-content.xml",
      contentCount,
    );
    response
      .type("application/xml")
      .set("Cache-Control", "public, max-age=300")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitemapUrls.map((url) => `<sitemap><loc>${escapeXml(url)}</loc></sitemap>`).join("")}</sitemapindex>`,
      );
  }

  @Get("sitemap-static.xml")
  staticSitemap(@Res() response: Response): void {
    const origin = publicOrigin();
    const paths = [
      "/",
      "/about",
      "/blog",
      "/careers",
      "/companies",
      "/contact",
      "/faqs",
      "/for-employers",
      "/help",
      "/how-it-works",
      "/privacy",
      "/terms",
    ];
    this.sendUrlSet(
      response,
      paths.map((path) => `${origin}${path}`),
    );
  }

  @Get("sitemap-jobs.xml")
  async jobsSitemap(
    @Query("page") pageValue: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const origin = publicOrigin();
    const page = this.parsePage(pageValue);
    let jobs: Job[];
    let total: number;
    try {
      total = await this.jobsRepository
        .createQueryBuilder("job")
        .where("job.isActive = :isActive", { isActive: true })
        .andWhere(
          "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
        )
        .getCount();
    } catch (error) {
      this.throwSitemapUnavailable("job", error);
    }
    this.assertSitemapPage(page, total);
    try {
      jobs = await this.jobsRepository
        .createQueryBuilder("job")
        .select(["job.id", "job.updatedAt", "job.createdAt"])
        .where("job.isActive = :isActive", { isActive: true })
        .andWhere(
          "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
        )
        .orderBy("job.createdAt", "DESC")
        .addOrderBy("job.id", "DESC")
        .skip((page - 1) * SITEMAP_PAGE_SIZE)
        .take(SITEMAP_PAGE_SIZE)
        .getMany();
    } catch (error) {
      this.throwSitemapUnavailable("job", error);
    }
    this.sendUrlSet(
      response,
      jobs.map((job) => `${origin}/share/jobs/${job.id}`),
      jobs.map((job) => job.updatedAt ?? job.createdAt),
    );
  }

  @Get("sitemap-companies.xml")
  async companiesSitemap(
    @Query("page") pageValue: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const origin = publicOrigin();
    const page = this.parsePage(pageValue);
    let organizations: PublicCompany[];
    let total: number;
    try {
      total = await this.companyDirectory.count();
    } catch (error) {
      this.throwSitemapUnavailable("company", error);
    }
    this.assertSitemapPage(page, total);
    try {
      organizations = await this.companyDirectory.sitemapPage(
        page,
        SITEMAP_PAGE_SIZE,
      );
    } catch (error) {
      this.throwSitemapUnavailable("company", error);
    }
    this.sendUrlSet(
      response,
      organizations.map(
        (organization) =>
          `${origin}/companies/${encodeURIComponent(organization.slug)}`,
      ),
      organizations.map((organization) => organization.updatedAt),
    );
  }

  @Get("sitemap-content.xml")
  async contentSitemap(
    @Query("page") pageValue: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const origin = publicOrigin();
    const page = this.parsePage(pageValue);
    let content: ContentEntry[];
    let total: number;
    const query = this.contentRepository
      .createQueryBuilder("content")
      .where("content.isPublished = :isPublished", { isPublished: true })
      .andWhere(
        "content.publishedAt IS NOT NULL AND content.publishedAt <= CURRENT_TIMESTAMP",
      )
      .andWhere("content.type IN (:...types)", {
        types: [ContentType.PAGE, ContentType.BLOG],
      });
    query.andWhere(
      "(content.type <> :pageType OR content.slug NOT IN (:...reservedPageSlugs))",
      {
        pageType: ContentType.PAGE,
        reservedPageSlugs: [...RESERVED_PUBLIC_PAGE_SLUGS],
      },
    );
    try {
      total = await query.getCount();
    } catch (error) {
      this.throwSitemapUnavailable("content", error);
    }
    this.assertSitemapPage(page, total);
    try {
      content = await query
        .select(["content.slug", "content.updatedAt"])
        .orderBy("content.updatedAt", "DESC")
        .skip((page - 1) * SITEMAP_PAGE_SIZE)
        .take(SITEMAP_PAGE_SIZE)
        .getMany();
    } catch (error) {
      this.throwSitemapUnavailable("content", error);
    }
    this.sendUrlSet(
      response,
      content.map(
        (entry) => `${origin}/pages/${encodeURIComponent(entry.slug)}`,
      ),
      content.map((entry) => entry.updatedAt),
    );
  }

  @Get("sitemap-taxonomy.xml")
  async taxonomySitemap(@Res() response: Response): Promise<void> {
    const origin = publicOrigin();
    let categories: string[];
    let locations: string[];
    try {
      const options = await this.jobsService.jobOptions();
      const activeJobFilter = (query: SelectQueryBuilder<Job>) =>
        query
          .where("job.isActive = :isActive", { isActive: true })
          .andWhere(
            "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
          );
      const categoryRows = await activeJobFilter(
        this.jobsRepository.createQueryBuilder("job"),
      )
        .select("DISTINCT job.category", "category")
        .andWhere("job.category IS NOT NULL")
        .getRawMany<{ category: string }>();
      const locationRows = await activeJobFilter(
        this.jobsRepository.createQueryBuilder("job"),
      )
        .select("DISTINCT job.location", "location")
        .getRawMany<{ location: string }>();
      const workplaceRows = await activeJobFilter(
        this.jobsRepository.createQueryBuilder("job"),
      )
        .select("DISTINCT job.workplaceType", "workplaceType")
        .getRawMany<{ workplaceType: string }>();
      const activeCategories = new Set(categoryRows.map((row) => row.category));
      const activeLocations = locationRows.map((row) => row.location);
      const hasRemoteJobs = workplaceRows.some(
        (row) => row.workplaceType === "remote",
      );
      categories = uniqueLandingValues(
        options.categories.filter((category) => activeCategories.has(category)),
      );
      locations = uniqueLandingValues(
        options.locations.filter((location) =>
          location.toLowerCase() === "remote"
            ? hasRemoteJobs
            : activeLocations.some((active) =>
                active.toLowerCase().includes(location.toLowerCase()),
              ),
        ),
      );
    } catch (error) {
      this.throwSitemapUnavailable("taxonomy", error);
    }
    const urls = [
      ...categories.map(
        (category) => `${origin}/jobs/categories/${landingSlug(category)}`,
      ),
      ...locations.map(
        (location) => `${origin}/jobs/locations/${landingSlug(location)}`,
      ),
    ];
    this.sendUrlSet(response, urls);
  }

  @Get("robots.txt")
  robots(@Res() response: Response): void {
    const origin = publicOrigin();
    response
      .type("text/plain")
      .set("Cache-Control", "public, max-age=3600")
      .send(
        `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${origin}/sitemap.xml\n`,
      );
  }

  private schemaEmploymentType(type: string): string {
    return (
      {
        "full-time": "FULL_TIME",
        "part-time": "PART_TIME",
        contract: "CONTRACTOR",
        internship: "INTERN",
        temporary: "TEMPORARY",
      }[type] ?? type.toUpperCase()
    );
  }

  private homepageJobCard(job: Job & { featuredPlacementTypes?: string[] }) {
    const salary =
      job.salaryMin === null && job.salaryMax === null
        ? "Salary not provided"
        : `${job.salaryCurrency} ${job.salaryMin ?? ""}${job.salaryMin !== null && job.salaryMax !== null ? "–" : ""}${job.salaryMax ?? ""} / ${job.salaryPeriod}`;
    const company = job.organizationId
      ? `<a href="/companies/id/${job.organizationId}">${escapeHtml(job.company)}</a>`
      : escapeHtml(job.company);
    return `<article class="job-card"><div class="job-card-top"><span class="company-icon" aria-hidden="true">${escapeHtml(job.company.trim().charAt(0) || "?")}</span>${job.featuredPlacementTypes?.includes("homepage") ? '<span class="preview-badge">Featured</span>' : ""}</div><h3><a href="/share/jobs/${job.id}">${escapeHtml(job.title)}</a></h3><p class="job-company">${company} · ${escapeHtml(job.location)}</p><div class="job-meta"><span>${escapeHtml(job.employmentType)}</span><span>${escapeHtml(job.workplaceType)}</span>${job.experience ? `<span>${escapeHtml(job.experience)}</span>` : ""}</div><div class="job-footer"><span><strong>${escapeHtml(salary)}</strong><br>Salary range as provided</span><span class="fresh">${escapeHtml(job.createdAt.toISOString().slice(0, 10))}</span></div></article>`;
  }

  private replaceElementContents(
    html: string,
    id: string,
    contents: string,
  ): string {
    const openTag = new RegExp(`<div\\b(?=[^>]*\\bid="${id}")[^>]*>`).exec(html);
    if (!openTag || openTag.index === undefined) {
      throw new ServiceUnavailableException(
        `Homepage section ${id} is missing.`,
      );
    }
    const contentStart = openTag.index + openTag[0].length;
    const tags = /<\/?div\b[^>]*>/g;
    tags.lastIndex = contentStart;
    let depth = 1;
    let tag: RegExpExecArray | null;
    while ((tag = tags.exec(html))) {
      if (tag[0].startsWith("</")) depth -= 1;
      else depth += 1;
      if (depth === 0) {
        return `${html.slice(0, contentStart)}${contents}${html.slice(tag.index)}`;
      }
    }
    throw new ServiceUnavailableException(
      `Homepage section ${id} is malformed.`,
    );
  }

  private addSitemapPages(
    sitemapUrls: string[],
    origin: string,
    path: string,
    total: number,
  ): void {
    const pageCount = Math.ceil(total / SITEMAP_PAGE_SIZE);
    for (let page = 1; page <= pageCount; page += 1) {
      sitemapUrls.push(`${origin}/${path}?page=${page}`);
    }
  }

  private parsePage(value?: string): number {
    if (value === undefined) return 1;
    if (!/^[1-9]\d*$/.test(value)) {
      throw new BadRequestException("Page must be a positive integer.");
    }
    const page = Number(value);
    if (!Number.isSafeInteger(page) || page > 1_000_000) {
      throw new BadRequestException("Page is outside the supported range.");
    }
    return page;
  }

  private assertSitemapPage(page: number, total: number): void {
    if (page > Math.max(1, Math.ceil(total / SITEMAP_PAGE_SIZE))) {
      throw new NotFoundException("This sitemap page does not exist.");
    }
  }

  private sendUrlSet(
    response: Response,
    urls: string[],
    lastModified?: Date[],
  ): void {
    const entries = urls.map((url, index) => {
      const lastmod = lastModified?.[index];
      return `<url><loc>${escapeXml(url)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString()}</lastmod>` : ""}</url>`;
    });
    response
      .type("application/xml")
      .set("Cache-Control", "public, max-age=300")
      .send(
        `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("")}</urlset>`,
      );
  }

  private throwSitemapUnavailable(inventory: string, error: unknown): never {
    this.logger.error(
      `${inventory} sitemap query failed (${error instanceof Error ? error.name : "unknown error"}).`,
    );
    throw new ServiceUnavailableException(
      "Sitemap data is temporarily unavailable.",
    );
  }

  private async showTaxonomyLanding(
    kind: "category" | "location",
    value: string,
    slug: string,
    page: number,
    response: Response,
  ): Promise<void> {
    const origin = publicOrigin();
    const path = `/jobs/${kind === "category" ? "categories" : "locations"}/${slug}`;
    const canonicalPath = page === 1 ? path : `${path}?page=${page}`;
    const canonical = `${origin}${canonicalPath}`;
    const title =
      kind === "category"
        ? `${value} jobs in India | esllp`
        : `${value} jobs | esllp`;
    const description =
      kind === "category"
        ? `Explore published ${value} job opportunities from hiring teams on esllp.`
        : value.toLowerCase() === "remote"
          ? "Explore published remote job opportunities from hiring teams on esllp."
          : `Explore published jobs in ${value} from hiring teams on esllp.`;
    const filter =
      kind === "category"
        ? { category: value }
        : value.toLowerCase() === "remote"
          ? { workplaceType: "remote" }
          : { location: value };
    const result = await this.jobsService.findAll({
      ...filter,
      page,
      limit: 50,
      sort: "newest",
    });
    const pageCount = Math.ceil(result.total / 50);
    if (page > Math.max(1, pageCount)) {
      throw new NotFoundException("This job listing page does not exist.");
    }
    const jobs = result.items.map((job, index) => ({
      "@type": "ListItem",
      position: (page - 1) * 50 + index + 1,
      url: `${origin}/share/jobs/${job.id}`,
      name: `${job.title} at ${job.company}`,
    }));
    const jsonLd = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: title,
      numberOfItems: result.total,
      itemListElement: jobs,
    }).replace(/</g, "\\u003c");
    const list = result.items.length
      ? `<ul>${result.items
          .map(
            (job) =>
              `<li><a href="/share/jobs/${encodeURIComponent(job.id)}">${escapeHtml(job.title)}</a> · ${escapeHtml(job.company)} · ${escapeHtml(job.location)} · ${escapeHtml(job.workplaceType)}</li>`,
          )
          .join("")}</ul>`
      : "<p>No published jobs match this page right now. Check back soon.</p>";
    const pagination =
      pageCount > 1
        ? `<nav aria-label="Job result pages"><span>Page ${page} of ${pageCount}</span>${page > 1 ? `<a rel="prev" href="${path}?page=${page - 1}">Previous</a>` : ""}${page < pageCount ? `<a rel="next" href="${path}?page=${page + 1}">Next</a>` : ""}</nav>`
        : "";
    const paginationMetadata = [
      page > 1
        ? `<link rel="prev" href="${escapeHtml(`${origin}${path}?page=${page - 1}`)}">`
        : "",
      page < pageCount
        ? `<link rel="next" href="${escapeHtml(`${origin}${path}?page=${page + 1}`)}">`
        : "",
    ].join("");
    response
      .type("html")
      .set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
      .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}">${result.total ? "" : '<meta name="robots" content="noindex,follow">'}
<link rel="canonical" href="${escapeHtml(canonical)}">${paginationMetadata}<meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description)}">
<script type="application/ld+json">${jsonLd}</script>
<link rel="stylesheet" href="/public-pages.css">
</head><body><a class="public-skip-link" href="#main-content">Skip to main content</a><header class="public-header"><nav class="public-nav" aria-label="Main navigation"><a class="public-brand" href="/">esllp</a><div class="public-nav-links"><a href="/search">Find a job</a><a href="/companies">Companies</a><a href="/for-employers">For employers</a><a href="/sign-in">Sign in</a></div></nav></header><main class="public-main" id="main-content"><p class="public-muted">esllp · Published job opportunities</p><h1>${escapeHtml(title)}</h1><p class="public-muted">${escapeHtml(description)}</p><p>${result.total} published role${result.total === 1 ? "" : "s"}</p>${list}${pagination}<p><a href="/search">Search all published jobs</a></p></main><footer class="public-footer"><div class="public-footer-inner"><span>© 2026 esllp</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></span></div></footer></body></html>`);
  }
}
