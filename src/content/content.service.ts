import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import {
  DataSource,
  EntityManager,
  ArrayContains,
  ILike,
  LessThanOrEqual,
  QueryFailedError,
  Repository,
} from "typeorm";
import { AuditService } from "../audit/audit.service";
import {
  BannerPlacement,
  ContentEntry,
  ContentReviewStatus,
  ContentType,
} from "./content-entry.entity";
import { ContentEntryRevision } from "./content-entry-revision.entity";
import { RESERVED_PUBLIC_PAGE_SLUGS } from "./content.constants";
import { CreateContentEntryDto } from "./dto/create-content-entry.dto";
import { UpdateContentEntryDto } from "./dto/update-content-entry.dto";

export interface ContentSeoSettingsView {
  siteTitle: string;
  siteDescription: string;
  defaultSeoTitle: string;
  defaultSeoDescription: string;
  updatedAt: Date;
}

const reservedPageSlugs = new Set<string>(RESERVED_PUBLIC_PAGE_SLUGS);

@Injectable()
export class ContentService {
  constructor(
    @InjectRepository(ContentEntry)
    private readonly contentRepository: Repository<ContentEntry>,
    @InjectRepository(ContentEntryRevision)
    private readonly revisionsRepository: Repository<ContentEntryRevision>,
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async listPublished(type?: ContentType): Promise<ContentEntry[]> {
    return this.contentRepository.find({
      where: type
        ? {
            type,
            isPublished: true,
            publishedAt: LessThanOrEqual(new Date()),
          }
        : { isPublished: true, publishedAt: LessThanOrEqual(new Date()) },
      order: { publishedAt: "DESC", id: "DESC" },
      take: 100,
    });
  }

  async listPublishedPage(
    type: ContentType.FAQ | ContentType.BLOG,
    page: number,
    limit = 10,
    category?: string,
    query?: string,
    tag?: string,
  ) {
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new BadRequestException("Page must be a positive whole number.");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException("Page size must be between 1 and 50.");
    }
    if (
      (category !== undefined || query !== undefined || tag !== undefined) &&
      type !== ContentType.BLOG
    ) {
      throw new BadRequestException(
        "Search filters are only available for blog posts.",
      );
    }
    if (category !== undefined && category.length > 80) {
      throw new BadRequestException("Category must be 80 characters or fewer.");
    }
    if (query !== undefined && query.length > 120) {
      throw new BadRequestException("Search must be 120 characters or fewer.");
    }
    if (tag !== undefined && tag.length > 50) {
      throw new BadRequestException("Tag must be 50 characters or fewer.");
    }
    const baseWhere = {
      type,
      isPublished: true,
      publishedAt: LessThanOrEqual(new Date()),
      ...(category ? { category } : {}),
      ...(tag ? { tags: ArrayContains([tag]) } : {}),
    };
    const searchTerm = query?.trim();
    const where = searchTerm
      ? [
          { ...baseWhere, title: ILike(`%${searchTerm}%`) },
          { ...baseWhere, summary: ILike(`%${searchTerm}%`) },
          { ...baseWhere, body: ILike(`%${searchTerm}%`) },
        ]
      : baseWhere;

    const [items, total] = await this.contentRepository.findAndCount({
      where,
      order: { publishedAt: "DESC", id: "DESC" },
      skip: (page - 1) * limit,
      take: limit,
    });
    const categories =
      type === ContentType.BLOG
        ? (
            await this.contentRepository
              .createQueryBuilder("content")
              .select("DISTINCT content.category", "category")
              .where("content.type = :type", { type })
              .andWhere("content.isPublished = :isPublished", {
                isPublished: true,
              })
              .andWhere("content.publishedAt <= :now", { now: new Date() })
              .andWhere("content.category IS NOT NULL")
              .orderBy("category", "ASC")
              .getRawMany<{ category: string }>()
          ).map((row) => row.category)
        : [];
    return { items, total, page, limit, categories };
  }

