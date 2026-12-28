import {
  Controller,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
  Res,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Response } from "express";
import { ContentEntry, ContentType } from "./content-entry.entity";
import { RESERVED_PUBLIC_PAGE_SLUGS } from "./content.constants";
import { ContentService } from "./content.service";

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
      "PUBLIC_APP_URL must be configured to serve canonical content pages.",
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

const reservedPageSlugs = new Set<string>(RESERVED_PUBLIC_PAGE_SLUGS);

@Controller()
export class PublicContentPagesController {
  constructor(private readonly contentService: ContentService) {}

  @Get("faqs")
  async faqs(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Res() response: Response,
  ): Promise<void> {
    await this.showCollection(ContentType.FAQ, page, response);
  }

  @Get("blog")
  async blog(
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("category") category: string | undefined,
    @Query("q") query: string | undefined,
    @Query("tag") tag: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    await this.showCollection(
      ContentType.BLOG,
      page,
      response,
      category,
      query,
      tag,
    );
  }

  @Get("pages/:slug")
  async show(
    @Param("slug") slug: string,
    @Res() response: Response,
  ): Promise<void> {
    let entry: ContentEntry;
    try {
      entry = await this.contentService.findPublished(slug);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      if (reservedPageSlugs.has(slug)) {
        response.redirect(301, `/${encodeURIComponent(slug)}`);
        return;
      }
      const redirectSlug =
        await this.contentService.findPublishedSlugRedirect(slug);
      if (!redirectSlug) throw error;
      response.redirect(301, `/pages/${encodeURIComponent(redirectSlug)}`);
      return;
    }
    if (entry.type === ContentType.PAGE && reservedPageSlugs.has(slug)) {
      response.redirect(301, `/${encodeURIComponent(slug)}`);
      return;
    }
    if (entry.type === ContentType.FAQ) {
      throw new NotFoundException("This content page is not available.");
    }

    await this.renderEntry(entry, `/pages/${encodeURIComponent(entry.slug)}`, response);
  }

  @Get("about")
  about(@Res() response: Response): Promise<void> {
    return this.showReservedPage("about", response);
  }

  @Get("contact")
  contact(@Res() response: Response): Promise<void> {
    return this.showReservedPage("contact", response);
  }

  @Get("privacy")
  privacy(@Res() response: Response): Promise<void> {
    return this.showReservedPage("privacy", response);
  }

  @Get("terms")
  terms(@Res() response: Response): Promise<void> {
    return this.showReservedPage("terms", response);
  }

