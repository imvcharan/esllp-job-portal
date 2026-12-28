import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, QueryFailedError, Repository } from "typeorm";
import { AuditService } from "../audit/audit.service";
import { AuthenticatedUser } from "../auth/auth.types";
import { UserNotification } from "../employers/user-notification.entity";
import { CandidateApplication } from "./candidate-application.entity";
import { CandidateApplicationStatus } from "./candidate-application-status.entity";
import { CandidateApplicationOffer } from "./candidate-application-offer.entity";
import { CandidateApplicationMessage } from "./candidate-application-message.entity";
import {
  CandidateDeletionRequest,
  CandidateDeletionRequestStatus,
} from "./candidate-deletion-request.entity";
import { CandidateProfile } from "./candidate-profile.entity";
import { CandidateSavedJob } from "./candidate-saved-job.entity";
import { CandidateSavedSearch } from "./candidate-saved-search.entity";
import { CandidateResumeVersion } from "./candidate-resume-version.entity";
import { CandidatePremiumOrder } from "./candidate-premium-order.entity";
import { CandidateApplicationDocument } from "./candidate-application-document.entity";
import { CandidateQuickApplyPreference } from "./candidate-quick-apply-preference.entity";
import { CandidateFileStorageService } from "./candidate-file-storage.service";
import { CreateCandidateDeletionRequestDto } from "./dto/create-candidate-deletion-request.dto";
import { UpdateCandidateDeletionRequestDto } from "./dto/update-candidate-deletion-request.dto";
import { User, UserRole } from "./user.entity";

interface CandidateSupportCaseExport {
  id: number;
  subject: string;
  category: string;
  status: string;
  priority: string;
  createdAt: Date;
  updatedAt: Date;
}

interface CandidateSupportMessageExport {
  caseId: number;
  senderUserId: number | null;
  senderName: string | null;
  body: string;
  createdAt: Date;
}

const MAX_EXPORT_ROWS_PER_SECTION = 1_000;
const MAX_PRIVATE_FILE_EXPORT_BYTES = 32 * 1024 * 1024;