  async findPublished(slug: string): Promise<ContentEntry> {
    const entry = await this.contentRepository.findOne({
      where: {
        slug,
        isPublished: true,
        publishedAt: LessThanOrEqual(new Date()),
      },
    });
    if (!entry) throw new NotFoundException("Content not found");
    return entry;
  }

  async findPublishedSlugRedirect(slug: string): Promise<string | null> {
    const redirect = await this.contentRepository
      .createQueryBuilder("content")
      .innerJoin(
        ContentEntryRevision,
        "revision",
        "revision.contentEntryId = content.id",
      )
      .select("content.slug", "slug")
      .where("revision.slug = :slug", { slug })
      .andWhere("content.slug <> :slug", { slug })
      .andWhere("content.isPublished = :isPublished", { isPublished: true })
      .andWhere("content.publishedAt <= :now", { now: new Date() })
      .orderBy("revision.createdAt", "DESC")
      .getRawOne<{ slug: string }>();
    return redirect?.slug ?? null;
  }

  listAll(): Promise<ContentEntry[]> {
    return this.contentRepository.find({
      order: { updatedAt: "DESC", id: "DESC" },
      take: 500,
    });
  }

  async listAdminPage(
    page = 1,
    limit = 25,
    query?: string,
    type?: ContentType,
    status?: ContentReviewStatus,
  ) {
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new BadRequestException("Page must be a positive whole number.");
    }
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException("Page size must be between 1 and 100.");
    }
    if (query && query.length > 120) {
      throw new BadRequestException("Search must be 120 characters or fewer.");
    }
    const builder = this.contentRepository.createQueryBuilder("content");
    if (type) builder.andWhere("content.type = :type", { type });
    if (status) {
      builder.andWhere("content.review_status = :status", { status });
    }
    const searchTerm = query?.trim();
    if (searchTerm) {
      builder.andWhere(
        "(content.title ILIKE :search OR content.slug ILIKE :search OR content.body ILIKE :search)",
        { search: `%${searchTerm}%` },
      );
    }
    const [items, total] = await builder
      .orderBy("content.updated_at", "DESC")
      .addOrderBy("content.id", "DESC")
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    return { items, total, page, limit };
  }

  async getSeoSettings(): Promise<ContentSeoSettingsView> {
    const rows = (await this.dataSource.query(
      `SELECT site_title AS "siteTitle",
              site_description AS "siteDescription",
              default_seo_title AS "defaultSeoTitle",
              default_seo_description AS "defaultSeoDescription",
              updated_at AS "updatedAt"
       FROM content_seo_settings WHERE id = 1`,
    )) as ContentSeoSettingsView[];
    if (!rows[0]) throw new NotFoundException("Global SEO settings not found.");
    return rows[0];
  }

  async updateSeoSettings(
    actorId: number,
    values: {
      siteTitle: string;
      siteDescription: string;
      defaultSeoTitle: string;
      defaultSeoDescription: string;
    },
    ip?: string,
  ): Promise<ContentSeoSettingsView> {
    return this.dataSource.transaction(async (manager) => {
      const rows = (await manager.query(
        `INSERT INTO content_seo_settings
          (id, site_title, site_description, default_seo_title,
           default_seo_description, updated_by_user_id, updated_at)
         VALUES (1, $1, $2, $3, $4, $5, now())
         ON CONFLICT (id) DO UPDATE SET
           site_title = EXCLUDED.site_title,
           site_description = EXCLUDED.site_description,
           default_seo_title = EXCLUDED.default_seo_title,
           default_seo_description = EXCLUDED.default_seo_description,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_at = now()
         RETURNING site_title AS "siteTitle",
                   site_description AS "siteDescription",
                   default_seo_title AS "defaultSeoTitle",
                   default_seo_description AS "defaultSeoDescription",
                   updated_at AS "updatedAt"`,
        [
          values.siteTitle.trim(),
          values.siteDescription.trim(),
          values.defaultSeoTitle.trim(),
          values.defaultSeoDescription.trim(),
          actorId,
        ],
      )) as ContentSeoSettingsView[];
      await this.auditService.record(
        {
          actorUserId: actorId,
          action: "content.seo_settings.update",
          targetType: "content_seo_settings",
          targetId: "1",
          details: { siteTitle: values.siteTitle.trim() },
          ipAddress: ip,
        },
        manager,
      );
      return rows[0];
    });
  }

  async listRevisions(contentEntryId: number): Promise<ContentEntryRevision[]> {
    const entry = await this.contentRepository.findOneBy({
      id: contentEntryId,
    });
    if (!entry) throw new NotFoundException("Content not found");
    return this.revisionsRepository.find({
      where: { contentEntryId },
      order: { version: "DESC" },
      take: 100,
    });
  }

  async create(
    actorId: number,
    dto: CreateContentEntryDto,
    ip?: string,
  ): Promise<ContentEntry> {
    if (dto.isPublished) {
      throw new BadRequestException(
        "New content must be saved as a draft and approved before publication.",
      );
    }
    this.validateReservedPageSlug(dto.type, dto.slug);
    this.validateBanner(
      dto.type,
      dto.bannerPlacement,
      dto.imageUrl,
      dto.imageAlt,
      dto.ctaLabel,
      dto.ctaUrl,
    );
    this.validateSafeUrl(dto.imageUrl, "Image URL");
    this.validateSafeUrl(dto.ctaUrl, "CTA URL");
    const { publishAt, ...contentValues } = dto;
    try {
      return await this.dataSource.transaction(async (manager) => {
        const contentRepository = manager.getRepository(ContentEntry);
        const entry = contentRepository.create({
          ...contentValues,
          isPublished: dto.isPublished ?? false,
          reviewStatus: ContentReviewStatus.DRAFT,
          reviewedByUserId: null,
          reviewedAt: null,
          bannerPlacement: dto.bannerPlacement ?? null,
          imageUrl: dto.imageUrl ?? null,
          imageAlt: dto.imageAlt ?? null,
          ctaLabel: dto.ctaLabel ?? null,
          ctaUrl: dto.ctaUrl ?? null,
          publishedAt: this.publicationTimestamp(
            dto.isPublished ?? false,
            publishAt,
          ),
          createdByUserId: actorId,
          updatedByUserId: actorId,
        });
        const saved = await contentRepository.save(entry);
        await this.saveRevision(manager, saved, actorId);
        await this.recordChange(actorId, "content.create", saved, ip, manager);
        return saved;
      });
    } catch (error) {
      this.throwIfSlugConflict(error);
      throw error;
    }
  }

  async update(
    actorId: number,
    id: number,
    dto: UpdateContentEntryDto,
    ip?: string,
  ): Promise<ContentEntry> {
    this.validateSafeUrl(dto.imageUrl, "Image URL");
    this.validateSafeUrl(dto.ctaUrl, "CTA URL");
    try {
      return await this.dataSource.transaction(async (manager) => {
        const contentRepository = manager.getRepository(ContentEntry);
        const entry = await contentRepository.findOne({
          where: { id },
          lock: { mode: "pessimistic_write" },
        });
        if (!entry) throw new NotFoundException("Content not found");
        const nextType = dto.type ?? entry.type;
        const nextSlug = dto.slug ?? entry.slug;
        if (
          entry.type === ContentType.PAGE &&
          reservedPageSlugs.has(entry.slug) &&
          (nextType !== ContentType.PAGE || nextSlug !== entry.slug)
        ) {
          throw new BadRequestException(
            "Built-in informational pages must keep their reserved slug and page type.",
          );
        }
        this.validateReservedPageSlug(
          nextType,
          nextSlug,
        );

        const wasPublished = entry.isPublished;
        const currentPublishedAt = entry.publishedAt;
        const { publishAt, ...contentUpdates } = dto;
        const editorialFields = Object.entries(contentUpdates)
          .filter(([key]) => key !== "isPublished")
          .filter(([key, value]) => {
            const previous = (entry as unknown as Record<string, unknown>)[key];
            return JSON.stringify(previous) !== JSON.stringify(value);
          });
        if (
          dto.isPublished === true &&
          (editorialFields.length > 0 ||
            entry.reviewStatus !== ContentReviewStatus.APPROVED)
        ) {
          throw new BadRequestException(
            "Content must be approved by a different reviewer before publication.",
          );
        }
        if (editorialFields.length > 0) {
          entry.reviewStatus = ContentReviewStatus.DRAFT;
          entry.reviewedByUserId = null;
          entry.reviewedAt = null;
          entry.isPublished = false;
          entry.publishedAt = null;
        }
        Object.assign(entry, contentUpdates, { updatedByUserId: actorId });
        this.validateBanner(
          entry.type,
          entry.bannerPlacement,
          entry.imageUrl,
          entry.imageAlt,
          entry.ctaLabel,
          entry.ctaUrl,
        );
        this.validateSafeUrl(entry.imageUrl, "Image URL");
        this.validateSafeUrl(entry.ctaUrl, "CTA URL");
        const isPublished = dto.isPublished ?? entry.isPublished;
        if (dto.isPublished === false) {
          entry.reviewStatus = ContentReviewStatus.DRAFT;
          entry.reviewedByUserId = null;
          entry.reviewedAt = null;
        } else if (dto.isPublished === true) {
          entry.reviewStatus = ContentReviewStatus.PUBLISHED;
        }
        if (dto.isPublished === false) {
          entry.publishedAt = this.publicationTimestamp(false, publishAt);
        } else if (publishAt !== undefined) {
          const alreadyPublic =
            wasPublished &&
            currentPublishedAt !== null &&
            currentPublishedAt.getTime() <= Date.now();
          if (publishAt !== null || !alreadyPublic) {
            entry.publishedAt = this.publicationTimestamp(
              isPublished,
              publishAt,
            );
          }
        } else if (dto.isPublished === true && entry.publishedAt === null) {
          entry.publishedAt = this.publicationTimestamp(isPublished, publishAt);
        }
        const saved = await contentRepository.save(entry);
        await this.saveRevision(manager, saved, actorId);
        await this.recordChange(actorId, "content.update", saved, ip, manager);
        return saved;
      });
    } catch (error) {
      this.throwIfSlugConflict(error);
      throw error;
    }
  }

  async submitForReview(
    actorId: number,
    id: number,
    ip?: string,
  ): Promise<ContentEntry> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(ContentEntry);
      const entry = await repository.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!entry) throw new NotFoundException("Content not found");
      if (
        entry.isPublished ||
        entry.reviewStatus === ContentReviewStatus.PUBLISHED
      ) {
        throw new BadRequestException(
          "Unpublish content before requesting review.",
        );
      }
      if (entry.reviewStatus !== ContentReviewStatus.DRAFT) {
        throw new BadRequestException("Only a draft can be submitted for review.");
      }
      entry.reviewStatus = ContentReviewStatus.IN_REVIEW;
      entry.updatedByUserId = actorId;
      const saved = await repository.save(entry);
      await this.saveRevision(manager, saved, actorId);
      await this.recordChange(
        actorId,
        "content.submit_for_review",
        saved,
        ip,
        manager,
      );
      return saved;
    });
  }

  async review(
    actorId: number,
    id: number,
    approved: boolean,
    reason: string,
    ip?: string,
  ): Promise<ContentEntry> {
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(ContentEntry);
      const entry = await repository.findOne({
        where: { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!entry) throw new NotFoundException("Content not found");
      if (entry.reviewStatus !== ContentReviewStatus.IN_REVIEW) {
        throw new BadRequestException("Content is not awaiting review.");
      }
      if (entry.createdByUserId === actorId) {
        throw new BadRequestException("Authors cannot review their own content.");
      }
      entry.reviewStatus = approved
        ? ContentReviewStatus.APPROVED
        : ContentReviewStatus.DRAFT;
      entry.reviewedByUserId = approved ? actorId : null;
      entry.reviewedAt = approved ? new Date() : null;
      entry.updatedByUserId = actorId;
      const saved = await repository.save(entry);
      await this.saveRevision(manager, saved, actorId);
      await this.recordChange(
        actorId,
        approved ? "content.approve" : "content.request_changes",
        saved,
        ip,
        manager,
      );
      await this.auditService.record(
        {
          actorUserId: actorId,
          action: approved
            ? "content.review.approved"
            : "content.review.changes_requested",
          targetType: "content",
          targetId: String(saved.id),
          details: {
            reason: reason.trim(),
            authorUserId: saved.createdByUserId,
          },
          ipAddress: ip,
        },
        manager,
      );
      return saved;
    });
  }

  async restoreRevision(
    actorId: number,
    contentEntryId: number,
    revisionId: number,
    ip?: string,
  ): Promise<ContentEntry> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const contentRepository = manager.getRepository(ContentEntry);
        const revisionsRepository = manager.getRepository(ContentEntryRevision);
        const entry = await contentRepository.findOne({
          where: { id: contentEntryId },
          lock: { mode: "pessimistic_write" },
        });
        if (!entry) throw new NotFoundException("Content not found");
        const revision = await revisionsRepository.findOneBy({
          id: revisionId,
          contentEntryId,
        });
        if (!revision) throw new NotFoundException("Content revision not found");

        Object.assign(entry, {
          type: revision.type,
          slug: revision.slug,
          title: revision.title,
          summary: revision.summary,
          body: revision.body,
          category: revision.category,
          authorName: revision.authorName,
          tags: revision.tags,
          seoTitle: revision.seoTitle,
          seoDescription: revision.seoDescription,
          reviewStatus: ContentReviewStatus.DRAFT,
          reviewedByUserId: null,
          reviewedAt: null,
          bannerPlacement: revision.bannerPlacement,
          imageUrl: revision.imageUrl,
          imageAlt: revision.imageAlt,
          ctaLabel: revision.ctaLabel,
          ctaUrl: revision.ctaUrl,
          isPublished: false,
          publishedAt: null,
          updatedByUserId: actorId,
        });
        const saved = await contentRepository.save(entry);
        await this.saveRevision(manager, saved, actorId);
        await this.recordChange(
          actorId,
          "content.restore",
          saved,
          ip,
          manager,
        );
        return saved;
      });
    } catch (error) {
      this.throwIfSlugConflict(error);
      throw error;
    }
  }

  private async saveRevision(
    manager: EntityManager,
    entry: ContentEntry,
    actorId: number,
  ): Promise<ContentEntryRevision> {
    const revisionsRepository = manager.getRepository(ContentEntryRevision);
    const latestRevision = await revisionsRepository.findOne({
      where: { contentEntryId: entry.id },
      order: { version: "DESC" },
    });
    return revisionsRepository.save(
      revisionsRepository.create({
        contentEntryId: entry.id,
        version: (latestRevision?.version ?? 0) + 1,
        type: entry.type,
        slug: entry.slug,
        title: entry.title,
        summary: entry.summary,
        body: entry.body,
        category: entry.category,
        authorName: entry.authorName,
        tags: entry.tags,
        seoTitle: entry.seoTitle,
        seoDescription: entry.seoDescription,
        reviewStatus: entry.reviewStatus,
        reviewedByUserId: entry.reviewedByUserId,
        reviewedAt: entry.reviewedAt,
        bannerPlacement: entry.bannerPlacement,
        imageUrl: entry.imageUrl,
        imageAlt: entry.imageAlt,
        ctaLabel: entry.ctaLabel,
        ctaUrl: entry.ctaUrl,
        isPublished: entry.isPublished,
        publishedAt: entry.publishedAt,
        createdByUserId: actorId,
      }),
    );
  }

  private async recordChange(
    actorId: number,
    action: string,
    entry: ContentEntry,
    ip?: string,
    manager?: EntityManager,
  ): Promise<void> {
    await this.auditService.record(
      {
        actorUserId: actorId,
        action,
        targetType: "content",
        targetId: String(entry.id),
        details: {
          type: entry.type,
          slug: entry.slug,
          isPublished: entry.isPublished,
          scheduledAt:
            entry.isPublished &&
            entry.publishedAt &&
            entry.publishedAt.getTime() > Date.now()
              ? entry.publishedAt.toISOString()
              : null,
        },
        ipAddress: ip,
      },
      manager,
    );
  }

  private publicationTimestamp(
    isPublished: boolean,
    publishAt?: string | null,
  ): Date | null {
    if (!isPublished) {
      if (publishAt != null) {
        throw new BadRequestException(
          "Content must be marked published before it can be scheduled.",
        );
      }
      return null;
    }

    if (!publishAt) return new Date();
    const requestedAt = new Date(publishAt);
    if (Number.isNaN(requestedAt.getTime())) {
      throw new BadRequestException("Publish time must be a valid date.");
    }
    return requestedAt.getTime() > Date.now() ? requestedAt : new Date();
  }

  private validateBanner(
    type?: ContentType,
    placement?: BannerPlacement | null,
    imageUrl?: string | null,
    imageAlt?: string | null,
    ctaLabel?: string | null,
    ctaUrl?: string | null,
  ): void {
    if (type !== undefined && type !== ContentType.BANNER) {
      if (placement || imageUrl || imageAlt || ctaLabel || ctaUrl) {
        throw new BadRequestException(
          "Banner fields can only be used with banner content.",
        );
      }
      return;
    }
    if (
      type === ContentType.BANNER &&
      (!placement || !imageUrl?.trim() || !imageAlt?.trim())
    ) {
      throw new BadRequestException(
        "Banners require a placement, image URL, and descriptive image alt text.",
      );
    }
    if (Boolean(ctaLabel?.trim()) !== Boolean(ctaUrl?.trim())) {
      throw new BadRequestException(
        "Banner CTA label and destination must be provided together.",
      );
    }
  }

  private validateReservedPageSlug(type: ContentType, slug: string): void {
    if (type !== ContentType.PAGE && reservedPageSlugs.has(slug)) {
      throw new BadRequestException(
        "Reserved informational slugs can only be used by public pages.",
      );
    }
  }

  private validateSafeUrl(value: string | null | undefined, label: string) {
    if (!value) return;
    const trimmed = value.trim();
    if (
      trimmed.length > 2048 ||
      /[\u0000-\u0020\\]/.test(trimmed) ||
      trimmed.startsWith("//")
    ) {
      throw new BadRequestException(
        `${label} must be a safe HTTP(S) or site-relative URL.`,
      );
    }
    if (trimmed.startsWith("/")) return;
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new BadRequestException(
        `${label} must be a safe HTTP(S) or site-relative URL.`,
      );
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new BadRequestException(
        `${label} must be a safe HTTP(S) or site-relative URL.`,
      );
    }
  }

  private throwIfSlugConflict(error: unknown): void {
    if (
      error instanceof QueryFailedError &&
      typeof error.driverError === "object" &&
      error.driverError !== null &&
      "code" in error.driverError &&
      error.driverError.code === "23505"
    ) {
      throw new ConflictException(
        "A content item with this slug already exists",
      );
    }
  }
}
