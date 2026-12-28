import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, In, Repository } from "typeorm";
import { AuthenticatedUser } from "../auth/auth.types";
import { User } from "./user.entity";
import { CandidateProfile } from "./candidate-profile.entity";
import { CandidateFileStorageService } from "./candidate-file-storage.service";
import { CandidateResumeVersion } from "./candidate-resume-version.entity";
import { AuditService } from "../audit/audit.service";
import {
  CandidateEducationDto,
  CandidateExperienceDto,
  UpdateCandidateProfileDto,
} from "./dto/update-candidate-profile.dto";
import { PlatformConfigurationService } from "../platform-config/platform-configuration.service";
import { extractResumeSuggestions } from "./resume-suggestions";
import { OpenSearchService } from "../infrastructure/open-search.service";
import { resumeImprovementSuggestions } from "../intelligence/local-assistance";
import {
  candidateDocxMimeType,
  candidatePdfMimeType,
  validateDocxArchive,
} from "./candidate-document-validation";
import {
  parseResumeInWorker,
  ResumeParserBusyError,
  ResumeDocumentParseError,
  ResumeParserExecutionError,
  ResumeParserTimeoutError,
} from "./candidate-resume-parser";

@Injectable()
export class CandidateProfileService {
  private readonly logger = new Logger(CandidateProfileService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly fileStorage: CandidateFileStorageService,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(CandidateProfile)
    private readonly profilesRepository: Repository<CandidateProfile>,
    @InjectRepository(CandidateResumeVersion)
    private readonly resumeVersionsRepository: Repository<CandidateResumeVersion>,
    private readonly auditService: AuditService,
    private readonly platformConfiguration: PlatformConfigurationService,
    @Optional()
    @Inject(OpenSearchService)
    private readonly search: OpenSearchService | null = null,
  ) {}

  async get(user: AuthenticatedUser) {
    const [account, profile] = await Promise.all([
      this.usersRepository.findOneBy({ id: user.id, isActive: true }),
      this.profilesRepository.findOneBy({ userId: user.id }),
    ]);
    if (!account) {
      throw new NotFoundException("Candidate account was not found");
    }

    const [
      photoScanStatus,
      resumeScanStatus,
      resumeVersions,
      activeResumeVersion,
    ] = await Promise.all([
      profile?.photoPath
        ? this.fileStorage.scanStatus(profile.photoPath)
        : null,
      profile?.resumePath
        ? this.fileStorage.scanStatus(profile.resumePath)
        : null,
      profile ? this.listResumeVersions(user) : [],
      profile?.resumePath
        ? this.resumeVersionsRepository.findOneBy({
            userId: user.id,
            storagePath: profile.resumePath,
          })
        : null,
    ]);
    const photoUrl =
      profile?.photoPath && photoScanStatus === "clean"
        ? await this.fileStorage.createSignedUrl(profile.photoPath)
        : null;
    const parsedResumeText = activeResumeVersion?.parsedText ?? "";

    return {
      id: account.id,
      email: account.email,
      displayName: account.displayName,
      username: account.username,
      phoneNumber: account.phoneE164,
      pendingPhoneNumber: account.pendingPhoneE164,
      phoneVerified: account.phoneVerified,
      headline: profile?.headline ?? "",
      location: profile?.location ?? "",
      preferredLocations: profile?.preferredLocations ?? [],
      phone: profile?.phone ?? "",
      summary: profile?.summary ?? "",
      skills: this.parseSkills(profile?.skills),
      desiredJobTitles: profile?.desiredJobTitles ?? [],
      employmentTypes: profile?.employmentTypes ?? [],
      workplaceTypes: profile?.workplaceTypes ?? [],
      experience: profile?.experience ?? [],
      education: profile?.education ?? [],
      certifications: profile?.certifications ?? [],
      salaryPreferences: profile?.salaryPreferences ?? {},
      profileVisibility: profile?.profileVisibility ?? "private",
      publicProfileEnabled: profile?.publicProfileEnabled ?? false,
      allowRecruiterContact: profile?.allowRecruiterContact ?? false,
      allowRecruiterResumeAccess: profile?.allowRecruiterResumeAccess ?? false,
      premiumBoostUntil: profile?.premiumBoostUntil ?? null,
      profileVersion: profile?.profileVersion ?? null,
      resumeBuilder: profile?.resumeBuilder ?? {},
      parsedResumeText,
      resumeSuggestions: parsedResumeText
        ? extractResumeSuggestions(parsedResumeText)
        : { skills: [], experience: [], education: [], reviewNotes: [] },
      resumeImprovementSuggestions: resumeImprovementSuggestions({
        headline: profile?.headline,
        summary: profile?.summary,
        skills: this.parseSkills(profile?.skills),
        experience: profile?.experience,
        education: profile?.education,
      }),
      resumeVersions,
      links: {
        linkedin: profile?.links?.linkedin ?? "",
        portfolio: profile?.links?.portfolio ?? "",
        github: profile?.links?.github ?? "",
      },
      photoUrl,
      hasPhoto: Boolean(profile?.photoPath),
      photoScanStatus,
      hasResume: Boolean(profile?.resumePath),
      resumeScanStatus,
      resumeFileName: profile?.resumeFileName ?? null,
      shareProfileOnApplication: profile?.shareProfileOnApplication ?? false,
      applicationEmailUpdates: profile?.applicationEmailUpdates ?? true,
      jobAlertEmails: profile?.jobAlertEmails ?? false,
      whatsappInterviewReminders: profile?.whatsappInterviewReminders ?? false,
      whatsappInterviewRemindersConsentedAt:
        profile?.whatsappInterviewRemindersConsentedAt ?? null,
      onboardingStep: profile?.onboardingStep ?? 1,
      updatedAt: profile?.updatedAt ?? null,
    };
  }