@Injectable()
export class CandidateAccountService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(CandidateProfile)
    private readonly profilesRepository: Repository<CandidateProfile>,
    @InjectRepository(CandidateApplication)
    private readonly applicationsRepository: Repository<CandidateApplication>,
    @InjectRepository(CandidateApplicationStatus)
    private readonly applicationStatusesRepository: Repository<CandidateApplicationStatus>,
    @InjectRepository(CandidateApplicationOffer)
    private readonly offersRepository: Repository<CandidateApplicationOffer>,
    @InjectRepository(CandidateApplicationMessage)
    private readonly messagesRepository: Repository<CandidateApplicationMessage>,
    @InjectRepository(CandidateSavedJob)
    private readonly savedJobsRepository: Repository<CandidateSavedJob>,
    @InjectRepository(CandidateSavedSearch)
    private readonly savedSearchesRepository: Repository<CandidateSavedSearch>,
    @InjectRepository(UserNotification)
    private readonly notificationsRepository: Repository<UserNotification>,
    @InjectRepository(CandidateDeletionRequest)
    private readonly deletionRequestsRepository: Repository<CandidateDeletionRequest>,
    @InjectRepository(CandidateResumeVersion)
    private readonly resumeVersionsRepository: Repository<CandidateResumeVersion>,
    @InjectRepository(CandidatePremiumOrder)
    private readonly premiumOrdersRepository: Repository<CandidatePremiumOrder>,
    @InjectRepository(CandidateApplicationDocument)
    private readonly applicationDocumentsRepository: Repository<CandidateApplicationDocument>,
    @InjectRepository(CandidateQuickApplyPreference)
    private readonly quickApplyPreferencesRepository: Repository<CandidateQuickApplyPreference>,
    private readonly fileStorage: CandidateFileStorageService,
    private readonly auditService: AuditService,
  ) {}

  async exportCandidateData(user: AuthenticatedUser) {
    const account = await this.usersRepository.findOne({
      where: { id: user.id, role: UserRole.CANDIDATE },
      select: {
        id: true,
        email: true,
        displayName: true,
        username: true,
        phoneE164: true,
        phoneVerified: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!account)
      throw new NotFoundException("Candidate account was not found.");

    const [
      profile,
      applications,
      savedJobs,
      savedSearches,
      notifications,
      deletionRequests,
      resumeVersions,
      premiumOrders,
      applicationDocuments,
      quickApplyPreferences,
      supportCases,
      supportMessages,
      submittedReports,
      recommendationFeedback,
    ] = await Promise.all([
      this.profilesRepository.findOneBy({ userId: user.id }),
      this.applicationsRepository.find({
        where: { userId: user.id },
        relations: { job: true },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.savedJobsRepository.find({
        where: { userId: user.id },
        relations: { job: true },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.savedSearchesRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.notificationsRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.deletionRequestsRepository.find({
        where: { requesterUserId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.resumeVersionsRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.premiumOrdersRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.applicationDocumentsRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.quickApplyPreferencesRepository.find({
        where: { userId: user.id },
        order: { createdAt: "ASC" },
        take: MAX_EXPORT_ROWS_PER_SECTION + 1,
      }),
      this.usersRepository.manager.query(
        `SELECT id, subject, category, status, priority, created_at AS "createdAt",
                updated_at AS "updatedAt"
         FROM support_cases
         WHERE requester_user_id = $1
         ORDER BY created_at ASC, id ASC
         LIMIT $2`,
        [user.id, MAX_EXPORT_ROWS_PER_SECTION + 1],
      ) as Promise<CandidateSupportCaseExport[]>,
      this.usersRepository.manager.query(
        `SELECT message.case_id AS "caseId", message.sender_user_id AS "senderUserId",
                sender.display_name AS "senderName", message.body,
                message.created_at AS "createdAt"
         FROM support_case_messages message
         JOIN support_cases support ON support.id = message.case_id
         LEFT JOIN users sender ON sender.id = message.sender_user_id
         WHERE support.requester_user_id = $1 AND message.is_internal = false
         ORDER BY message.created_at ASC, message.id ASC
         LIMIT $2`,
        [user.id, MAX_EXPORT_ROWS_PER_SECTION + 1],
      ) as Promise<CandidateSupportMessageExport[]>,
      this.usersRepository.manager.query(
        `SELECT id, target_type AS "targetType", target_id AS "targetId",
                reason, details, status, reporter_message AS "reporterMessage",
                resolution_note AS "resolutionNote",
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM reports
         WHERE reporter_user_id = $1
         ORDER BY created_at ASC, id ASC
         LIMIT $2`,
        [user.id, MAX_EXPORT_ROWS_PER_SECTION + 1],
      ),
      this.usersRepository.manager.query(
        `SELECT job_id AS "jobId", helpful, algorithm,
                created_at AS "createdAt", updated_at AS "updatedAt"
         FROM candidate_recommendation_feedback
         WHERE candidate_user_id = $1
         ORDER BY created_at ASC, id ASC
         LIMIT $2`,
        [user.id, MAX_EXPORT_ROWS_PER_SECTION + 1],
      ),
    ]);
    const boundedSections = [
      ["applications", applications],
      ["saved jobs", savedJobs],
      ["saved searches", savedSearches],
      ["notifications", notifications],
      ["deletion requests", deletionRequests],
      ["resume versions", resumeVersions],
      ["premium orders", premiumOrders],
      ["application documents", applicationDocuments],
      ["quick-apply preferences", quickApplyPreferences],
      ["support cases", supportCases],
      ["support messages", supportMessages],
      ["submitted reports", submittedReports],
      ["recommendation feedback", recommendationFeedback],
    ] as const;
    for (const [section, rows] of boundedSections) {
      if (rows.length > MAX_EXPORT_ROWS_PER_SECTION)
        throw new PayloadTooLargeException(
          `The ${section} section exceeds the ${MAX_EXPORT_ROWS_PER_SECTION}-record export limit. Contact support for a split export.`,
        );
    }
    const applicationIds = applications.map(({ id }) => id);
    const history = applicationIds.length
      ? await this.applicationStatusesRepository.find({
          where: { applicationId: In(applicationIds) },
          order: { createdAt: "ASC" },
          take: MAX_EXPORT_ROWS_PER_SECTION + 1,
        })
      : [];
    const historyByApplication = new Map<
      number,
      CandidateApplicationStatus[]
    >();
    for (const entry of history) {
      const entries = historyByApplication.get(entry.applicationId) ?? [];
      entries.push(entry);
      historyByApplication.set(entry.applicationId, entries);
    }
    const [offers, messages] = applicationIds.length
      ? await Promise.all([
          this.offersRepository.find({
            where: { applicationId: In(applicationIds) },
          }),
          this.messagesRepository.find({
            where: { applicationId: In(applicationIds) },
            relations: { sender: true },
            order: { createdAt: "ASC", id: "ASC" },
            take: MAX_EXPORT_ROWS_PER_SECTION + 1,
          }),
        ])
      : [[], []];
    if (
      history.length > MAX_EXPORT_ROWS_PER_SECTION ||
      offers.length > MAX_EXPORT_ROWS_PER_SECTION ||
      messages.length > MAX_EXPORT_ROWS_PER_SECTION
    )
      throw new PayloadTooLargeException(
        `Application history exceeds the ${MAX_EXPORT_ROWS_PER_SECTION}-record export limit. Contact support for a split export.`,
      );
    const offerByApplication = new Map(
      offers.map((offer) => [offer.applicationId, offer]),
    );
    const exportFiles = new Map<
      string,
      { fileId: string; path: string; fileName: string; uses: string[] }
    >();
    const addExportFile = (
      path: string | null,
      fileName: string,
      use: string,
    ) => {
      if (!path) return null;
      const existing = exportFiles.get(path);
      if (existing) {
        existing.uses.push(use);
        return existing.fileId;
      }
      const fileId = `file-${exportFiles.size + 1}`;
      exportFiles.set(path, { fileId, path, fileName, uses: [use] });
      return fileId;
    };
    const profilePhotoFileId = addExportFile(
      profile?.photoPath ?? null,
      "profile-photo",
      "profile.photo",
    );
    const profileResumeFileId = addExportFile(
      profile?.resumePath ?? null,
      profile?.resumeFileName || "resume",
      "profile.resume",
    );
    const applicationResumeFileIds = new Map<number, string | null>();
    for (const application of applications) {
      applicationResumeFileIds.set(
        application.id,
        addExportFile(
          application.resumePath,
          application.resumeFileName || "application-resume",
          `application.${application.id}.resume`,
        ),
      );
    }
    const resumeVersionFileIds = new Map<number, string | null>();
    for (const version of resumeVersions) {
      resumeVersionFileIds.set(
        version.id,
        addExportFile(
          version.storagePath,
          version.fileName,
          `resume-version.${version.id}`,
        ),
      );
    }
    const applicationDocumentFileIds = new Map<number, string | null>();
    for (const document of applicationDocuments) {
      applicationDocumentFileIds.set(
        document.id,
        addExportFile(
          document.filePath,
          document.fileName,
          `application-document.${document.id}`,
        ),
      );
    }
    const privateFiles = [];
    let exportedFileBytes = 0;
    for (const file of exportFiles.values()) {
      const content = await this.fileStorage.downloadForExport(file.path);
      exportedFileBytes += content.data.byteLength;
      if (exportedFileBytes > MAX_PRIVATE_FILE_EXPORT_BYTES) {
        throw new PayloadTooLargeException(
          "Private files in this account exceed the 32 MB export limit. Remove older resume versions or contact support for a split export.",
        );
      }
      privateFiles.push({
        fileId: file.fileId,
        fileName: file.fileName,
        contentType: content.contentType,
        encoding: "base64",
        data: content.data.toString("base64"),
        uses: file.uses,
      });
    }

    return {
      exportedAt: new Date().toISOString(),
      account,
      profile: profile
        ? {
            headline: profile.headline,
            location: profile.location,
            preferredLocations: profile.preferredLocations,
            phone: profile.phone,
            summary: profile.summary,
            skills: profile.skills,
            desiredJobTitles: profile.desiredJobTitles,
            employmentTypes: profile.employmentTypes,
            workplaceTypes: profile.workplaceTypes,
            experience: profile.experience,
            education: profile.education,
            certifications: profile.certifications,
            salaryPreferences: profile.salaryPreferences,
            profileVisibility: profile.profileVisibility,
            publicProfileEnabled: profile.publicProfileEnabled,
            allowRecruiterContact: profile.allowRecruiterContact,
            allowRecruiterResumeAccess: profile.allowRecruiterResumeAccess,
            premiumBoostUntil: profile.premiumBoostUntil,
            resumeBuilder: profile.resumeBuilder,
            links: profile.links,
            hasPhoto: Boolean(profile.photoPath),
            photoFileId: profilePhotoFileId,
            hasResume: Boolean(profile.resumePath),
            resumeFileId: profileResumeFileId,
            resumeFileName: profile.resumeFileName,
            shareProfileOnApplication: profile.shareProfileOnApplication,
            applicationEmailUpdates: profile.applicationEmailUpdates,
            jobAlertEmails: profile.jobAlertEmails,
            whatsappInterviewReminders: profile.whatsappInterviewReminders,
            whatsappInterviewRemindersConsentedAt:
              profile.whatsappInterviewRemindersConsentedAt,
            updatedAt: profile.updatedAt,
          }
        : null,
      applications: applications.map((application) => {
        const offer = offerByApplication.get(application.id) ?? null;
        const offerExpired =
          application.status === "offer" &&
          (offer?.status === "expired" ||
            (offer?.status === "pending" &&
              offer.expiresAt.getTime() <= Date.now()));
        return {
          id: application.id,
          status: offerExpired ? "offer_expired" : application.status,
          coverLetter: application.coverLetter,
          applicationAnswers: application.applicationAnswers ?? [],
          profileShared: application.profileShared,
          profileSnapshot: application.profileSnapshot,
          hasResume: Boolean(application.resumePath),
          resumeFileId: applicationResumeFileIds.get(application.id) ?? null,
          resumeFileName: application.resumeFileName,
          withdrawnAt: application.withdrawnAt,
          withdrawalRequestedAt: application.withdrawalRequestedAt,
          createdAt: application.createdAt,
          updatedAt: application.updatedAt,
          job: {
            id: application.job.id,
            title: application.job.title,
            company: application.job.company,
            location: application.job.location,
          },
          statusHistory: historyByApplication.get(application.id) ?? [],
          offer: offer
            ? {
                ...offer,
                status:
                  offer.status === "pending" &&
                  offer.expiresAt.getTime() <= Date.now()
                    ? "expired"
                    : offer.status,
              }
            : null,
          messages: messages
            .filter((message) => message.applicationId === application.id)
            .map((message) => ({
              message: message.message,
              senderName: message.sender.displayName,
              createdAt: message.createdAt,
            })),
        };
      }),
      savedJobs: savedJobs.map(({ job, createdAt }) => ({
        jobId: job.id,
        title: job.title,
        company: job.company,
        savedAt: createdAt,
      })),
      savedSearches,
      resumeVersions: resumeVersions.map(
        ({ id, fileName, mimeType, parsedText, createdAt }) => ({
          id,
          fileId: resumeVersionFileIds.get(id) ?? null,
          fileName,
          mimeType,
          parsedText,
          createdAt,
        }),
      ),
      applicationDocuments: applicationDocuments.map(
        ({
          id,
          jobId,
          applicationId,
          documentId,
          documentLabel,
          fileName,
          contentType,
          createdAt,
        }) => ({
          id,
          fileId: applicationDocumentFileIds.get(id) ?? null,
          jobId,
          applicationId,
          documentId,
          documentLabel,
          fileName,
          contentType,
          uploadedAt: createdAt,
        }),
      ),
      premiumServices: premiumOrders.map((order) => ({
        service: order.productName,
        description: order.productDescription,
        amountInr: order.amountPaise / 100,
        fulfillmentDays: order.fulfillmentDays,
        currency: order.currency,
        paymentStatus: order.paymentStatus,
        fulfillmentStatus: order.fulfillmentStatus,
        fulfillmentNote: order.fulfillmentNote,
        paidAt: order.paidAt,
        fulfilledAt: order.fulfilledAt,
        createdAt: order.createdAt,
      })),
      quickApplyPreferences: quickApplyPreferences.map((preference) => ({
        jobId: preference.jobId,
        includeResume: preference.includeResume,
        shareProfile: preference.shareProfile,
        consentedAt: preference.consentedAt,
        createdAt: preference.createdAt,
        updatedAt: preference.updatedAt,
      })),
      files: privateFiles,
      notifications,
      deletionRequests,
      supportCases: supportCases.map((supportCase) => ({
        ...supportCase,
        messages: supportMessages
          .filter((message) => message.caseId === supportCase.id)
          .map(({ caseId, ...message }) => message),
      })),
      submittedReports,
      recommendationFeedback,
    };
  }

  async getDeletionRequest(user: AuthenticatedUser) {
    return (
      (await this.deletionRequestsRepository.findOne({
        where: { requesterUserId: user.id },
        order: { createdAt: "DESC" },
      })) ?? null
    );
  }

  async requestDeletion(
    user: AuthenticatedUser,
    dto: CreateCandidateDeletionRequestDto,
  ) {
    let request: CandidateDeletionRequest;
    try {
      request = await this.deletionRequestsRepository.manager.transaction(
        async (manager) => {
          const requests = manager.getRepository(CandidateDeletionRequest);
          const existing = await requests.findOne({
            where: {
              requesterUserId: user.id,
              status: In([
                CandidateDeletionRequestStatus.OPEN,
                CandidateDeletionRequestStatus.REVIEWING,
                CandidateDeletionRequestStatus.SCHEDULED,
              ]),
            },
            order: { createdAt: "DESC" },
          });
          if (existing) return existing;
          const created = await requests.save(
            requests.create({
              requesterUserId: user.id,
              status: CandidateDeletionRequestStatus.OPEN,
              details: dto.details?.trim() || null,
              reviewNote: null,
              reviewedByUserId: null,
            }),
          );
          await this.auditService.record(
            {
              actorUserId: user.id,
              action: "candidate.deletion_requested",
              targetType: "candidate_deletion_request",
              targetId: created.id,
            },
            manager,
          );
          return created;
        },
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        typeof error.driverError === "object" &&
        error.driverError !== null &&
        "code" in error.driverError &&
        error.driverError.code === "23505"
      ) {
        const concurrentRequest = await this.getDeletionRequest(user);
        if (concurrentRequest) {
          return {
            id: concurrentRequest.id,
            status: concurrentRequest.status,
          };
        }
        throw new ConflictException(
          "An account deletion request already exists.",
        );
      }
      throw error;
    }
    return { id: request.id, status: request.status };
  }

  async cancelDeletionRequest(user: AuthenticatedUser) {
    const request = await this.deletionRequestsRepository.manager.transaction(
      async (manager) => {
        const request = await manager
          .getRepository(CandidateDeletionRequest)
          .createQueryBuilder("request")
          .where("request.requesterUserId = :userId", { userId: user.id })
          .andWhere("request.status IN (:...statuses)", {
            statuses: [
              CandidateDeletionRequestStatus.OPEN,
              CandidateDeletionRequestStatus.REVIEWING,
              CandidateDeletionRequestStatus.SCHEDULED,
            ],
          })
          .orderBy("request.createdAt", "DESC")
          .setLock("pessimistic_write")
          .getOne();
        if (!request)
          throw new NotFoundException(
            "There is no active deletion request to cancel.",
          );
        request.status = CandidateDeletionRequestStatus.CANCELLED;
        const saved = await manager
          .getRepository(CandidateDeletionRequest)
          .save(request);
        await this.auditService.record(
          {
            actorUserId: user.id,
            action: "candidate.deletion_request.cancelled",
            targetType: "candidate_deletion_request",
            targetId: saved.id,
          },
          manager,
        );
        return saved;
      },
    );
    return { id: request.id, status: request.status };
  }

  async listDeletionRequests(page = 1, limit = 25) {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(100, Math.max(1, limit));
    const [items, total] = await this.deletionRequestsRepository.findAndCount({
      order: { createdAt: "ASC", id: "ASC" },
      skip: (safePage - 1) * safeLimit,
      take: safeLimit,
    });
    const userIds = [
      ...new Set(
        items
          .map((item) => item.requesterUserId)
          .filter((id): id is number => id !== null),
      ),
    ];
    const users = userIds.length
      ? await this.usersRepository.find({
          select: { id: true, displayName: true, email: true },
          where: userIds.map((id) => ({ id })),
        })
      : [];
    const usersById = new Map(users.map((item) => [item.id, item]));
    return {
      items: items.map((item) => ({
        ...item,
        requester: item.requesterUserId
          ? (usersById.get(item.requesterUserId) ?? null)
          : null,
      })),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async reviewDeletionRequest(
    id: number,
    dto: UpdateCandidateDeletionRequestDto,
    actor: AuthenticatedUser,
    ipAddress?: string,
  ) {
    if (
      ![
        CandidateDeletionRequestStatus.REVIEWING,
        CandidateDeletionRequestStatus.DEFERRED,
        CandidateDeletionRequestStatus.APPROVED,
      ].includes(dto.status)
    )
      throw new BadRequestException("Unsupported privacy request action.");
    return this.deletionRequestsRepository.manager.transaction(
      async (manager) => {
        const requests = manager.getRepository(CandidateDeletionRequest);
        const request = await requests
          .createQueryBuilder("request")
          .where("request.id = :id", { id })
          .setLock("pessimistic_write")
          .getOne();
        if (!request)
          throw new NotFoundException("Privacy request was not found.");
        if (
          ![
            CandidateDeletionRequestStatus.OPEN,
            CandidateDeletionRequestStatus.REVIEWING,
          ].includes(request.status)
        ) {
          throw new BadRequestException(
            "This privacy request is no longer available for review.",
          );
        }
        if (
          dto.status === CandidateDeletionRequestStatus.DEFERRED &&
          !dto.reviewNote?.trim()
        ) {
          throw new BadRequestException(
            "Add a note explaining why this deletion request is deferred.",
          );
        }
        request.status = dto.status;
        if (dto.status === CandidateDeletionRequestStatus.APPROVED) {
          const configuredRetentionDays = Number(
            process.env.ACCOUNT_DELETION_RETENTION_DAYS ?? 30,
          );
          if (!Number.isFinite(configuredRetentionDays)) {
            throw new InternalServerErrorException(
              "ACCOUNT_DELETION_RETENTION_DAYS must be a number.",
            );
          }
          const retentionDays = Math.max(
            1,
            Math.min(365, Math.trunc(configuredRetentionDays)),
          );
          request.status = CandidateDeletionRequestStatus.SCHEDULED;
          request.scheduledFor = new Date(
            Date.now() + retentionDays * 24 * 60 * 60 * 1000,
          );
          request.processingAttempts = 0;
          request.nextAttemptAt = null;
          request.lastProcessingError = null;
        }
        request.reviewNote = dto.reviewNote?.trim() || null;
        request.reviewedByUserId = actor.id;
        const updated = await requests.save(request);
        await this.auditService.record(
          {
            actorUserId: actor.id,
            action: `candidate.deletion_request.${updated.status}`,
            targetType: "candidate_deletion_request",
            targetId: updated.id,
            details: { requesterUserId: updated.requesterUserId },
            ipAddress,
          },
          manager,
        );
        return updated;
      },
    );
  }
}