  private async showReservedPage(
    slug: "about" | "contact" | "privacy" | "terms",
    response: Response,
  ): Promise<void> {
    let entry: ContentEntry | null = null;
    try {
      entry = await this.contentService.findPublished(slug);
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        if (slug === "about" || slug === "contact") {
          this.renderFallbackPage(slug, response, true);
          return;
        }
        throw error;
      }
    }
    if (entry?.type === ContentType.PAGE) {
      await this.renderEntry(entry, `/${slug}`, response);
      return;
    }
    if (slug === "about" || slug === "contact") {
      this.renderFallbackPage(slug, response, false);
      return;
    }
    this.renderMissingPolicyPage(slug, response);
  }

  private async renderEntry(
    entry: Awaited<ReturnType<ContentService["findPublished"]>>,
    canonicalPath: string,
    response: Response,
  ): Promise<void> {
    const origin = publicOrigin();
    const canonical = `${origin}${canonicalPath}`;
    const appUrl = `${origin}/`;
    const seoSettings = await this.contentService.getSeoSettings();
    const title = `${entry.seoTitle || entry.title} — ${seoSettings.siteTitle}`;
    const description = (
      entry.seoDescription ||
      entry.summary ||
      entry.body.replace(/\s+/g, " ").trim() ||
      seoSettings.defaultSeoDescription
    ).slice(0, 300);
    const paragraphs = entry.body
      .split(/\n{2,}/)
      .map(
        (paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`,
      )
      .join("");

    const editorialDetails = [
      entry.authorName ? `<span>By ${escapeHtml(entry.authorName)}</span>` : "",
      entry.publishedAt
        ? `<time datetime="${escapeHtml(entry.publishedAt.toISOString())}">${escapeHtml(new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(entry.publishedAt))}</time>`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const structuredData =
      entry.type === ContentType.BLOG
        ? JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            headline: entry.title,
            description,
            datePublished: entry.publishedAt?.toISOString(),
            dateModified: entry.updatedAt?.toISOString(),
            mainEntityOfPage: canonical,
            url: canonical,
            ...(entry.authorName
              ? { author: { "@type": "Person", name: entry.authorName } }
              : {}),
            publisher: {
              "@type": "Organization",
              name: seoSettings.siteTitle,
            },
            ...(entry.tags?.length ? { keywords: entry.tags.join(", ") } : {}),
          }).replace(/</g, "\\u003c")
        : "";
    const contactActions =
      entry.slug === "contact"
        ? `<p><a href="mailto:hello@esllp.in">Email support</a> · <a href="${escapeHtml(appUrl)}#contact">Open support in your account</a></p>`
        : "";

    response
      .type("text/html")
      .set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
      .send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <meta property="og:type" content="${entry.type === ContentType.BLOG ? "article" : "website"}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  ${structuredData ? `<script type="application/ld+json">${structuredData}</script>` : ""}
  <style>body{margin:0;padding:32px;font:16px/1.6 system-ui,sans-serif;color:#18322b;background:#f7f8f5}main{max-width:760px;margin:8vh auto;padding:32px;border:1px solid #e1e8e1;border-radius:16px;background:white}h1{line-height:1.2}p{color:#52645c}.button{display:inline-block;margin-top:20px;padding:12px 18px;border-radius:8px;color:white;background:#183d32;text-decoration:none;font-weight:700}</style>
</head>
<body><main><p><a href="${escapeHtml(appUrl)}">esllp</a> · ${escapeHtml(entry.type)}</p><h1>${escapeHtml(entry.title)}</h1>${editorialDetails ? `<p>${editorialDetails}</p>` : ""}${entry.category ? `<p>${escapeHtml(entry.category)}</p>` : ""}${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}${paragraphs}${entry.tags?.length ? `<p>${entry.tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join(" · ")}</p>` : ""}${contactActions}<a class="button" href="${escapeHtml(appUrl)}">Back to esllp</a></main></body>
</html>`);
  }

  private renderFallbackPage(
    slug: "about" | "contact",
    response: Response,
    cmsUnavailable: boolean,
  ): void {
    const origin = publicOrigin();
    const page =
      slug === "about"
        ? {
            title: "A more thoughtful way to find work",
            description:
              "esllp brings job discovery, candidate profiles and hiring workflows into one clear place.",
            body: "Search published opportunities, save roles to revisit, build your profile and follow applications. Employers can publish roles, review applications and coordinate interviews with their teams.",
          }
        : {
            title: "Contact esllp",
            description:
              "Get help with your account, a job listing, or your employer workspace.",
            body: "Email hello@esllp.in from the address associated with your account. Never send your password or a verification link.",
          };
    const notice = cmsUnavailable
      ? "<p role=\"status\">The latest page content could not be loaded. This is a temporary fallback.</p>"
      : "";
    response
      .type("text/html")
      .set("Cache-Control", "public, max-age=60")
      .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(page.title)} — esllp</title><meta name="description" content="${escapeHtml(page.description)}"><link rel="canonical" href="${escapeHtml(`${origin}/${slug}`)}"><meta property="og:title" content="${escapeHtml(page.title)} — esllp"><meta property="og:description" content="${escapeHtml(page.description)}"><meta property="og:url" content="${escapeHtml(`${origin}/${slug}`)}"><link rel="stylesheet" href="/public-pages.css"></head><body><a class="public-skip-link" href="#main-content">Skip to main content</a><header class="public-header"><nav class="public-nav" aria-label="Main navigation"><a class="public-brand" href="/">esllp</a><div class="public-nav-links"><a href="/search">Find a job</a><a href="/companies">Companies</a><a href="/contact">Contact</a></div></nav></header><main class="public-main" id="main-content"><h1>${escapeHtml(page.title)}</h1><p>${escapeHtml(page.description)}</p><p>${escapeHtml(page.body)}</p>${notice}${slug === "contact" ? '<p><a href="/#contact">Open support in your account</a></p>' : ""}</main><footer class="public-footer"><div class="public-footer-inner"><span>© 2026 esllp</span><span><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></span></div></footer></body></html>`);
  }

  private renderMissingPolicyPage(
    slug: "privacy" | "terms",
    response: Response,
  ): void {
    const title = slug === "privacy" ? "Privacy policy" : "Terms of use";
    const origin = publicOrigin();
    response
      .status(503)
      .type("text/html")
      .set("Cache-Control", "no-store")
      .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} — esllp</title><meta name="robots" content="noindex,follow"><link rel="canonical" href="${escapeHtml(`${origin}/${slug}`)}"></head><body><main><h1>${title}</h1><p>This policy is not currently available. Contact <a href="mailto:hello@esllp.in">hello@esllp.in</a> for assistance.</p><a href="/">Return to esllp</a></main></body></html>`);
  }

  private async showCollection(
    type: ContentType.FAQ | ContentType.BLOG,
    page: number,
    response: Response,
    category?: string,
    query?: string,
    tag?: string,
  ): Promise<void> {
    const { items: entries, total, categories, limit } =
      await this.contentService.listPublishedPage(
        type,
        page,
        10,
        category,
        query,
        tag,
      );
    const pageCount = Math.max(1, Math.ceil(total / limit));
    if (page > pageCount) {
      throw new NotFoundException("This content listing page does not exist.");
    }
    const isFaq = type === ContentType.FAQ;
    const path = isFaq ? "/faqs" : "/blog";
    const makePath = (
      targetPage: number,
      targetCategory = category,
      targetQuery = query,
      targetTag = tag,
    ) => {
      const params = new URLSearchParams();
      if (targetCategory) params.set("category", targetCategory);
      if (targetQuery) params.set("q", targetQuery);
      if (targetTag) params.set("tag", targetTag);
      if (targetPage > 1) params.set("page", String(targetPage));
      const query = params.toString();
      return `${path}${query ? `?${query}` : ""}`;
    };
    const canonicalPath = makePath(page);
    const seoSettings = await this.contentService.getSeoSettings();
    const title = isFaq
      ? "Frequently asked questions"
      : "Career resources and the esllp blog";
    const description = isFaq
      ? "Find answers to common questions about job discovery, applications, and hiring on esllp."
      : query
        ? `Career resources matching “${query.trim()}” on esllp.`
        : category
          ? `Career resources and articles about ${category} on esllp.`
          : seoSettings.defaultSeoDescription || seoSettings.siteDescription;
    const origin = publicOrigin();
    const canonical = `${origin}${canonicalPath}`;
    const jsonLd = isFaq
      ? JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: entries.map((entry) => ({
            "@type": "Question",
            name: entry.title,
            acceptedAnswer: {
              "@type": "Answer",
              text: entry.body,
            },
          })),
        }).replace(/</g, "\\u003c")
      : "";
    const items = entries
      .map((entry) =>
        isFaq
          ? `<article><h2>${escapeHtml(entry.title)}</h2><p>${escapeHtml(entry.body).replace(/\n/g, "<br>")}</p></article>`
            : `<article><h2><a href="/pages/${encodeURIComponent(entry.slug)}">${escapeHtml(entry.title)}</a></h2>${entry.authorName ? `<p>By ${escapeHtml(entry.authorName)}</p>` : ""}${entry.category ? `<p>${escapeHtml(entry.category)}</p>` : ""}${entry.publishedAt ? `<p><time datetime="${escapeHtml(entry.publishedAt.toISOString())}">${escapeHtml(new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(entry.publishedAt))}</time></p>` : ""}${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}${entry.tags?.length ? `<p>${entry.tags.map((value) => `<a href="${escapeHtml(makePath(1, category, query, value))}">${escapeHtml(value)}</a>`).join(" · ")}</p>` : ""}<a href="/pages/${encodeURIComponent(entry.slug)}">Read more</a></article>`,
      )
      .join("");
    const searchForm = !isFaq
      ? `<form action="/blog" method="get" role="search"><label>Search resources <input name="q" type="search" maxlength="120" value="${escapeHtml(query ?? "")}"></label><label>Category <select name="category"><option value="">All categories</option>${categories
            .map(
              (value) =>
                `<option value="${escapeHtml(value)}"${value === category ? " selected" : ""}>${escapeHtml(value)}</option>`,
            )
            .join("")}</select></label><button type="submit">Search</button></form>`
      : "";
    const categoryLinks =
      !isFaq && categories.length
          ? `<nav aria-label="Blog categories"><a href="${path}">All resources</a>${categories
              .map(
                (value) =>
                  `<a href="${escapeHtml(makePath(1, value))}"${value === category ? ' aria-current="page"' : ""}>${escapeHtml(value)}</a>`,
              )
              .join("")}</nav>`
          : "";
    const pagination =
      pageCount > 1
          ? `<nav aria-label="Content pages">${page > 1 ? `<a rel="prev" href="${escapeHtml(makePath(page - 1))}">Previous</a>` : ""}<span>Page ${page} of ${pageCount}</span>${page < pageCount ? `<a rel="next" href="${escapeHtml(makePath(page + 1))}">Next</a>` : ""}</nav>`
          : "";

    response
      .type("text/html")
      .set("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
      .send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — ${escapeHtml(seoSettings.siteTitle)}</title><meta name="description" content="${escapeHtml(description)}"><link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:type" content="website"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description)}">
${query || tag ? '<meta name="robots" content="noindex,follow">' : ""}
${jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : ""}
<style>body{margin:0;padding:24px;font:16px/1.6 system-ui,sans-serif;color:#18322b;background:#f7f8f5}main{max-width:900px;margin:6vh auto;padding:32px;border:1px solid #e1e8e1;border-radius:16px;background:white}h1{line-height:1.2}article{padding:18px 0;border-top:1px solid #e1e8e1}a{color:#17665a}p{color:#52645c}nav{display:flex;gap:16px;flex-wrap:wrap;margin:20px 0}nav span{padding:6px 0}</style></head>
<body><main><p><a href="/">esllp · Public content</a></p><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>${searchForm}${categoryLinks}<p>${total} published ${isFaq ? "answer" : "resource"}${total === 1 ? "" : "s"}</p>${items || "<p>No published content yet.</p>"}${pagination}</main></body></html>`);
  }
}
