import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { InjectRepository } from "@nestjs/typeorm";
import { Brackets, EntityManager, Repository } from "typeorm";
import { Job } from "./job.entity";
import { jobExperienceFilterSql } from "./job-experience-filter";
import {
  JOB_SALARY_CURRENCIES,
  JOB_SALARY_PERIODS,
} from "./job.constants";
import { EmployerApprovalStatus, User, UserRole } from "../users/user.entity";
import { CreateJobDto } from "./dto/create-job.dto";
import { UpdateJobDto } from "./dto/update-job.dto";
import { CandidateProfile } from "../users/candidate-profile.entity";
import {
  matchesCareerEvidence,
  matchesRoleTitle,
} from "../users/candidate-profile-matching";
import { analyzeSkillGap } from "../intelligence/local-assistance";
import { EmailDeliveryService } from "../auth/email-delivery.service";
import {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} from "../employers/organization-member.entity";
import { EmployerOrganization } from "../employers/organization.entity";
import { employerPlanLimits } from "../employers/employer-entitlements";
import { FeaturedJobPlacement } from "../employers/featured-job-placement.entity";
import { CandidateSavedSearchesService } from "../users/candidate-saved-searches.service";
import {
  currentJobDeadlineDate,
  jobPublicationError,
  normalizeJobSkills,
} from "./job.constants";
import {
  matchesCandidateLocation,
  matchSalaryPreference,
} from "./profile-preferences";
import { CandidateApplication } from "../users/candidate-application.entity";
import { CandidateSavedJob } from "../users/candidate-saved-job.entity";
import { Report, ReportTargetType } from "../reports/report.entity";
import { PlatformConfigurationService } from "../platform-config/platform-configuration.service";
import { RedisCacheService } from "../infrastructure/redis-cache.service";
import { OpenSearchService } from "../infrastructure/open-search.service";
import { CandidateFileStorageService } from "../users/candidate-file-storage.service";
import { backgroundWorkersEnabled } from "../infrastructure/process-role";
import { RazorpayConfigurationService } from "../payments/razorpay-configuration.service";
import { CreateFeaturedPlacementDto } from "./dto/create-featured-placement.dto";

