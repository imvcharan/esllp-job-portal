import {
  BadRequestException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseEnumPipe,
  Query,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ContentType } from "./content-entry.entity";
import { ContentService } from "./content.service";

@Controller("content")
export class ContentController {
  constructor(private readonly contentService: ContentService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async list(
    @Query("type", new ParseEnumPipe(ContentType, { optional: true }))
    type?: ContentType,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
    @Query("category") category?: string,
    @Query("q") query?: string,
    @Query("tag") tag?: string,
  ) {
    if (
      page !== undefined ||
      limit !== undefined ||
      category !== undefined ||
      query !== undefined ||
      tag !== undefined
    ) {
      if (type !== ContentType.FAQ && type !== ContentType.BLOG) {
        throw new BadRequestException(
          "Only FAQ and blog content can be paginated.",
        );
      }
      const result = await this.contentService.listPublishedPage(
        type,
        this.parsePositiveInteger(page ?? "1", "page"),
        this.parsePositiveInteger(limit ?? "10", "limit"),
        category,
        query,
        tag,
      );
      return {
        ...result,
        items: result.items.map((entry) => this.toPublicContent(entry)),
      };
    }
    const entries = await this.contentService.listPublished(type);
    return entries.map((entry) => this.toPublicContent(entry));
  }

  @Get("seo-settings")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  seoSettings() {
    return this.contentService.getSeoSettings();
  }

  @Get(":slug")
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async get(@Param("slug") slug: string) {
    let entry;
    try {
      entry = await this.contentService.findPublished(slug);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      const redirectSlug =
        await this.contentService.findPublishedSlugRedirect(slug);
      if (!redirectSlug) throw error;
      return { redirectSlug };
    }
    return this.toPublicContent(entry);
  }

  private toPublicContent(
    entry: Awaited<ReturnType<ContentService["findPublished"]>>,
  ) {
    const {
      id,
      type,
      slug,
      title,
      summary,
      body,
      category,
      authorName,
      tags,
      seoTitle,
      seoDescription,
      bannerPlacement,
      imageUrl,
      imageAlt,
      ctaLabel,
      ctaUrl,
      publishedAt,
      createdAt,
      updatedAt,
    } = entry;
    return {
      id,
      type,
      slug,
      title,
      summary,
      body,
      category,
      authorName,
      tags,
      seoTitle,
      seoDescription,
      bannerPlacement,
      imageUrl,
      imageAlt,
      ctaLabel,
      ctaUrl,
      publishedAt,
      createdAt,
      updatedAt,
    };
  }

  private parsePositiveInteger(value: string, label: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new BadRequestException(
        `${label} must be a positive whole number.`,
      );
    }
    return parsed;
  }
}