  async update(user: AuthenticatedUser, dto: UpdateCandidateProfileDto) {
    this.validateCareerDates(dto.experience, dto.education);
    await Promise.all([
      ...(dto.employmentTypes ?? []).map((value) =>
        this.platformConfiguration.assertTaxonomyValue(
          "employmentTypes",
          value,
        ),
      ),
      ...(dto.workplaceTypes ?? []).map((value) =>
        this.platformConfiguration.assertTaxonomyValue("workplaceTypes", value),
      ),
    ]);
    await this.dataSource.transaction(async (manager) => {
      const users = manager.getRepository(User);
      const profiles = manager.getRepository(CandidateProfile);
      await manager.query(
        "SELECT pg_advisory_xact_lock($1, $2)",
        [146409, user.id],
      );
      const account = await users.findOneBy({ id: user.id, isActive: true });
      if (!account) {
        throw new NotFoundException("Candidate account was not found");
      }
      if (
        dto.whatsappInterviewReminders &&
        (!account.phoneVerified || !account.phoneE164)
      )
        throw new BadRequestException(
          "Verify a mobile number before enabling WhatsApp interview reminders.",
        );

      const currentProfile = await profiles.findOne({
        where: { userId: user.id },
        lock: { mode: "pessimistic_write" },
      });
      if (
        dto.expectedProfileVersion !== undefined &&
        (currentProfile?.profileVersion ?? null) !==
          dto.expectedProfileVersion
      ) {
        throw new ConflictException(
          "Your profile changed in another session. Copy your edits, reload the profile, then apply them again.",
        );
      }
      account.displayName = dto.displayName.trim();
      await users.save(account);
      const profile =
        currentProfile ??
        profiles.create({
          userId: user.id,
          headline: "",
          location: "",
          preferredLocations: [],
          phone: "",
          summary: "",
          skills: "[]",
          desiredJobTitles: [],
          employmentTypes: [],
          workplaceTypes: [],
          experience: [],
          education: [],
          certifications: [],
          salaryPreferences: {},
          profileVisibility: "private",
          publicProfileEnabled: false,
          allowRecruiterContact: false,
          allowRecruiterResumeAccess: false,
          resumeBuilder: {},
          links: { linkedin: "", portfolio: "", github: "" },
          shareProfileOnApplication: false,
          applicationEmailUpdates: true,
          jobAlertEmails: false,
          whatsappInterviewReminders: false,
          whatsappInterviewRemindersConsentedAt: null,
          onboardingStep: 1,
          profileVersion: 1,
        });
      const whatsappConsentChanged =
        dto.whatsappInterviewReminders !== undefined &&
        dto.whatsappInterviewReminders !== profile.whatsappInterviewReminders;
      if (dto.headline !== undefined) profile.headline = dto.headline.trim();
      if (dto.location !== undefined) profile.location = dto.location.trim();
      if (dto.preferredLocations !== undefined)
        profile.preferredLocations = this.uniqueValues(dto.preferredLocations);
      if (dto.phone !== undefined) profile.phone = dto.phone.trim();
      if (dto.summary !== undefined) profile.summary = dto.summary.trim();
      if (dto.skills !== undefined)
        profile.skills = JSON.stringify(this.uniqueValues(dto.skills));
      if (dto.desiredJobTitles !== undefined)
        profile.desiredJobTitles = this.uniqueValues(dto.desiredJobTitles);
      if (dto.employmentTypes !== undefined)
        profile.employmentTypes = [...new Set(dto.employmentTypes)];
      if (dto.workplaceTypes !== undefined)
        profile.workplaceTypes = [...new Set(dto.workplaceTypes)];
      if (dto.experience !== undefined)
        profile.experience = dto.experience.map((item) => ({
          title: item.title.trim(),
          company: item.company.trim(),
          location: item.location?.trim() ?? "",
          startDate: item.startDate,
          endDate: item.current ? "" : (item.endDate?.trim() ?? ""),
          current: item.current,
          description: item.description?.trim() ?? "",
        }));
      if (dto.education !== undefined)
        profile.education = dto.education.map((item) => ({
          institution: item.institution.trim(),
          qualification: item.qualification.trim(),
          fieldOfStudy: item.fieldOfStudy?.trim() ?? "",
          startDate: item.startDate,
          endDate: item.endDate?.trim() ?? "",
          description: item.description?.trim() ?? "",
        }));
      if (dto.certifications !== undefined)
        profile.certifications = dto.certifications.map((item) => ({
          name: item.name.trim(),
          issuer: item.issuer?.trim() ?? "",
          issueDate: item.issueDate?.trim() ?? "",
          credentialUrl: item.credentialUrl?.trim() ?? "",
        }));
      if (dto.salaryPreferences !== undefined) {
        const salaryPreferences = { ...profile.salaryPreferences };
        if (dto.salaryPreferences.minimum !== undefined) {
          if (dto.salaryPreferences.minimum === null)
            delete salaryPreferences.minimum;
          else salaryPreferences.minimum = dto.salaryPreferences.minimum;
        }
        if (dto.salaryPreferences.maximum !== undefined) {
          if (dto.salaryPreferences.maximum === null)
            delete salaryPreferences.maximum;
          else salaryPreferences.maximum = dto.salaryPreferences.maximum;
        }
        if (dto.salaryPreferences.currency !== undefined)
          salaryPreferences.currency = dto.salaryPreferences.currency;
        if (dto.salaryPreferences.period !== undefined)
          salaryPreferences.period = dto.salaryPreferences.period;
        if (
          typeof salaryPreferences.minimum === "number" &&
          typeof salaryPreferences.maximum === "number" &&
          salaryPreferences.minimum > salaryPreferences.maximum
        ) {
          throw new BadRequestException(
            "Minimum desired salary cannot exceed the maximum.",
          );
        }
        profile.salaryPreferences = salaryPreferences;
      }
      if (dto.profileVisibility !== undefined)
        profile.profileVisibility = dto.profileVisibility;
      if (dto.publicProfileEnabled !== undefined)
        profile.publicProfileEnabled = dto.publicProfileEnabled;
      if (dto.allowRecruiterContact !== undefined)
        profile.allowRecruiterContact = dto.allowRecruiterContact;
      if (dto.allowRecruiterResumeAccess !== undefined)
        profile.allowRecruiterResumeAccess = dto.allowRecruiterResumeAccess;
      if (dto.resumeBuilder !== undefined)
        profile.resumeBuilder = {
          ...profile.resumeBuilder,
          ...dto.resumeBuilder,
        };
      if (dto.links) {
        profile.links = {
          linkedin: dto.links.linkedin?.trim() ?? profile.links.linkedin ?? "",
          portfolio:
            dto.links.portfolio?.trim() ?? profile.links.portfolio ?? "",
          github: dto.links.github?.trim() ?? profile.links.github ?? "",
        };
      }
      profile.shareProfileOnApplication =
        dto.shareProfileOnApplication ?? profile.shareProfileOnApplication;
      profile.applicationEmailUpdates =
        dto.applicationEmailUpdates ?? profile.applicationEmailUpdates;
      profile.jobAlertEmails = dto.jobAlertEmails ?? profile.jobAlertEmails;
      profile.whatsappInterviewReminders =
        dto.whatsappInterviewReminders ?? profile.whatsappInterviewReminders;
      if (whatsappConsentChanged)
        profile.whatsappInterviewRemindersConsentedAt =
          dto.whatsappInterviewReminders ? new Date() : null;
      if (dto.onboardingStep !== undefined) {
        profile.onboardingStep = dto.onboardingStep;
      }
      profile.profileVersion = (profile.profileVersion ?? 1) + 1;
      await profiles.save(profile);
      await this.search?.indexCandidate(user.id, manager);
      if (
        dto.applicationEmailUpdates === false ||
        dto.jobAlertEmails === false
      ) {
        const categories = [
          ...(dto.applicationEmailUpdates === false
            ? ["application_update", "interview_reminder"]
            : []),
          ...(dto.jobAlertEmails === false ? ["job_alert"] : []),
        ];
        await manager.query(
          `UPDATE email_notification_outbox
           SET status = 'cancelled', recipient_email = NULL,
               subject = NULL, message = NULL, locked_at = NULL,
               last_error = NULL
           WHERE recipient_user_id = $1
             AND category = ANY($2::varchar[])
             AND status IN ('queued', 'retrying', 'sending')`,
          [user.id, categories],
        );
      }
      if (dto.whatsappInterviewReminders === false)
        await manager.query(
          `UPDATE whatsapp_notification_outbox
           SET status = 'cancelled', to_number = NULL,
               template_variables = NULL, updated_at = now()
           WHERE user_id = $1 AND status IN ('queued', 'sending')`,
          [user.id],
        );
      if (whatsappConsentChanged)
        await this.auditService.record(
          {
            actorUserId: user.id,
            action: "candidate.whatsapp_interview_reminders_consent_changed",
            targetType: "user",
            targetId: user.id,
            details: { optedIn: dto.whatsappInterviewReminders === true },
          },
          manager,
        );
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.profile_updated",
          targetType: "user",
          targetId: user.id,
          details: {
            fields: Object.keys(dto).sort().join(","),
            fieldCount: Object.keys(dto).length,
          },
        },
        manager,
      );
    });

    return this.get(user);
  }

  async uploadPhoto(user: AuthenticatedUser, image: Uint8Array) {
    const profile = await this.getOrCreateProfile(user);
    const path = this.fileStorage.newObjectPath(user.id, "photo", "webp");
    await this.fileStorage.upload(path, "image/webp", image);
    const previousPath = profile.photoPath;
    profile.photoPath = path;
    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(CandidateProfile).save(profile);
        await this.fileStorage.markClean(
          path,
          user.id,
          "photo",
          "image/webp",
          manager,
        );
        if (previousPath) {
          await this.fileStorage.enqueueCleanup([previousPath], manager);
        }
        await this.auditService.record(
          {
            actorUserId: user.id,
            action: "candidate.profile_photo_uploaded",
            targetType: "user",
            targetId: user.id,
          },
          manager,
        );
      });
    } catch (error) {
      await this.cleanupFailedUpload(path, error);
      throw error;
    }
    return this.get(user);
  }

  async removePhoto(user: AuthenticatedUser) {
    const profile = await this.getOrCreateProfile(user);
    const previousPath = profile.photoPath;
    await this.dataSource.transaction(async (manager) => {
      profile.photoPath = null;
      await manager.getRepository(CandidateProfile).save(profile);
      if (previousPath) {
        await this.fileStorage.enqueueCleanup([previousPath], manager);
      }
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.profile_photo_removed",
          targetType: "user",
          targetId: user.id,
        },
        manager,
      );
    });
    return this.get(user);
  }

  async uploadResume(
    user: AuthenticatedUser,
    file: Uint8Array,
    originalName: string,
    mimeType: string,
  ) {
    await this.getOrCreateProfile(user);
    const contentSha256 = createHash("sha256").update(file).digest("hex");
    const existingVersion = await this.resumeVersionsRepository.findOneBy({
      userId: user.id,
      contentSha256,
    });
    if (existingVersion) {
      const scanStatus = await this.fileStorage.scanStatus(
        existingVersion.storagePath,
      );
      if (scanStatus === "clean") {
        return this.reuseResumeVersion(user, existingVersion);
      }
    }

    const extension = mimeType === candidatePdfMimeType ? "pdf" : "docx";
    const sanitizedName = originalName
      .replace(/[\/\\\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(-180);
    const safeFileName = `${sanitizedName.replace(/\.(pdf|docx)$/i, "") || "resume"}.${extension}`;
    const parsedText = await this.extractResumeText(file, mimeType);
    const path = this.fileStorage.newObjectPath(user.id, "resume", extension);
    await this.fileStorage.upload(path, mimeType, file);
    let reusedVersion = false;
    try {
      reusedVersion = await this.dataSource.transaction(async (manager) => {
        await this.lockCandidateProfile(manager, user.id);
        const insertedVersions = (await manager.query(
          `INSERT INTO candidate_resume_versions
             (user_id, storage_path, file_name, mime_type, parsed_text,
              content_sha256)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, content_sha256)
             WHERE content_sha256 IS NOT NULL
           DO NOTHING
           RETURNING id`,
          [
            user.id,
            path,
            safeFileName || `resume.${extension}`,
            mimeType,
            parsedText,
            contentSha256,
          ],
        )) as Array<{ id: number }>;

        if (!insertedVersions.length) {
          const existing = (await manager.query(
            `SELECT id, storage_path AS "storagePath",
                    file_name AS "fileName", mime_type AS "mimeType"
             FROM candidate_resume_versions
             WHERE user_id = $1 AND content_sha256 = $2
             FOR UPDATE`,
            [user.id, contentSha256],
          )) as Array<{
            id: number;
            storagePath: string;
            fileName: string;
            mimeType: string;
          }>;
          const duplicate = existing[0];
          if (!duplicate) {
            throw new ServiceUnavailableException(
              "The matching resume version could not be loaded. Please retry the upload.",
            );
          }
          await this.fileStorage.lockStoragePath(
            manager,
            duplicate.storagePath,
          );
          const scanStatus = await this.resumeScanStatus(
            manager,
            duplicate.storagePath,
          );
          const duplicateIsClean = scanStatus === "clean";
          const activePath = duplicateIsClean
            ? duplicate.storagePath
            : path;
          const activeFileName = duplicateIsClean
            ? duplicate.fileName
            : safeFileName || `resume.${extension}`;
          if (!duplicateIsClean) {
            await manager.query(
              `UPDATE candidate_resume_versions
               SET storage_path = $2,
                   file_name = $3,
                   mime_type = $4,
                   parsed_text = $5
               WHERE id = $1`,
              [
                duplicate.id,
                path,
                activeFileName,
                mimeType,
                parsedText,
              ],
            );
            await this.fileStorage.markClean(
              path,
              user.id,
              "resume",
              mimeType,
              manager,
            );
            await this.fileStorage.enqueueCleanup(
              [duplicate.storagePath],
              manager,
            );
          } else {
            await this.fileStorage.enqueueCleanup([path], manager);
          }
          await manager.getRepository(CandidateProfile).save({
            userId: user.id,
            resumePath: activePath,
            resumeFileName: activeFileName,
          });
          await this.search?.indexCandidate(user.id, manager);
          await this.auditService.record(
            {
              actorUserId: user.id,
              action: duplicateIsClean
                ? "candidate.resume_version_reused"
                : "candidate.resume_version_refreshed",
              targetType: "candidate_resume_version",
              targetId: duplicate.id,
            },
            manager,
          );
          return duplicateIsClean;
        }

        await manager.getRepository(CandidateProfile).save({
          userId: user.id,
          resumePath: path,
          resumeFileName: safeFileName || `resume.${extension}`,
        });
        await this.fileStorage.markClean(
          path,
          user.id,
          "resume",
          mimeType,
          manager,
        );
        await this.search?.indexCandidate(user.id, manager);
        await this.auditService.record(
          {
            actorUserId: user.id,
            action: "candidate.resume_uploaded",
            targetType: "user",
            targetId: user.id,
            details: {
              fileName: safeFileName || `resume.${extension}`,
              mimeType,
            },
          },
          manager,
        );
        return false;
      });
    } catch (error) {
      await this.cleanupFailedUpload(path, error);
      throw error;
    }
    return { ...(await this.get(user)), resumeUploadReused: reusedVersion };
  }

  private async reuseResumeVersion(
    user: AuthenticatedUser,
    version: CandidateResumeVersion,
  ) {
    await this.dataSource.transaction(async (manager) => {
      await this.lockCandidateProfile(manager, user.id);
      const currentVersion = await manager
        .getRepository(CandidateResumeVersion)
        .findOne({
          where: { id: version.id, userId: user.id },
          lock: { mode: "pessimistic_write" },
        });
      if (!currentVersion) {
        throw new NotFoundException("Resume version was not found.");
      }
      await this.fileStorage.lockStoragePath(
        manager,
        currentVersion.storagePath,
      );
      this.assertResumeScanClean(
        await this.resumeScanStatus(manager, currentVersion.storagePath),
      );
      await manager.getRepository(CandidateProfile).save({
        userId: user.id,
        resumePath: currentVersion.storagePath,
        resumeFileName: currentVersion.fileName,
      });
      await this.search?.indexCandidate(user.id, manager);
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.resume_version_reused",
          targetType: "candidate_resume_version",
          targetId: currentVersion.id,
        },
        manager,
      );
    });
    return { ...(await this.get(user)), resumeUploadReused: true };
  }

  async listResumeVersions(user: AuthenticatedUser) {
    const profile = await this.profilesRepository.findOneBy({
      userId: user.id,
    });
    const versions = await this.resumeVersionsRepository.find({
      select: {
        id: true,
        userId: true,
        storagePath: true,
        fileName: true,
        mimeType: true,
        createdAt: true,
      },
      where: { userId: user.id },
      order: { createdAt: "DESC", id: "DESC" },
      take: 20,
    });
    const scanStatuses = await this.fileStorage.scanStatuses(
      versions.map((version) => version.storagePath),
    );
    return versions.map((version) => ({
      id: version.id,
      fileName: version.fileName,
      mimeType: version.mimeType,
      createdAt: version.createdAt,
      active: profile?.resumePath === version.storagePath,
      scanStatus: scanStatuses.get(version.storagePath) ?? "pending",
    }));
  }

  async createResumeUrl(user: AuthenticatedUser): Promise<{ url: string }> {
    const profile = await this.profilesRepository.findOneBy({
      userId: user.id,
    });
    if (!profile?.resumePath) {
      throw new NotFoundException("No current resume was found.");
    }
    return { url: await this.fileStorage.createSignedUrl(profile.resumePath) };
  }

  async createResumeVersionUrl(
    user: AuthenticatedUser,
    versionId: number,
  ): Promise<{ url: string }> {
    const version = await this.resumeVersionsRepository.findOneBy({
      id: versionId,
      userId: user.id,
    });
    if (!version) throw new NotFoundException("Resume version was not found.");
    return { url: await this.fileStorage.createSignedUrl(version.storagePath) };
  }

  async deleteResumeHistory(user: AuthenticatedUser) {
    await this.dataSource.transaction(async (manager) => {
      const profile = await manager.getRepository(CandidateProfile).findOne({
        where: { userId: user.id },
        lock: { mode: "pessimistic_write" },
      });
      const versions = await manager
        .getRepository(CandidateResumeVersion)
        .find({
          where: { userId: user.id },
        });
      const history = versions.filter(
        (version) => version.storagePath !== profile?.resumePath,
      );
      if (!history.length) return;

      const paths = history.map((version) => version.storagePath);
      const applicationPaths = (await manager.query(
        `SELECT DISTINCT resume_path AS path
         FROM candidate_applications
         WHERE resume_path = ANY($1::text[])`,
        [paths],
      )) as Array<{ path: string }>;
      const retainedForApplications = new Set(
        applicationPaths.map(({ path }) => path),
      );
      await this.fileStorage.enqueueCleanup(
        paths.filter((path) => !retainedForApplications.has(path)),
        manager,
      );
      await manager.getRepository(CandidateResumeVersion).delete({
        userId: user.id,
        storagePath: In(paths),
      });
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.resume_history_deleted",
          targetType: "user",
          targetId: user.id,
          details: { deletedVersionCount: history.length },
        },
        manager,
      );
    });
    return this.get(user);
  }

  async restoreResumeVersion(user: AuthenticatedUser, versionId: number) {
    const version = await this.resumeVersionsRepository.findOneBy({
      id: versionId,
      userId: user.id,
    });
    if (!version) throw new NotFoundException("Resume version was not found.");
    await this.dataSource.transaction(async (manager) => {
      const profile = await this.lockCandidateProfile(manager, user.id);
      const currentVersion = await manager
        .getRepository(CandidateResumeVersion)
        .findOne({
          where: { id: versionId, userId: user.id },
          lock: { mode: "pessimistic_write" },
        });
      if (!currentVersion) {
        throw new NotFoundException("Resume version was not found.");
      }
      await this.fileStorage.lockStoragePath(
        manager,
        currentVersion.storagePath,
      );
      this.assertResumeScanClean(
        await this.resumeScanStatus(manager, currentVersion.storagePath),
      );
      profile.resumePath = currentVersion.storagePath;
      profile.resumeFileName = currentVersion.fileName;
      await manager.getRepository(CandidateProfile).save(profile);
      await this.search?.indexCandidate(user.id, manager);
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.resume_version_restored",
          targetType: "candidate_resume_version",
          targetId: currentVersion.id,
        },
        manager,
      );
    });
    return this.get(user);
  }

  async removeResume(user: AuthenticatedUser) {
    await this.getOrCreateProfile(user);
    await this.dataSource.transaction(async (manager) => {
      const profile = await this.lockCandidateProfile(manager, user.id);
      profile.resumePath = null;
      profile.resumeFileName = null;
      await manager.getRepository(CandidateProfile).save(profile);
      await this.search?.indexCandidate(user.id, manager);
      await this.auditService.record(
        {
          actorUserId: user.id,
          action: "candidate.resume_removed",
          targetType: "user",
          targetId: user.id,
        },
        manager,
      );
    });
    return this.get(user);
  }

  private async lockCandidateProfile(
    manager: EntityManager,
    userId: number,
  ): Promise<CandidateProfile> {
    const profile = await manager.getRepository(CandidateProfile).findOne({
      where: { userId },
      lock: { mode: "pessimistic_write" },
    });
    if (!profile) {
      throw new NotFoundException("Candidate profile was not found.");
    }
    return profile;
  }

  private async resumeScanStatus(
    manager: EntityManager,
    path: string,
  ): Promise<"pending" | "clean" | "infected" | "failed" | null> {
    const rows = (await manager.query(
      `SELECT status
       FROM candidate_private_file_scans
       WHERE storage_path = $1`,
      [path],
    )) as Array<{
      status: "pending" | "clean" | "infected" | "failed";
    }>;
    return rows[0]?.status ?? null;
  }

  private assertResumeScanClean(
    status: "pending" | "clean" | "infected" | "failed" | null,
  ): void {
    if (status === "infected") {
      throw new BadRequestException(
        "This resume version was rejected by the security scan and cannot be restored.",
      );
    }
    if (status === "failed") {
      throw new ServiceUnavailableException(
        "This resume version could not be verified and cannot be restored. Upload a clean replacement.",
      );
    }
    if (status !== "clean") {
      throw new ServiceUnavailableException(
        "This resume version cannot be restored until its security scan is complete.",
      );
    }
  }

  private async extractResumeText(
    file: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    const buffer = Buffer.from(file);
    try {
      if (mimeType === candidateDocxMimeType) validateDocxArchive(buffer);
      if (mimeType !== candidatePdfMimeType && mimeType !== candidateDocxMimeType) {
        throw new BadRequestException(
          "Resume uploads must be valid PDF or DOCX documents.",
        );
      }
      const text = await parseResumeInWorker(buffer, mimeType);
      const normalized = text
        .replace(/\u0000/g, "")
        .replace(/\r\n?/g, "\n")
        .trim()
        .slice(0, 100_000);
      if (!normalized) {
        throw new BadRequestException(
          "No selectable text was found in the resume. Upload a text-based PDF or DOCX.",
        );
      }
      return normalized;
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (error instanceof ResumeParserBusyError) {
        throw new ServiceUnavailableException(error.message, { cause: error });
      }
      if (error instanceof ResumeParserTimeoutError) {
        throw new BadRequestException(
          "The resume took too long to parse. Upload a simpler PDF or DOCX.",
          { cause: error },
        );
      }
      if (error instanceof ResumeDocumentParseError) {
        throw new BadRequestException(
          "The resume could not be parsed. Upload a valid text-based PDF or DOCX.",
          { cause: error },
        );
      }
      if (error instanceof ResumeParserExecutionError) {
        throw new ServiceUnavailableException(
          "Resume parsing is temporarily unavailable. Please try again.",
          { cause: error },
        );
      }
      throw new ServiceUnavailableException(
        "Resume parsing is temporarily unavailable. Please try again.",
        { cause: error },
      );
    }
  }

  private async cleanupFailedUpload(path: string, saveError: unknown) {
    try {
      await this.fileStorage.remove(path);
    } catch (cleanupError) {
      try {
        await this.fileStorage.enqueueCleanup([path]);
        this.logger.warn(
          "A failed profile upload was queued for private-storage cleanup.",
        );
      } catch (queueError) {
        this.logger.error(
          `Profile database save failed and uploaded object could not be cleaned up or queued: ${
            cleanupError instanceof Error
              ? cleanupError.message
              : "unknown storage cleanup error"
          }; original error: ${
            saveError instanceof Error
              ? saveError.message
              : "unknown database error"
          }; cleanup queue error: ${
            queueError instanceof Error
              ? queueError.message
              : "unknown database error"
          }`,
        );
      }
    }
  }

  private async getOrCreateProfile(
    user: AuthenticatedUser,
  ): Promise<CandidateProfile> {
    const account = await this.usersRepository.findOneBy({
      id: user.id,
      isActive: true,
    });
    if (!account) {
      throw new NotFoundException("Candidate account was not found");
    }

    const existing = await this.profilesRepository.findOneBy({
      userId: user.id,
    });
    if (existing) return existing;
    return this.profilesRepository.save(
      this.profilesRepository.create({
        userId: user.id,
        headline: "",
        location: "",
        preferredLocations: [],
        phone: "",
        summary: "",
        skills: "[]",
        desiredJobTitles: [],
        employmentTypes: [],
        workplaceTypes: [],
        experience: [],
        education: [],
        certifications: [],
        salaryPreferences: {},
        profileVisibility: "private",
        allowRecruiterContact: false,
        resumeBuilder: {},
        links: { linkedin: "", portfolio: "", github: "" },
        shareProfileOnApplication: false,
        applicationEmailUpdates: true,
        jobAlertEmails: false,
        whatsappInterviewReminders: false,
        whatsappInterviewRemindersConsentedAt: null,
      }),
    );
  }

  private uniqueValues(values: string[]): string[] {
    return values
      .map((value) => value.trim())
      .filter(Boolean)
      .filter(
        (value, index, all) =>
          all.findIndex(
            (candidate) =>
              candidate.toLocaleLowerCase() === value.toLocaleLowerCase(),
          ) === index,
      );
  }

  private validateCareerDates(
    experience: CandidateExperienceDto[] | undefined,
    education: CandidateEducationDto[] | undefined,
  ) {
    for (const [label, entries] of [
      ["Experience", experience ?? []],
      ["Education", education ?? []],
    ] as const) {
      for (const entry of entries) {
        if (entry.endDate && entry.endDate < entry.startDate) {
          throw new BadRequestException(
            `${label} end date cannot be earlier than its start date.`,
          );
        }
      }
    }
  }

  private parseSkills(value: string | undefined): string[] {
    if (!value) return [];
    const parsed: unknown = JSON.parse(value);
    if (
      !Array.isArray(parsed) ||
      parsed.some((skill) => typeof skill !== "string")
    ) {
      throw new Error("Stored candidate skills have an invalid format");
    }
    return parsed;
  }
}
