import {
  BadRequestException,
  Controller,
  DefaultValuePipe,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { Throttle } from "@nestjs/throttler";
import { createHash } from "node:crypto";
import { EmployerOrganization } from "./organization.entity";
import { PublicCompanyDirectoryService } from "../jobs/public-company-directory.service";
import { CandidateFileStorageService } from "../users/candidate-file-storage.service";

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

const publicOrigin = (): string => {
  const configured = process.env.PUBLIC_APP_URL?.trim();
  if (!configured) {
    throw new ServiceUnavailableException(
      "PUBLIC_APP_URL must be configured to serve canonical company pages.",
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

@Controller("companies")
export class PublicCompanyPagesController {
  constructor(private readonly directory: PublicCompanyDirectoryService) {}

  @Get()
  async directoryPage(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Res() response: Response,
  ): Promise<void> {
    this.assertPositivePage(page);
    const result = await this.directory.list(page, 12);
    const pageCount = Math.max(1, Math.ceil(result.total / result.limit));
    if (page > pageCount) {
      throw new NotFoundException("This company directory page was not found.");
    }

    const origin = publicOrigin();
    const canonical = `${origin}/companies${page > 1 ? `?page=${page}` : ""}`;
    const cards = result.items.length
      ? result.items
          .map((company) => {
            const safeLogo = this.safeCompanyLogoUrl(
              company.logoUrl,
              company.id,
            );
            return `<a class="public-card" href="/companies/${encodeURIComponent(company.slug)}">${safeLogo ? `<img class="public-company-logo" src="${escapeHtml(safeLogo)}" alt="${escapeHtml(company.name)} logo" referrerpolicy="no-referrer" loading="lazy">` : `<span class="public-company-mark" aria-hidden="true">${escapeHtml(company.name.trim().charAt(0) || "?")}</span>`}<h2>${escapeHtml(company.name)}</h2>${company.verificationStatus === "verified" ? '<span class="public-badge">Company verified</span>' : ""}<p class="public-muted">${escapeHtml(company.industry || "Hiring team")}</p><p>${company.openJobCount} current role${company.openJobCount === 1 ? "" : "s"}</p></a>`;
          })
          .join("")
      : '<p class="public-muted">There are no approved hiring companies with current published roles yet.</p>';
    const pagination = this.pagination(
      page,
      pageCount,
      (targetPage) =>
        `/companies${targetPage > 1 ? `?page=${targetPage}` : ""}`,
    );

    response
      .type("html")
      .set("Cache-Control", "public, max-age=60, stale-while-revalidate=120")
      .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Companies hiring now | esllp</title><meta name="description" content="Explore approved hiring companies and their current published job openings on esllp.">${result.total ? "" : '<meta name="robots" content="noindex,follow">'}<link rel="canonical" href="${escapeHtml(canonical)}"><link rel="stylesheet" href="/public-pages.css"></head>
<body><a class="public-skip-link" href="#main-content">Skip to main content</a><header class="public-header"><nav class="public-nav" aria-label="Main navigation"><a class="public-brand" href="/">esllp</a><div class="public-nav-links"><a href="/search">Find a job</a><a href="/companies" aria-current="page">Companies</a><a href="/for-employers">For employers</a><a href="/sign-in">Sign in</a></div></nav></header><main class="public-main" id="main-content"><p class="public-muted">esllp · Hiring teams</p><h1>Companies hiring now</h1><p class="public-muted">Discover approved hiring teams with current published roles.</p><p>${result.total} hiring compan${result.total === 1 ? "y" : "ies"}</p><div class="public-grid">${cards}</div>${pagination}</main><footer class="public-footer"><div class="public-footer-inner"><span>© 2026 esllp</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></span></div></footer></body></html>`);
  }

  @Get("id/:id")
  async byId(
    @Param("id", ParseIntPipe) id: number,
    @Query("jobsPage", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Res() response: Response,
  ): Promise<void> {
    this.assertPositivePage(page);
    const organization = await this.directory.findById(id);
    if (!organization)
      throw new NotFoundException("Company page was not found.");
    response.redirect(
      301,
      `/companies/${encodeURIComponent(organization.slug)}${page > 1 ? `?jobsPage=${page}` : ""}`,
    );
  }

  @Get(":slug")
  async bySlug(
    @Param("slug") slug: string,
    @Query("jobsPage", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Res() response: Response,
  ): Promise<void> {
    this.assertPositivePage(page);
    const organization = await this.directory.findBySlug(slug);
    if (!organization)
      throw new NotFoundException("Company page was not found.");
    return this.render(organization, page, response);
  }

  private async render(
    organization: EmployerOrganization,
    page: number,
    response: Response,
  ): Promise<void> {
    const result = await this.directory.currentJobs(organization.id, page, 20);
    const pageCount = Math.max(1, Math.ceil(result.total / result.limit));
    if (page > pageCount) {
      throw new NotFoundException("This company jobs page was not found.");
    }
    const origin = publicOrigin();
    const canonical = `${origin}/companies/${encodeURIComponent(organization.slug)}`;
    const title = `${organization.name} · Company and open jobs`;
    const description =
      organization.description?.trim() ||
      `Explore current job openings at ${organization.name}.`;
    const safeWebsite = this.safeExternalUrl(organization.website);
    const safeLogo = this.safeCompanyLogoUrl(
      organization.logoUrl,
      organization.id,
    );
    const structuredData = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: organization.name,
      url: safeWebsite ?? canonical,
      description,
      ...(safeLogo ? { logo: safeLogo } : {}),
    }).replace(/</g, "\\u003c");
    const jobCards = result.items.length
      ? result.items
          .map((job) => {
            const salary =
              job.salaryMin === null && job.salaryMax === null
                ? ""
                : `${job.salaryCurrency} ${job.salaryMin ?? ""}${job.salaryMin !== null && job.salaryMax !== null ? "–" : ""}${job.salaryMax ?? ""} / ${job.salaryPeriod}`;
            const skills = (job.skills ?? []).slice(0, 3);
            return `<article class="public-job"><h2><a href="/share/jobs/${job.id}">${escapeHtml(job.title)}</a></h2><p class="public-muted">${escapeHtml(job.location)} · ${escapeHtml(job.workplaceType)} · ${escapeHtml(job.employmentType)}${job.experience ? ` · ${escapeHtml(job.experience)}` : ""}</p>${salary ? `<p><strong>${escapeHtml(salary)}</strong> · Salary range as provided</p>` : ""}${skills.length ? `<p><strong>Skills:</strong> ${skills.map(escapeHtml).join(" · ")}</p>` : ""}${job.description ? `<p>${escapeHtml(job.description.slice(0, 800))}</p>` : ""}</article>`;
          })
          .join("")
      : "<p>There are no current public openings at this company.</p>";
    const pagination = this.pagination(
      page,
      pageCount,
      (targetPage) =>
        `/companies/${encodeURIComponent(organization.slug)}${targetPage > 1 ? `?jobsPage=${targetPage}` : ""}`,
    );
    const paginationMetadata = [
      page > 1
        ? `<link rel="prev" href="${escapeHtml(`${canonical}?jobsPage=${page - 1}`)}">`
        : "",
      page < pageCount
        ? `<link rel="next" href="${escapeHtml(`${canonical}?jobsPage=${page + 1}`)}">`
        : "",
    ].join("");
    response
      .type("html")
      .set("Cache-Control", "public, max-age=60, stale-while-revalidate=120")
      .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description.slice(0, 300))}"><link rel="canonical" href="${escapeHtml(page > 1 ? `${canonical}?jobsPage=${page}` : canonical)}">${paginationMetadata}<meta property="og:type" content="profile"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description.slice(0, 300))}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description.slice(0, 300))}"><script type="application/ld+json">${structuredData}</script><link rel="stylesheet" href="/public-pages.css"></head>
<body><a class="public-skip-link" href="#main-content">Skip to main content</a><header class="public-header"><nav class="public-nav" aria-label="Main navigation"><a class="public-brand" href="/">esllp</a><div class="public-nav-links"><a href="/search">Find a job</a><a href="/companies">Companies</a><a href="/for-employers">For employers</a><a href="/sign-in">Sign in</a></div></nav></header><main class="public-main" id="main-content"><p class="public-muted"><a href="/companies">Companies hiring now</a> · Company profile</p>${safeLogo ? `<img src="${escapeHtml(safeLogo)}" alt="${escapeHtml(organization.name)} logo" referrerpolicy="no-referrer" loading="lazy" style="max-width:180px;max-height:90px;object-fit:contain">` : ""}<h1>${escapeHtml(organization.name)}</h1>${organization.verificationStatus === "verified" ? '<p><span class="public-badge">Company verified</span></p><p class="public-muted">Company registration details were reviewed by the platform.</p>' : ""}<p>${escapeHtml(description)}</p>${organization.industry ? `<p><strong>Industry:</strong> ${escapeHtml(organization.industry)}</p>` : ""}${organization.companySize ? `<p><strong>Company size:</strong> ${escapeHtml(organization.companySize)}</p>` : ""}${safeWebsite ? `<p><a href="${escapeHtml(safeWebsite)}" rel="noopener noreferrer nofollow">${escapeHtml(safeWebsite)}</a></p>` : ""}<h2>Open jobs (${result.total})</h2>${jobCards}${pagination}</main><footer class="public-footer"><div class="public-footer-inner"><span>© 2026 esllp</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></span></div></footer></body></html>`);
  }

  private pagination(
    page: number,
    pageCount: number,
    href: (page: number) => string,
  ): string {
    if (pageCount <= 1) return "";
    return `<nav class="public-pagination" aria-label="Company pages"><span>Page ${page} of ${pageCount}</span>${page > 1 ? `<a rel="prev" href="${escapeHtml(href(page - 1))}">Previous</a>` : ""}${page < pageCount ? `<a rel="next" href="${escapeHtml(href(page + 1))}">Next</a>` : ""}</nav>`;
  }

  private safeExternalUrl(value: string | null): string | null {
    if (!value) return null;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) ? url.href : null;
    } catch {
      return null;
    }
  }

  private safeCompanyLogoUrl(
    value: string | null,
    organizationId: number,
  ): string | null {
    const internalUrl = `/api/public-companies/${organizationId}/logo`;
    if (value === internalUrl) return internalUrl;
    return this.safeExternalUrl(value);
  }

  private assertPositivePage(page: number): void {
    if (!Number.isSafeInteger(page) || page < 1 || page > 1_000_000) {
      throw new BadRequestException(
        "Page must be a positive supported integer.",
      );
    }
  }
}

@Controller("public-companies")
export class PublicCompaniesApiController {
  constructor(
    private readonly directory: PublicCompanyDirectoryService,
    private readonly fileStorage: CandidateFileStorageService,
  ) {}

  @Get(":id/logo")
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async logo(
    @Param("id", ParseIntPipe) id: number,
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const organization = await this.directory.findById(id);
    if (!organization?.logoStoragePath)
      throw new NotFoundException("This company logo was not found.");
    if (
      (await this.fileStorage.scanStatus(organization.logoStoragePath)) !==
      "clean"
    ) {
      throw new ServiceUnavailableException(
        "This company logo is unavailable until its security scan is complete.",
      );
    }
    const etag = `"${createHash("sha256")
      .update(organization.logoStoragePath)
      .digest("hex")}"`;
    response
      .set("ETag", etag)
      .set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
      .set("X-Content-Type-Options", "nosniff");
    if (request.get("If-None-Match") === etag) {
      response.status(304).end();
      return;
    }
    const image = await this.fileStorage.downloadForScan(
      organization.logoStoragePath,
    );
    response.type("image/webp").send(image);
  }

  @Get()
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=120")
  list(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query("limit", new DefaultValuePipe(6), ParseIntPipe) limit: number,
  ) {
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 1_000_000 ||
      !Number.isSafeInteger(limit) ||
      limit < 1
    ) {
      throw new BadRequestException(
        "Page and limit must be positive integers.",
      );
    }
    return this.directory.list(page, limit);
  }

  @Get("matches")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=120")
  async matches(@Query("name") name = "", @Query("website") website = "") {
    if (name.length > 160 || website.length > 500) {
      throw new BadRequestException(
        "Company name or website is longer than supported.",
      );
    }
    return this.directory.potentialMatches(name.trim(), website.trim());
  }
}