type PublicJobSearchResult = {
  items: Array<Job & { featuredPlacementTypes: string[] }>;
  total: number;
  page: number;
  limit: number;
  companies: string[];
};

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private jobAlertWorker: NodeJS.Timeout | null = null;
  private jobExpiryWorker: NodeJS.Timeout | null = null;
  private processingJobAlerts = false;
  private readonly publicJobQueries = new Map<
    string,
    Promise<PublicJobSearchResult>
  >();
  private readonly publicCompanyQueries = new Map<string, Promise<string[]>>();
  private publicCompanyCache: {
    generation: number;
    expiresAt: number;
    companies: string[];
  } | null = null;
  private publicJobCacheGeneration = 0;

  constructor(
    @InjectRepository(Job)
    private readonly jobsRepository: Repository<Job>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(CandidateProfile)
    private readonly profilesRepository: Repository<CandidateProfile>,
    @InjectRepository(EmployerOrganizationMember)
    private readonly organizationMembers: Repository<EmployerOrganizationMember>,
    @InjectRepository(FeaturedJobPlacement)
    private readonly featuredPlacements: Repository<FeaturedJobPlacement>,
    private readonly auditService: AuditService,
    private readonly emailDelivery: EmailDeliveryService,
    private readonly savedSearchesService: CandidateSavedSearchesService,
    private readonly platformConfiguration: PlatformConfigurationService,
    private readonly razorpayConfiguration: RazorpayConfigurationService,
    @Optional()
    @Inject(RedisCacheService)
    private readonly cache: RedisCacheService | null = null,
    @Optional()
    @Inject(OpenSearchService)
    private readonly search: OpenSearchService | null = null,
    @Optional()
    @Inject(CandidateFileStorageService)
    private readonly fileStorage: CandidateFileStorageService | null = null,
  ) {}

  async onModuleInit() {
    if (!backgroundWorkersEnabled()) return;
    await this.jobsRepository.manager.query(`
      UPDATE job_alert_generation_outbox
      SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'queued' END,
          locked_at = NULL, next_attempt_at = now(), updated_at = now()
      WHERE status = 'processing'
        AND (locked_at IS NULL OR locked_at < now() - INTERVAL '2 minutes')
    `);
    this.jobAlertWorker = setInterval(() => {
      void this.processPendingJobAlerts().catch((error: unknown) => {
        this.logger.error(
          `Job alert generation worker failed: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
      });
    }, 15_000);
    this.jobAlertWorker.unref();
    this.jobExpiryWorker = setInterval(() => {
      void this.expireDueJobs().catch((error: unknown) => {
        this.logger.error(
          `Job expiry worker failed: ${
            error instanceof Error ? error.message : "unknown database error"
          }`,
        );
      });
    }, 60_000);
    this.jobExpiryWorker.unref();
    void this.expireDueJobs().catch((error: unknown) => {
      this.logger.error(
        `Initial job expiry scan failed: ${
          error instanceof Error ? error.message : "unknown database error"
        }`,
      );
    });
  }

  onModuleDestroy() {
    if (this.jobAlertWorker) clearInterval(this.jobAlertWorker);
    if (this.jobExpiryWorker) clearInterval(this.jobExpiryWorker);
  }

  async expireDueJobs(limit = 100): Promise<number> {
    const result = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const rows = (await manager.query(
          `
          WITH due_jobs AS (
            SELECT id
            FROM jobs
            WHERE is_active = true
              AND application_deadline <
                (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date
            ORDER BY application_deadline ASC, id ASC
            LIMIT $1
            FOR UPDATE SKIP LOCKED
          )
          UPDATE jobs AS job
          SET is_active = false,
              moderation_status = 'closed',
              updated_at = CURRENT_TIMESTAMP,
              moderation_note = 'Closed automatically after the application deadline.'
          FROM due_jobs
          WHERE job.id = due_jobs.id
          RETURNING job.id
          `,
          [Math.max(1, Math.min(500, limit))],
        )) as Array<{ id: number }>;
        const startedPlacements = (await manager.query(
          `UPDATE featured_job_placements
           SET status = 'active', updated_at = now()
           WHERE status = 'scheduled'
             AND starts_at <= now() AND ends_at > now()
           RETURNING job_id AS "jobId", placement_type AS "placementType"`,
        )) as Array<{ jobId: number; placementType: string }>;
        for (const placement of startedPlacements) {
          if (placement.placementType === "email") {
            await this.enqueueJobAlertGeneration(
              placement.jobId,
              manager,
              true,
            );
          }
        }
        for (const { id } of rows) {
          await this.search?.enqueueJob(id, manager);
        }
        const expiredPlacements = (await manager.query(
          `UPDATE featured_job_placements
           SET status = 'expired', updated_at = now()
           WHERE status IN ('scheduled', 'active') AND ends_at <= now()
           RETURNING id`,
        )) as Array<{ id: number }>;
        return {
          expiredJobs: rows,
          placementChanges: startedPlacements.length + expiredPlacements.length,
        };
      },
    );
    if (result.expiredJobs.length || result.placementChanges)
      await this.invalidatePublicJobCache();
    return result.expiredJobs.length;
  }

  private async withFeaturedPlacementTypes(
    jobs: Job[],
  ): Promise<Array<Job & { featuredPlacementTypes: string[] }>> {
    if (!jobs.length) return [];
    const rows = (await this.jobsRepository.manager.query(
      `SELECT job_id AS "jobId", placement_type AS "placementType"
       FROM featured_job_placements
       WHERE job_id = ANY($1::integer[])
         AND status IN ('scheduled', 'active')
         AND starts_at <= now() AND ends_at > now()`,
      [jobs.map((job) => job.id)],
    )) as Array<{ jobId: number; placementType: string }>;
    const typesByJob = new Map<number, string[]>();
    for (const row of rows) {
      const types = typesByJob.get(row.jobId) ?? [];
      types.push(row.placementType);
      typesByJob.set(row.jobId, types);
    }
    return jobs.map((job) =>
      Object.assign(job, {
        featuredPlacementTypes: typesByJob.get(job.id) ?? [],
      }),
    );
  }

  async listFeaturedPlacements() {
    return this.featuredPlacements
      .createQueryBuilder("placement")
      .innerJoin(Job, "job", "job.id = placement.jobId")
      .innerJoin(
        EmployerOrganization,
        "organization",
        "organization.id = placement.organizationId",
      )
      .select("placement.id", "id")
      .addSelect("placement.jobId", "jobId")
      .addSelect("job.title", "jobTitle")
      .addSelect("placement.organizationId", "organizationId")
      .addSelect("organization.name", "organizationName")
      .addSelect("placement.placementType", "placementType")
      .addSelect("placement.startsAt", "startsAt")
      .addSelect("placement.endsAt", "endsAt")
      .addSelect("placement.status", "status")
      .addSelect("placement.paymentReference", "paymentReference")
      .orderBy("placement.createdAt", "DESC")
      .getRawMany();
  }

  async createFeaturedPlacement(
    dto: CreateFeaturedPlacementDto,
    actor: AuthenticatedUser,
    commercialOrderId?: number,
  ) {
    const paymentReference = dto.paymentReference?.trim() || null;
    const complimentaryReason = dto.complimentaryReason?.trim() || null;
    if (dto.fundingType === "paid_reference" && !paymentReference) {
      throw new BadRequestException(
        "Record a payment reference for this paid placement.",
      );
    }
    if (dto.fundingType === "complimentary" && !complimentaryReason) {
      throw new BadRequestException(
        "Record why this complimentary placement was authorized.",
      );
    }
    if (
      dto.fundingType === "paid_reference" &&
      complimentaryReason
    ) {
      throw new BadRequestException(
        "A paid placement cannot include a complimentary authorization reason.",
      );
    }
    if (dto.fundingType === "complimentary" && paymentReference) {
      throw new BadRequestException(
        "A complimentary placement cannot include a payment reference.",
      );
    }
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (
      Number.isNaN(startsAt.getTime()) ||
      Number.isNaN(endsAt.getTime()) ||
      endsAt <= startsAt ||
      endsAt <= new Date()
    ) {
      throw new BadRequestException(
        "Choose a valid future placement window with the end after the start.",
      );
    }
    const placement = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const jobs = manager.getRepository(Job);
        const observedJob = await jobs.findOneBy({ id: dto.jobId });
        if (!observedJob)
          throw new NotFoundException(`Job ${dto.jobId} was not found.`);
        if (observedJob.organizationId === null)
          throw new BadRequestException(
            "Featured placements are only available for company-owned jobs.",
          );
        const organization = await manager
          .getRepository(EmployerOrganization)
          .findOne({
            where: { id: observedJob.organizationId },
            lock: { mode: "pessimistic_write" },
          });
        if (!organization)
          throw new NotFoundException("Company workspace was not found.");
        const job = await jobs.findOne({
          where: { id: dto.jobId },
          lock: { mode: "pessimistic_write" },
        });
        if (!job || job.organizationId !== organization.id)
          throw new ConflictException(
            "The job’s company changed. Reload and try again.",
          );
        if (
          !job.isActive ||
          (job.applicationDeadline &&
            job.applicationDeadline < currentJobDeadlineDate())
        ) {
          throw new BadRequestException(
            "Only currently published jobs can be featured.",
          );
        }
        const overlapping = await manager.query(
          `SELECT id
           FROM featured_job_placements
           WHERE job_id = $1 AND placement_type = $2
             AND status IN ('scheduled', 'active')
             AND starts_at < $4 AND ends_at > $3
           LIMIT 1`,
          [job.id, dto.placementType, startsAt, endsAt],
        );
        if (overlapping.length) {
          throw new ConflictException(
            "This job already has an overlapping placement of that type.",
          );
        }
        const saved = await manager.getRepository(FeaturedJobPlacement).save({
          jobId: job.id,
          organizationId: organization.id,
          placementType: dto.placementType,
          startsAt,
          endsAt,
          status: startsAt > new Date() ? "scheduled" : "active",
          fundingType: dto.fundingType,
          paymentReference,
          commercialOrderId: commercialOrderId ?? null,
          complimentaryReason,
          cancellationReason: null,
        });
        if (saved.placementType === "email" && saved.status === "active") {
          await this.enqueueJobAlertGeneration(saved.jobId, manager, true);
        }
        return saved;
      },
    );
    await this.auditService.record({
      actorUserId: actor.id,
      action: commercialOrderId
        ? "employer.featured_job_placement_purchased"
        : "admin.featured_job_placement_created",
      targetType: "featured_job_placement",
      targetId: placement.id,
      details: {
        jobId: placement.jobId,
        organizationId: placement.organizationId,
        placementType: placement.placementType,
        fundingType: placement.fundingType,
        paymentReference: placement.paymentReference,
        commercialOrderId: placement.commercialOrderId,
        complimentaryReason: placement.complimentaryReason,
      },
    });
    await this.invalidatePublicJobCache();
    return placement;
  }

  async activatePaidJob(
    jobId: number,
    organizationId: number,
    commercialOrderId: number,
  ) {
    const activated = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const organizations = manager.getRepository(EmployerOrganization);
        const organization = await organizations.findOne({
          where: { id: organizationId },
          lock: { mode: "pessimistic_write" },
        });
        if (!organization) return false;
        const jobs = manager.getRepository(Job);
        const job = await jobs.findOne({
          where: { id: jobId, organizationId },
          lock: { mode: "pessimistic_write" },
        });
        if (!job || job.moderationStatus !== "approved") return false;
        if (job.isActive) return job.paidPostingOrderId === commercialOrderId;
        if (jobPublicationError(job)) return false;
        if (
          job.applicationDeadline &&
          job.applicationDeadline < currentJobDeadlineDate()
        )
          return false;
        job.isActive = true;
        job.publishedAt = new Date();
        job.paidPostingOrderId = commercialOrderId;
        const saved = await jobs.save(job);
        await this.search?.enqueueJob(saved.id, manager);
        await this.enqueueJobAlertGeneration(saved.id, manager);
        return true;
      },
    );
    if (!activated) return false;
    await this.invalidatePublicJobCache();
    await this.processJobAlert(jobId);
    return true;
  }

  async cancelFeaturedPlacement(
    placementId: number,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    const cancellationReason = reason.trim();
    if (cancellationReason.length < 5) {
      throw new BadRequestException(
        "Provide a cancellation reason of at least 5 characters.",
      );
    }
    const saved = await this.featuredPlacements.manager.transaction(
      async (manager) => {
        const placements = manager.getRepository(FeaturedJobPlacement);
        const placement = await placements.findOne({
          where: { id: placementId },
          lock: { mode: "pessimistic_write" },
        });
        if (!placement)
          throw new NotFoundException("Featured placement was not found.");
        if (!["scheduled", "active"].includes(placement.status))
          throw new ConflictException(
            "Only scheduled or active featured placements can be cancelled.",
          );
        placement.status = "cancelled";
        placement.cancellationReason = cancellationReason;
        const updated = await placements.save(placement);
        await this.auditService.record(
          {
            actorUserId: actor.id,
            action: "admin.featured_job_placement_cancelled",
            targetType: "featured_job_placement",
            targetId: updated.id,
            details: {
              jobId: updated.jobId,
              organizationId: updated.organizationId,
              reason: cancellationReason,
            },
          },
          manager,
        );
        return updated;
      },
    );
    await this.invalidatePublicJobCache();
    return saved;
  }

  jobOptions() {
    return this.platformConfiguration.jobOptions();
  }

  async publicDiscoveryOptions(): Promise<{
    categories: string[];
    locations: string[];
    industries: string[];
    employmentTypes: string[];
    workplaceTypes: string[];
  }> {
    const [options, activeTaxonomies] = await Promise.all([
      this.platformConfiguration.jobOptions(),
      this.jobsRepository
        .createQueryBuilder("job")
        .select("DISTINCT job.category", "category")
        .addSelect("job.location", "location")
        .addSelect("job.industry", "industry")
        .addSelect("job.employmentType", "employmentType")
        .addSelect("job.workplaceType", "workplaceType")
        .where("job.isActive = true")
        .andWhere(
          "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
        )
        .getRawMany<{
          category: string | null;
          location: string;
          industry: string | null;
          employmentType: string;
          workplaceType: string;
        }>(),
    ]);
    const categoriesWithJobs = new Set(
      activeTaxonomies
        .map((row) => row.category)
        .filter((category): category is string => Boolean(category)),
    );
    const locationsWithJobs = activeTaxonomies.map((row) => row.location);
    const industriesWithJobs = new Set(
      activeTaxonomies
        .map((row) => row.industry)
        .filter((industry): industry is string => Boolean(industry)),
    );
    const employmentTypesWithJobs = new Set(
      activeTaxonomies.map((row) => row.employmentType),
    );
    const workplaceTypesWithJobs = new Set(
      activeTaxonomies.map((row) => row.workplaceType),
    );
    const hasRemoteJobs = activeTaxonomies.some(
      (row) => row.workplaceType === "remote",
    );
    return {
      categories: options.categories.filter((category) =>
        categoriesWithJobs.has(category),
      ),
      locations: options.locations.filter((location) =>
        location.toLowerCase() === "remote"
          ? hasRemoteJobs
          : locationsWithJobs.some((active) =>
              active.toLowerCase().includes(location.toLowerCase()),
            ),
      ),
      industries: options.industries.filter((industry) =>
        industriesWithJobs.has(industry),
      ),
      employmentTypes: options.employmentTypes.filter((type) =>
        employmentTypesWithJobs.has(type),
      ),
      workplaceTypes: options.workplaceTypes.filter((type) =>
        workplaceTypesWithJobs.has(type),
      ),
    };
  }

  async findAll(filters: {
    query?: string;
    location?: string;
    page?: number;
    limit?: number;
    workplaceType?: string;
    employmentType?: string;
    experience?: string;
    company?: string;
    category?: string;
    industry?: string;
    minimumSalary?: number;
    maximumSalary?: number;
    salaryCurrency?: string;
    salaryPeriod?: string;
    freshnessDays?: number;
    sort?: string;
    skill?: string;
  }): Promise<PublicJobSearchResult> {
    this.validateSearchFilters(filters);
    const page = Math.min(10_000, Math.max(1, filters.page ?? 1));
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const cacheGeneration = this.publicJobCacheGeneration;
    const cacheKey = `public-jobs:${cacheGeneration}:${Buffer.from(JSON.stringify({ ...filters, page, limit })).toString("base64url")}`;
    const cached = await this.cache?.get(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        this.logger.warn("Ignoring malformed public job cache entry.");
      }
    }
    const inFlight = this.publicJobQueries.get(cacheKey);
    if (inFlight) return inFlight;

    const load = this.loadPublicJobResults(
      filters,
      page,
      limit,
      cacheGeneration,
    ).then(
      async (response) => {
        if (cacheGeneration === this.publicJobCacheGeneration) {
          await this.cache?.set(cacheKey, JSON.stringify(response), 30);
        }
        return response;
      },
    );
    this.publicJobQueries.set(cacheKey, load);
    try {
      return await load;
    } finally {
      if (this.publicJobQueries.get(cacheKey) === load) {
        this.publicJobQueries.delete(cacheKey);
      }
    }
  }

  private async loadPublicJobResults(
    filters: {
      query?: string;
      location?: string;
      page?: number;
      limit?: number;
      workplaceType?: string;
      employmentType?: string;
      experience?: string;
      company?: string;
      category?: string;
      industry?: string;
      minimumSalary?: number;
      maximumSalary?: number;
      salaryCurrency?: string;
      salaryPeriod?: string;
      freshnessDays?: number;
      sort?: string;
      skill?: string;
    },
    page: number,
    limit: number,
    cacheGeneration: number,
  ): Promise<PublicJobSearchResult> {
    const remoteLocation =
      filters.location?.trim().toLowerCase() === "remote";
    const searchIds =
      filters.query || (filters.location && !remoteLocation)
        ? ((await this.search?.searchIds({
            query: filters.query,
            location: remoteLocation ? undefined : filters.location,
          })) ?? null)
        : null;
    const queryBuilder = this.jobsRepository
      .createQueryBuilder("job")
      .where("job.isActive = :isActive", { isActive: true })
      .andWhere(
        "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
      )
      .take(limit)
      .skip((page - 1) * limit);

    if (searchIds?.length) {
      queryBuilder.andWhere("job.id IN (:...searchIds)", { searchIds });
    }

    const queryTerms = filters.query?.trim().split(/\s+/).filter(Boolean) ?? [];
    for (const [index, term] of queryTerms.entries()) {
      const parameter = `queryTerm${index}`;
      const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
      queryBuilder.andWhere(
        new Brackets((where) => {
          where
            .where(`job.title ILIKE :${parameter} ESCAPE '\\'`, {
              [parameter]: pattern,
            })
            .orWhere(`job.company ILIKE :${parameter} ESCAPE '\\'`, {
              [parameter]: pattern,
            })
            .orWhere(`job.description ILIKE :${parameter} ESCAPE '\\'`, {
              [parameter]: pattern,
            })
            .orWhere(
              `EXISTS (
                SELECT 1
                FROM jsonb_array_elements_text(job.skills) AS job_skill(skill)
                WHERE job_skill.skill ILIKE :${parameter} ESCAPE '\\'
              )`,
              { [parameter]: pattern },
            );
        }),
      );
    }

    const location = filters.location?.trim();
    if (location?.toLowerCase() === "remote") {
      queryBuilder.andWhere("job.workplaceType = :remoteWorkplaceType", {
        remoteWorkplaceType: "remote",
      });
    } else if (location) {
      queryBuilder.andWhere("job.location ILIKE :location ESCAPE '\\'", {
        location: `%${location.replace(/[\\%_]/g, "\\$&")}%`,
      });
    }

    if (filters.skill !== undefined && typeof filters.skill !== "string") {
      throw new BadRequestException("Skill filters must be text.");
    }
    const skill = filters.skill?.trim();
    if (skill) {
      if (skill.length > 60) {
        throw new BadRequestException(
          "Skill filters must be 60 characters or fewer.",
        );
      }
      queryBuilder.andWhere(
        `EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(job.skills) AS job_skill(skill)
          WHERE job_skill.skill ILIKE :skill
        )`,
        { skill: `%${skill.replace(/[\\%_]/g, "\\$&")}%` },
      );
    }

    if (filters.workplaceType) {
      queryBuilder.andWhere("job.workplaceType = :workplaceType", {
        workplaceType: filters.workplaceType,
      });
    }
    if (filters.employmentType) {
      queryBuilder.andWhere("job.employmentType = :employmentType", {
        employmentType: filters.employmentType,
      });
    }
    if (filters.company) {
      queryBuilder.andWhere("LOWER(job.company) = LOWER(:company)", {
        company: filters.company,
      });
    }
    if (filters.category) {
      queryBuilder.andWhere("job.category = :category", {
        category: filters.category,
      });
    }
    if (filters.industry) {
      queryBuilder.andWhere("job.industry = :industry", {
        industry: filters.industry,
      });
    }
    if (filters.minimumSalary && filters.minimumSalary > 0) {
      queryBuilder
        .andWhere(
          "COALESCE(job.salaryMax, job.salaryMin) >= :minimumSalary",
          {
            minimumSalary: filters.minimumSalary,
          },
        );
    }
    if (
      filters.maximumSalary !== undefined &&
      filters.maximumSalary >= 0
    ) {
      queryBuilder.andWhere(
        "COALESCE(job.salaryMin, job.salaryMax) <= :maximumSalary",
        { maximumSalary: filters.maximumSalary },
      );
    }
    if (
      (filters.minimumSalary !== undefined && filters.minimumSalary > 0) ||
      filters.maximumSalary !== undefined
    ) {
      queryBuilder
        .andWhere("job.salaryCurrency = :salaryCurrency", {
          salaryCurrency: filters.salaryCurrency ?? "INR",
        })
        .andWhere("job.salaryPeriod = :salaryPeriod", {
          salaryPeriod: filters.salaryPeriod ?? "year",
        });
    } else {
      if (filters.salaryCurrency) {
        queryBuilder.andWhere("job.salaryCurrency = :salaryCurrency", {
          salaryCurrency: filters.salaryCurrency,
        });
      }
      if (filters.salaryPeriod) {
        queryBuilder.andWhere("job.salaryPeriod = :salaryPeriod", {
          salaryPeriod: filters.salaryPeriod,
        });
      }
    }
    if (filters.freshnessDays && filters.freshnessDays > 0) {
      queryBuilder.andWhere(
        "job.createdAt >= NOW() - (:freshnessDays * INTERVAL '1 day')",
        { freshnessDays: filters.freshnessDays },
      );
    }
    if (
      filters.experience === "early" ||
      filters.experience === "mid" ||
      filters.experience === "senior"
    ) {
      queryBuilder.andWhere(
        jobExperienceFilterSql("job.experience", filters.experience),
      );
    }

    const featuredOrdering = `EXISTS (
      SELECT 1 FROM featured_job_placements placement
      WHERE placement.job_id = job.id
        AND placement.placement_type IN ('homepage', 'search')
        AND placement.status IN ('scheduled', 'active')
        AND placement.starts_at <= now() AND placement.ends_at > now()
    )`;
    const searchPosition = searchIds?.length
      ? `array_position(ARRAY[${searchIds.join(",")}]::integer[], job.id)`
      : null;
    if (filters.sort === "salary") {
      queryBuilder
        .orderBy(featuredOrdering, "DESC")
        .addOrderBy("job.salaryCurrency", "ASC")
        .addOrderBy("job.salaryPeriod", "ASC")
        .addOrderBy(
          "COALESCE(job.salaryMax, job.salaryMin)",
          "DESC",
          "NULLS LAST",
        )
        .addOrderBy("job.createdAt", "DESC");
      if (searchPosition) queryBuilder.addOrderBy(searchPosition, "ASC");
      queryBuilder.addOrderBy("job.id", "DESC");
    } else if (filters.sort === "title") {
      queryBuilder
        .orderBy(featuredOrdering, "DESC")
        .addOrderBy("job.title", "ASC")
        .addOrderBy("job.createdAt", "DESC");
      if (searchPosition) queryBuilder.addOrderBy(searchPosition, "ASC");
      queryBuilder.addOrderBy("job.id", "DESC");
    } else {
      queryBuilder.orderBy(featuredOrdering, "DESC");
      if (searchPosition) queryBuilder.addOrderBy(searchPosition, "ASC");
      queryBuilder.addOrderBy("job.createdAt", "DESC");
      queryBuilder.addOrderBy("job.id", "DESC");
    }

    const [items, total] = await queryBuilder.getManyAndCount();
    const itemsWithPlacements = await this.withFeaturedPlacementTypes(items);
    const response = {
      items: itemsWithPlacements,
      total,
      page,
      limit,
      companies: await this.getPublicCompanies(cacheGeneration),
    };
    return response;
  }

  private async getPublicCompanies(generation: number): Promise<string[]> {
    if (
      this.publicCompanyCache?.generation === generation &&
      this.publicCompanyCache.expiresAt > Date.now()
    ) {
      return this.publicCompanyCache.companies;
    }
    const cacheKey = `public-jobs:${generation}:companies`;
    const cached =
      generation === this.publicJobCacheGeneration
        ? await this.cache?.get(cacheKey)
        : null;
    if (cached) {
      try {
        const companies: unknown = JSON.parse(cached);
        if (
          Array.isArray(companies) &&
          companies.every((company) => typeof company === "string")
        ) {
          return companies;
        }
      } catch {
        this.logger.warn("Ignoring malformed public company cache entry.");
      }
    }

    const inFlight = this.publicCompanyQueries.get(cacheKey);
    if (inFlight) return inFlight;
    const load = this.jobsRepository
      .createQueryBuilder("job")
      .select("DISTINCT job.company", "company")
      .where("job.isActive = :isActive", { isActive: true })
      .andWhere(
        "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
      )
      .orderBy("job.company", "ASC")
      .getRawMany<{ company: string }>()
      .then(async (rows) => {
        const companies = rows.map(({ company }) => company);
        if (generation === this.publicJobCacheGeneration) {
          this.publicCompanyCache = {
            generation,
            expiresAt: Date.now() + 30_000,
            companies,
          };
          await this.cache?.set(cacheKey, JSON.stringify(companies), 30);
        }
        return companies;
      });
    this.publicCompanyQueries.set(cacheKey, load);
    try {
      return await load;
    } finally {
      if (this.publicCompanyQueries.get(cacheKey) === load) {
        this.publicCompanyQueries.delete(cacheKey);
      }
    }
  }

  private validateSearchFilters(filters: {
    query?: string;
    location?: string;
    workplaceType?: string;
    employmentType?: string;
    experience?: string;
    company?: string;
    category?: string;
    industry?: string;
    salaryCurrency?: string;
    salaryPeriod?: string;
    sort?: string;
    skill?: string;
    minimumSalary?: number;
    maximumSalary?: number;
    freshnessDays?: number;
  }): void {
    const limits: Array<[string, unknown, number]> = [
      ["Search text", filters.query, 120],
      ["Location", filters.location, 120],
      ["Workplace type", filters.workplaceType, 80],
      ["Employment type", filters.employmentType, 80],
      ["Experience", filters.experience, 40],
      ["Company", filters.company, 120],
      ["Category", filters.category, 120],
      ["Industry", filters.industry, 120],
      ["Salary currency", filters.salaryCurrency, 3],
      ["Salary period", filters.salaryPeriod, 20],
      ["Sort", filters.sort, 20],
      ["Skill", filters.skill, 60],
    ];
    for (const [label, value, maxLength] of limits) {
      if (value !== undefined && typeof value !== "string") {
        throw new BadRequestException(`${label} filters must be text.`);
      }
      if (typeof value === "string" && value.length > maxLength) {
        throw new BadRequestException(
          `${label} filters must be ${maxLength} characters or fewer.`,
        );
      }
    }
    if (
      filters.minimumSalary !== undefined &&
      (!Number.isSafeInteger(filters.minimumSalary) ||
        filters.minimumSalary < 0 ||
        filters.minimumSalary > 2_000_000_000)
    ) {
      throw new BadRequestException(
        "Minimum salary is outside the supported range.",
      );
    }
    if (
      filters.freshnessDays !== undefined &&
      (!Number.isSafeInteger(filters.freshnessDays) ||
        filters.freshnessDays < 0 ||
        filters.freshnessDays > 3_650)
    ) {
      throw new BadRequestException(
        "Freshness must be between 0 and 3650 days.",
      );
    }
    if (
      filters.maximumSalary !== undefined &&
      (!Number.isSafeInteger(filters.maximumSalary) ||
        filters.maximumSalary < 0 ||
        filters.maximumSalary > 2_000_000_000)
    ) {
      throw new BadRequestException(
        "Maximum salary is outside the supported range.",
      );
    }
    if (
      filters.minimumSalary !== undefined &&
      filters.maximumSalary !== undefined &&
      filters.maximumSalary < filters.minimumSalary
    ) {
      throw new BadRequestException(
        "Maximum salary cannot be lower than minimum salary.",
      );
    }
    if (
      filters.experience !== undefined &&
      !["early", "mid", "senior"].includes(filters.experience)
    ) {
      throw new BadRequestException("Choose a supported experience range.");
    }
    if (
      filters.sort !== undefined &&
      !["newest", "salary", "title"].includes(filters.sort)
    ) {
      throw new BadRequestException("Choose a supported job sort order.");
    }
    if (
      filters.salaryCurrency !== undefined &&
      !JOB_SALARY_CURRENCIES.some(
        (currency) => currency === filters.salaryCurrency,
      )
    ) {
      throw new BadRequestException("Choose a supported salary currency.");
    }
    if (
      filters.salaryPeriod !== undefined &&
      !JOB_SALARY_PERIODS.some((period) => period === filters.salaryPeriod)
    ) {
      throw new BadRequestException("Choose a supported salary period.");
    }
  }

  async syncSearchIndex(job: Job, manager?: EntityManager): Promise<void> {
    await this.search?.enqueueJob(job.id, manager);
    await this.invalidatePublicJobCache();
  }

  private async invalidatePublicJobCache(): Promise<void> {
    this.publicJobCacheGeneration += 1;
    this.publicCompanyCache = null;
    await this.cache?.deleteByPrefix("public-jobs:");
  }

  async findAllForAdministration(
    page = 1,
    limit = 25,
    filters: { query?: string; status?: string; company?: string } = {},
  ): Promise<{
    items: Array<Job & { expired: boolean }>;
    total: number;
    page: number;
    limit: number;
  }> {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(100, Math.max(1, limit));
    const query = filters.query?.trim();
    const company = filters.company?.trim();
    const supportedStatuses = [
      "active",
      "expired",
      "draft",
      "pending_review",
      "rejected",
      "paused",
      "closed",
    ];
    if (filters.status && !supportedStatuses.includes(filters.status)) {
      throw new BadRequestException("Choose a supported job status.");
    }
    if (query && query.length > 120) {
      throw new BadRequestException("Search must be 120 characters or fewer.");
    }
    if (company && company.length > 120) {
      throw new BadRequestException("Company search must be 120 characters or fewer.");
    }
    const today = currentJobDeadlineDate();
    const jobsQuery = this.jobsRepository
      .createQueryBuilder("job")
      .orderBy("job.createdAt", "DESC")
      .addOrderBy("job.id", "DESC")
      .skip((safePage - 1) * safeLimit)
      .take(safeLimit);
    if (query) {
      jobsQuery.andWhere(
        "(job.title ILIKE :query OR job.company ILIKE :query OR job.location ILIKE :query OR CAST(job.id AS text) = :jobId)",
        { query: `%${query}%`, jobId: query },
      );
    }
    if (company) {
      jobsQuery.andWhere("job.company ILIKE :company", {
        company: `%${company}%`,
      });
    }
    if (filters.status === "active") {
      jobsQuery.andWhere("job.isActive = true")
        .andWhere("(job.applicationDeadline IS NULL OR job.applicationDeadline >= :today)", { today });
    } else if (filters.status === "expired") {
      jobsQuery.andWhere("job.isActive = true")
        .andWhere("job.applicationDeadline < :today", { today });
    } else if (filters.status) {
      jobsQuery.andWhere("job.moderationStatus = :status", {
        status: filters.status,
      });
    }
    const [jobs, total] = await jobsQuery.getManyAndCount();
    return {
      items: jobs.map((job) => ({
        ...job,
        expired: Boolean(
          job.applicationDeadline && job.applicationDeadline < today,
        ),
      })),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async create(
    dto: CreateJobDto,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ): Promise<
    Job & { notificationDelivery?: { queued: number; failed: number } }
  > {
    const workplaceType = dto.workplaceType?.trim() || "onsite";
    const employmentType = dto.employmentType?.trim() || "full-time";
    await Promise.all([
      this.platformConfiguration.assertTaxonomyValue(
        "jobCategories",
        dto.category,
      ),
      this.platformConfiguration.assertTaxonomyValue(
        "industries",
        dto.industry,
      ),
      this.platformConfiguration.assertTaxonomyValue(
        "employmentTypes",
        employmentType,
      ),
      this.platformConfiguration.assertTaxonomyValue(
        "workplaceTypes",
        workplaceType,
      ),
    ]);
    this.assertDeadlineAllowsPublishing(dto.isActive, dto.applicationDeadline);
    if (dto.isActive) {
      const readinessError = jobPublicationError(dto);
      if (readinessError) throw new BadRequestException(readinessError);
    }
    const employerOrganizationId = await this.getEmployerOrganizationId(
      dto.employerUserId,
    );
    const salaryMin = dto.salaryMin ?? null;
    const salaryMax = dto.salaryMax ?? null;
    if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
      throw new BadRequestException(
        "Minimum salary cannot exceed maximum salary",
      );
    }
    const job = await this.jobsRepository.manager.transaction(
      async (manager) => {
        if (dto.isActive && employerOrganizationId !== null) {
          await this.assertOrganizationJobQuota(
            manager,
            employerOrganizationId,
          );
        }
        const saved = await manager.getRepository(Job).save(
          manager.getRepository(Job).create({
            ...dto,
            title: dto.title.trim(),
            company: dto.company.trim(),
            location: dto.location.trim(),
            category: dto.category?.trim() || null,
            industry: dto.industry?.trim() || null,
            skills: normalizeJobSkills(dto.skills),
            workplaceType,
            employmentType,
            salaryMin,
            salaryMax,
            salaryCurrency: dto.salaryCurrency ?? "INR",
            salaryPeriod: dto.salaryPeriod ?? "year",
            applicationDeadline: dto.applicationDeadline ?? null,
            numberOfOpenings: dto.numberOfOpenings ?? 1,
            experience: dto.experience?.trim() || null,
            description: dto.description?.trim() || null,
            isActive: dto.isActive ?? false,
            publishedAt: dto.isActive ? new Date() : null,
            moderationStatus: dto.isActive ? "approved" : "draft",
            moderationNote: null,
            organizationId: employerOrganizationId,
          }),
        );
        await this.search?.enqueueJob(saved.id, manager);
        if (saved.isActive)
          await this.enqueueJobAlertGeneration(saved.id, manager);
        return saved;
      },
    );
    await this.invalidatePublicJobCache();
    await this.auditService.record({
      actorUserId: actor.id,
      action: "job.created",
      targetType: "job",
      targetId: job.id,
      details: {
        title: job.title,
        isActive: job.isActive,
        employerUserId: job.employerUserId,
      },
      ipAddress,
    });
    if (!job.isActive) return job;
    const notificationDelivery = await this.processJobAlert(job.id);
    return Object.assign(job, { notificationDelivery });
  }

  async update(
    id: number,
    dto: UpdateJobDto,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ): Promise<
    (Job & { notificationDelivery?: { queued: number; failed: number } }) | null
  > {
    const job = await this.jobsRepository.findOneBy({ id });
    if (!job) {
      return null;
    }
    if (dto.workplaceType !== undefined && !dto.workplaceType.trim())
      throw new BadRequestException("Choose a workplace type.");
    if (dto.employmentType !== undefined && !dto.employmentType.trim())
      throw new BadRequestException("Choose an employment type.");
    await Promise.all([
      ...(dto.category !== undefined && dto.category !== job.category
        ? [
            this.platformConfiguration.assertTaxonomyValue(
              "jobCategories",
              dto.category,
            ),
          ]
        : []),
      ...(dto.industry !== undefined && dto.industry !== job.industry
        ? [
            this.platformConfiguration.assertTaxonomyValue(
              "industries",
              dto.industry,
            ),
          ]
        : []),
      ...(dto.employmentType !== undefined &&
      dto.employmentType !== job.employmentType
        ? [
            this.platformConfiguration.assertTaxonomyValue(
              "employmentTypes",
              dto.employmentType,
            ),
          ]
        : []),
      ...(dto.workplaceType !== undefined &&
      dto.workplaceType !== job.workplaceType
        ? [
            this.platformConfiguration.assertTaxonomyValue(
              "workplaceTypes",
              dto.workplaceType,
            ),
          ]
        : []),
    ]);
    const wasActive = job.isActive;
    const previousOrganizationId = job.organizationId;
    if (dto.employerUserId !== undefined) {
      job.organizationId = await this.getEmployerOrganizationId(
        dto.employerUserId,
      );
    }
    const nextDeadline =
      dto.applicationDeadline === undefined
        ? job.applicationDeadline
        : dto.applicationDeadline;
    this.assertDeadlineAllowsPublishing(dto.isActive, nextDeadline);
    if (
      (dto.isActive === true && !wasActive) ||
      (wasActive &&
        (dto.title !== undefined ||
          dto.location !== undefined ||
          dto.description !== undefined))
    ) {
      const readinessError = jobPublicationError({
        title: dto.title ?? job.title,
        location: dto.location ?? job.location,
        description: dto.description ?? job.description,
      });
      if (readinessError) throw new BadRequestException(readinessError);
    }
    const salaryMin =
      dto.salaryMin === undefined ? job.salaryMin : dto.salaryMin;
    const salaryMax =
      dto.salaryMax === undefined ? job.salaryMax : dto.salaryMax;
    if (salaryMin !== null && salaryMax !== null && salaryMin > salaryMax) {
      throw new BadRequestException(
        "Minimum salary cannot exceed maximum salary",
      );
    }

    Object.assign(job, dto);
    if (dto.isActive === true && !wasActive) {
      job.publishedAt = new Date();
    }
    if (dto.skills !== undefined) {
      job.skills = normalizeJobSkills(dto.skills);
    }
    if (dto.isActive !== undefined)
      job.moderationStatus = dto.isActive ? "approved" : "closed";
    if (dto.title !== undefined) job.title = dto.title.trim();
    if (dto.company !== undefined) job.company = dto.company.trim();
    if (dto.location !== undefined) job.location = dto.location.trim();
    if (dto.category !== undefined) job.category = dto.category?.trim() || null;
    if (dto.industry !== undefined) job.industry = dto.industry?.trim() || null;
    if (dto.experience !== undefined)
      job.experience = dto.experience?.trim() || null;
    if (dto.description !== undefined)
      job.description = dto.description?.trim() || null;
    const saved = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const activatesInOrganization =
          job.isActive &&
          (!wasActive || job.organizationId !== previousOrganizationId);
        if (activatesInOrganization && job.organizationId != null) {
          await this.assertOrganizationJobQuota(manager, job.organizationId);
        }
        const updated = await manager.getRepository(Job).save(job);
        await this.search?.enqueueJob(updated.id, manager);
        if (dto.isActive === true && !wasActive)
          await this.enqueueJobAlertGeneration(updated.id, manager);
        return updated;
      },
    );
    await this.invalidatePublicJobCache();
    await this.auditService.record({
      actorUserId: actor.id,
      action: "job.updated",
      targetType: "job",
      targetId: saved.id,
      details: {
        title: saved.title,
        isActive: saved.isActive,
        employerUserId: saved.employerUserId,
      },
      ipAddress,
    });
    if (dto.isActive !== true || wasActive) return saved;
    const notificationDelivery = await this.processJobAlert(saved.id);
    return Object.assign(saved, { notificationDelivery });
  }

  async archive(
    id: number,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ): Promise<Job | null> {
    const job = await this.jobsRepository.findOneBy({ id });
    if (!job) {
      return null;
    }
    job.isActive = false;
    job.moderationStatus = "closed";
    const archived = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const updated = await manager.getRepository(Job).save(job);
        await this.search?.enqueueJob(updated.id, manager);
        return updated;
      },
    );
    await this.invalidatePublicJobCache();
    await this.auditService.record({
      actorUserId: actor.id,
      action: "job.archived",
      targetType: "job",
      targetId: archived.id,
      details: { title: archived.title },
      ipAddress,
    });
    return archived;
  }

  async moderate(
    id: number,
    status: "approved" | "rejected" | "paused",
    reason: string,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    const { saved, wasActive, previousStatus, requiresPostingPurchase } =
      await this.jobsRepository.manager.transaction(async (manager) => {
        const jobs = manager.getRepository(Job);
        const observedJob = await jobs.findOneBy({ id });
        if (!observedJob)
          throw new NotFoundException(`Job ${id} was not found`);
        let requiresPostingPurchase = false;
        if (
          status === "approved" &&
          observedJob.organizationId != null &&
          !observedJob.isActive
        ) {
          requiresPostingPurchase = !(await this.hasOrganizationJobQuota(
            manager,
            observedJob.organizationId,
            id,
          ));
        }
        const job = await jobs.findOne({
          where: { id },
          lock: { mode: "pessimistic_write" },
        });
        if (!job) throw new NotFoundException(`Job ${id} was not found`);
        if (job.organizationId !== observedJob.organizationId) {
          throw new ConflictException(
            "The job’s company changed during moderation. Reload and try again.",
          );
        }
        const previousStatus = job.moderationStatus;
        const wasActive = job.isActive;
        job.moderationStatus = status;
        job.moderationNote = reason.trim();
        job.isActive = status === "approved" && !requiresPostingPurchase;
        if (job.isActive && !wasActive) {
          job.publishedAt = new Date();
        }
        if (job.isActive) {
          const readinessError = jobPublicationError(job);
          if (readinessError) throw new BadRequestException(readinessError);
          this.assertDeadlineAllowsPublishing(
            job.isActive,
            job.applicationDeadline,
          );
        }
        const updated = await jobs.save(job);
        await this.search?.enqueueJob(updated.id, manager);
        if (updated.isActive && !wasActive)
          await this.enqueueJobAlertGeneration(updated.id, manager);
        return {
          saved: updated,
          wasActive,
          previousStatus,
          requiresPostingPurchase,
        };
      });
    await this.invalidatePublicJobCache();
    await this.auditService.record({
      actorUserId: actor.id,
      action: `job.moderation_${status}`,
      targetType: "job",
      targetId: saved.id,
      details: {
        previousStatus,
        status,
        reason: saved.moderationNote,
        requiresPostingPurchase,
      },
      ipAddress,
    });
    const notificationDelivery =
      saved.isActive && !wasActive
        ? await this.processJobAlert(saved.id)
        : undefined;
    return { ...saved, notificationDelivery, requiresPostingPurchase };
  }

  async permanentlyDelete(
    id: number,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ): Promise<{ success: true }> {
    const deletedJob = await this.jobsRepository.manager.transaction(
      async (manager) => {
        const jobs = manager.getRepository(Job);
        const job = await jobs.findOne({
          where: { id },
          lock: { mode: "pessimistic_write" },
        });
        if (!job) {
          throw new NotFoundException(`Job ${id} was not found`);
        }
        const [applications, savedJobs, reports] = await Promise.all([
          manager.getRepository(CandidateApplication).countBy({ jobId: id }),
          manager.getRepository(CandidateSavedJob).countBy({ jobId: id }),
          manager.getRepository(Report).countBy({
            targetType: ReportTargetType.JOB,
            targetId: id,
          }),
        ]);
        if (applications || savedJobs || reports) {
          throw new ConflictException(
            "This job has linked applications, saved-job records, or reports and cannot be permanently deleted. Archive it instead to preserve history.",
          );
        }
        const deletedJob = { title: job.title };
        const pendingDocuments = (await manager.query(
          `SELECT file_path AS path
           FROM candidate_application_documents
           WHERE job_id = $1 AND application_id IS NULL`,
          [id],
        )) as Array<{ path: string }>;
        await this.fileStorage?.enqueueCleanup(
          pendingDocuments.map(({ path }) => path),
          manager,
        );
        await this.auditService.record(
          {
            actorUserId: actor.id,
            action: "job.permanently_deleted",
            targetType: "job",
            targetId: id,
            details: deletedJob,
            ipAddress,
          },
          manager,
        );
        await jobs.delete(id);
        await this.search?.removeJob(id, manager);
        return deletedJob;
      },
    );
    await this.invalidatePublicJobCache();
    return { success: true };
  }

  findOne(id: number): Promise<Job | null> {
    return this.jobsRepository
      .createQueryBuilder("job")
      .where("job.id = :id", { id })
      .andWhere("job.isActive = :isActive", { isActive: true })
      .andWhere(
        "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
      )
      .getOne();
  }

  private async getEmployerOrganizationId(
    employerUserId: number | null | undefined,
  ): Promise<number | null> {
    if (employerUserId == null) return null;
    const employer = await this.usersRepository.findOneBy({
      id: employerUserId,
      role: UserRole.EMPLOYER,
      isActive: true,
      employerApprovalStatus: EmployerApprovalStatus.APPROVED,
    });
    if (!employer) {
      throw new BadRequestException(
        "Assigned job owner must be an active employer account.",
      );
    }

    const ownerMembership = await this.organizationMembers.findOne({
      where: {
        userId: employer.id,
        role: OrganizationMemberRole.OWNER,
        status: "active",
      },
      order: { createdAt: "ASC" },
    });
    if (!ownerMembership) {
      throw new BadRequestException(
        "The employer account has no active company workspace.",
      );
    }
    return ownerMembership.organizationId;
  }

  private assertDeadlineAllowsPublishing(
    isActive: boolean | undefined,
    applicationDeadline: string | null | undefined,
  ): void {
    if (
      isActive === true &&
      applicationDeadline &&
      applicationDeadline < currentJobDeadlineDate()
    ) {
      throw new BadRequestException(
        "A job with a past application deadline cannot be published.",
      );
    }
  }

  private async assertOrganizationJobQuota(
    manager: EntityManager,
    organizationId: number,
    excludedJobId?: number,
  ) {
    const organizations = manager.getRepository(EmployerOrganization);
    const organization = await organizations.findOne({
      where: { id: organizationId },
      lock: { mode: "pessimistic_write" },
    });
    if (!organization) {
      throw new ConflictException(
        "The company workspace no longer exists; job activation was cancelled.",
      );
    }

    const limits = await employerPlanLimits(
      organization,
      this.razorpayConfiguration,
    );
    const jobs = manager.getRepository(Job);
    const activeQuery = jobs
      .createQueryBuilder("job")
      .where("job.organizationId = :organizationId", { organizationId })
      .andWhere("job.isActive = true");
    if (excludedJobId !== undefined) {
      activeQuery.andWhere("job.id != :excludedJobId", { excludedJobId });
    }
    const activeJobs = await activeQuery.getCount();
    if (activeJobs >= limits.activeJobs) {
      throw new ConflictException(
        `This company’s plan allows ${limits.activeJobs} active job(s). Close a job or upgrade the plan before activating this listing.`,
      );
    }
  }

  private async hasOrganizationJobQuota(
    manager: EntityManager,
    organizationId: number,
    excludedJobId?: number,
  ) {
    const organization = await manager
      .getRepository(EmployerOrganization)
      .findOne({
        where: { id: organizationId },
        lock: { mode: "pessimistic_write" },
      });
    if (!organization)
      throw new ConflictException(
        "The company workspace no longer exists; job activation was cancelled.",
      );
    const limits = await employerPlanLimits(
      organization,
      this.razorpayConfiguration,
    );
    const counts = (await manager.query(
      `SELECT COUNT(*)::int AS active
       FROM jobs
       WHERE organization_id = $1 AND is_active = true
         AND ($2::int IS NULL OR id <> $2)`,
      [organizationId, excludedJobId ?? null],
    )) as Array<{ active: number | string }>;
    return Number(counts[0]?.active ?? 0) < limits.activeJobs;
  }

  async enqueueJobAlertGeneration(
    jobId: number,
    manager: EntityManager,
    restartCompleted = false,
  ) {
    await manager.query(
      `INSERT INTO job_alert_generation_outbox (job_id)
       VALUES ($1)
       ON CONFLICT (job_id) DO UPDATE
       SET status = 'queued', attempts = 0, next_attempt_at = now(),
           locked_at = NULL, last_error = NULL, updated_at = now()
       WHERE $2::boolean AND job_alert_generation_outbox.status IN ('completed', 'failed')`,
      [jobId, restartCompleted],
    );
  }

  async processPendingJobAlerts(limit = 10) {
    if (this.processingJobAlerts) return 0;
    this.processingJobAlerts = true;
    try {
      const due = (await this.jobsRepository.manager.transaction((manager) =>
        manager.query(
          `SELECT job_id AS "jobId"
           FROM job_alert_generation_outbox
           WHERE status = 'queued' AND next_attempt_at <= now()
           ORDER BY next_attempt_at, job_id
           LIMIT $1`,
          [Math.min(50, Math.max(1, limit))],
        ),
      )) as Array<{ jobId: number }>;
      for (const item of due) await this.processJobAlert(item.jobId);
      return due.length;
    } finally {
      this.processingJobAlerts = false;
    }
  }

  async jobAlertOperationalStatus() {
    const [rows, failed] = await Promise.all([
      this.jobsRepository.manager.query(`
        SELECT status, COUNT(*)::int AS count,
               COUNT(*) FILTER (
                 WHERE status = 'queued' AND next_attempt_at <= now()
               )::int AS due,
               MIN(created_at) FILTER (WHERE status = 'queued') AS "oldestQueuedAt"
        FROM job_alert_generation_outbox
        GROUP BY status
      `) as Promise<
        Array<{
          status: string;
          count: number | string;
          due: number | string;
          oldestQueuedAt: Date | null;
        }>
      >,
      this.jobsRepository.manager.query(`
        SELECT outbox.job_id AS "jobId", job.title,
               outbox.attempts, outbox.last_error AS "lastError",
               outbox.updated_at AS "updatedAt"
        FROM job_alert_generation_outbox outbox
        INNER JOIN jobs job ON job.id = outbox.job_id
        WHERE outbox.status = 'failed'
        ORDER BY outbox.updated_at DESC
        LIMIT 50
      `) as Promise<
        Array<{
          jobId: number;
          title: string;
          attempts: number;
          lastError: string | null;
          updatedAt: Date;
        }>
      >,
    ]);
    return {
      counts: Object.fromEntries(
        rows.map(({ status, count }) => [status, Number(count)]),
      ),
      due: rows.reduce((total, row) => total + Number(row.due), 0),
      oldestQueuedAt:
        rows.find((row) => row.oldestQueuedAt)?.oldestQueuedAt?.toISOString() ??
        null,
      failed,
    };
  }

  async retryFailedJobAlert(jobId: number) {
    const result = (await this.jobsRepository.manager.query(
      `UPDATE job_alert_generation_outbox
       SET status = 'queued', attempts = 0, next_attempt_at = now(),
           locked_at = NULL, last_error = NULL, updated_at = now()
       WHERE job_id = $1 AND status = 'failed'
       RETURNING job_id AS "jobId"`,
      [jobId],
    )) as Array<{ jobId: number }>;
    return result.length > 0;
  }

  async processJobAlert(jobId: number) {
    const claimed = (await this.jobsRepository.manager.transaction((manager) =>
      manager.query(
        `UPDATE job_alert_generation_outbox
         SET status = 'processing', attempts = attempts + 1,
             locked_at = now(), updated_at = now()
         WHERE job_id = $1 AND status = 'queued'
           AND next_attempt_at <= now()
         RETURNING attempts`,
        [jobId],
      ),
    )) as Array<{ attempts: number }>;
    if (!claimed.length) return { queued: 0, failed: 0 };
    const attempts = Number(claimed[0].attempts);
    try {
      const job = await this.jobsRepository.findOneBy({
        id: jobId,
        isActive: true,
      });
      if (!job) {
        await this.jobsRepository.manager.query(
          `UPDATE job_alert_generation_outbox
           SET status = 'completed', locked_at = NULL, last_error = NULL,
               updated_at = now()
           WHERE job_id = $1 AND status = 'processing'`,
          [jobId],
        );
        return { queued: 0, failed: 0 };
      }
      const result = await this.notifyMatchingCandidates(job);
      const failed = result.failed > 0;
      const delaySeconds = Math.min(21_600, 60 * 2 ** (attempts - 1));
      await this.jobsRepository.manager.query(
        `UPDATE job_alert_generation_outbox
         SET status = $2, locked_at = NULL,
             next_attempt_at = CASE WHEN $2 = 'queued'
               THEN now() + ($3 * INTERVAL '1 second')
               ELSE next_attempt_at END,
             last_error = $4, updated_at = now()
         WHERE job_id = $1 AND status = 'processing'`,
        [
          jobId,
          failed && attempts < 5 ? "queued" : failed ? "failed" : "completed",
          delaySeconds,
          failed ? "One or more matching alerts could not be generated." : null,
        ],
      );
      return result;
    } catch (error) {
      const lastError =
        error instanceof Error ? error.message.slice(0, 1000) : "Unknown error";
      await this.jobsRepository.manager.query(
        `UPDATE job_alert_generation_outbox
         SET status = $2, locked_at = NULL,
             next_attempt_at = CASE WHEN $2 = 'queued'
               THEN now() + ($3 * INTERVAL '1 second')
               ELSE next_attempt_at END,
             last_error = $4, updated_at = now()
         WHERE job_id = $1 AND status = 'processing'`,
        [
          jobId,
          attempts < 5 ? "queued" : "failed",
          Math.min(21_600, 60 * 2 ** (attempts - 1)),
          lastError,
        ],
      );
      throw error;
    }
  }

  async notifyMatchingCandidates(job: Job) {
    try {
      const emailPlacementRows = (await this.jobsRepository.manager.query(
        `SELECT id AS "placementId"
         FROM featured_job_placements
         WHERE job_id = $1 AND placement_type = 'email'
           AND status IN ('scheduled', 'active')
           AND starts_at <= now() AND ends_at > now()
         ORDER BY starts_at DESC, id DESC
         LIMIT 1`,
        [job.id],
      )) as Array<{ placementId: number }>;
      const featuredPlacementId = emailPlacementRows[0]?.placementId;
      const emailFeatured = featuredPlacementId !== undefined;
      const profiles = await this.profilesRepository.findBy({
        jobAlertEmails: true,
      });
      const matchingProfiles = profiles.filter((profile) => {
        const roleTitles = [
          ...(profile.desiredJobTitles ?? []),
          ...(profile.experience ?? []).map((entry) => entry.title),
        ];
        const roleMatches = roleTitles.some((title) =>
          matchesRoleTitle(title, job.title),
        );
        const skillGap = analyzeSkillGap(
          this.parseProfileSkillsForAlert(profile),
          job.skills ?? [],
          job.preferredSkills ?? [],
        );
        const careerEvidenceMatches = matchesCareerEvidence(
          profile,
          `${job.title} ${job.description || ""}`,
        );
        const profileRelevanceMatches =
          roleMatches ||
          skillGap.matchedSkills.length > 0 ||
          skillGap.matchedPreferredSkills.length > 0 ||
          careerEvidenceMatches;
        const workplaceMatches =
          !(profile.workplaceTypes ?? []).length ||
          profile.workplaceTypes.includes(job.workplaceType);
        const employmentMatches =
          !(profile.employmentTypes ?? []).length ||
          profile.employmentTypes.includes(job.employmentType);
        const hasLocationPreference =
          Boolean(profile.preferredLocations?.length) ||
          Boolean(profile.location?.trim());
        const locationMatches =
          !hasLocationPreference ||
          matchesCandidateLocation(
            job.location,
            job.workplaceType,
            profile.preferredLocations ?? [],
            profile.location ?? "",
          );
        const salaryMatches =
          matchSalaryPreference(job, profile.salaryPreferences) !==
          "incompatible";
        return (
          profileRelevanceMatches &&
          workplaceMatches &&
          employmentMatches &&
          locationMatches &&
          salaryMatches
        );
      });
      let savedSearches: Awaited<
        ReturnType<CandidateSavedSearchesService["matchingForJob"]>
      > = [];
      let savedSearchFailure = 0;
      try {
        savedSearches = await this.savedSearchesService.matchingForJob(job);
      } catch (error) {
        savedSearchFailure = 1;
        this.logger.error(
          `Saved-search alerts could not be matched for job ${job.id}: ${
            error instanceof Error ? error.message : "unknown matching error"
          }`,
        );
      }

      const userIds = [
        ...new Set([
          ...matchingProfiles.map((profile) => profile.userId),
          ...savedSearches.map((search) => search.userId),
        ]),
      ];
      if (!userIds.length) return { queued: 0, failed: savedSearchFailure };
      const recipients = await this.usersRepository.findBy(
        userIds.map((id) => ({ id, isActive: true })),
      );
      const matchingSearches = new Map<number, string[]>();
      savedSearches.forEach((search) => {
        const names = matchingSearches.get(search.userId) ?? [];
        names.push(search.name);
        matchingSearches.set(search.userId, names);
      });
      const appUrl = process.env.PUBLIC_APP_URL?.trim();
      const jobUrl = appUrl
        ? `${appUrl.replace(/\/+$/, "")}/#job/${encodeURIComponent(job.id)}`
        : null;
      let queued = 0;
      let failed = savedSearchFailure;
      for (let offset = 0; offset < recipients.length; offset += 50) {
        const batch = recipients.slice(offset, offset + 50);
        const results = await Promise.allSettled(
          batch.map((recipient) =>
            this.emailDelivery.sendNotification(
              recipient.email,
              `${emailFeatured ? "Featured job" : "New job"} matching your preferences: ${job.title}`,
              `${emailFeatured ? "Featured opportunity: " : ""}${job.title} at ${job.company} in ${job.location} matches your saved job preferences${matchingSearches.has(recipient.id) ? ` (${matchingSearches.get(recipient.id)?.join(", ")})` : ""}.${jobUrl ? ` View this listing: ${jobUrl}` : ""}`,
              featuredPlacementId
                ? `featured-placement:${featuredPlacementId}:${recipient.id}`
                : `job-alert:${job.id}:${recipient.id}:${job.createdAt.toISOString()}`,
              "job_alert",
              {
                jobTitle: job.title,
                company: job.company,
                location: job.location,
                savedSearchNames: matchingSearches.has(recipient.id)
                  ? ` (${matchingSearches.get(recipient.id)?.join(", ")})`
                  : "",
                jobUrl: jobUrl ? ` View this listing: ${jobUrl}` : "",
              },
              { userId: recipient.id, category: "job_alert" },
            ),
          ),
        );
        queued += results.filter(
          (result) => result.status === "fulfilled",
        ).length;
        failed += results.filter(
          (result) => result.status === "rejected",
        ).length;
      }
      if (failed) {
        this.logger.error(
          `${failed} job alert email(s) could not be queued for job ${job.id}.`,
        );
      }
      return { queued, failed };
    } catch (error) {
      this.logger.error(
        `Job alerts could not be processed for job ${job.id}: ${
          error instanceof Error ? error.message : "unknown notification error"
        }`,
      );
      return { queued: 0, failed: 1 };
    }
  }

  private parseProfileSkillsForAlert(profile: CandidateProfile): string[] {
    try {
      const parsed: unknown = JSON.parse(profile.skills || "[]");
      if (
        Array.isArray(parsed) &&
        parsed.every((skill) => typeof skill === "string")
      ) {
        return parsed;
      }
      this.logger.error(
        `Candidate ${profile.userId} has skills in an invalid format; skill-based alerts were skipped.`,
      );
    } catch (error) {
      this.logger.error(
        `Candidate ${profile.userId} skills could not be parsed; skill-based alerts were skipped: ${
          error instanceof Error ? error.message : "unknown parse error"
        }`,
      );
    }
    return [];
  }
}
