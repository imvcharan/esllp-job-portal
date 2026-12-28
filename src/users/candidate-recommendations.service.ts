import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AuthenticatedUser } from "../auth/auth.types";
import { currentJobDeadlineDate } from "../jobs/job.constants";
import { Job } from "../jobs/job.entity";
import {
  matchesCandidateLocation,
  matchSalaryPreference,
} from "../jobs/profile-preferences";
import { AuditService } from "../audit/audit.service";
import {
  analyzeSkillGap,
  candidateSearchSuggestions,
  SkillGapAnalysis,
  skillMatchVariants,
} from "../intelligence/local-assistance";
import { CandidateProfile } from "./candidate-profile.entity";
import {
  matchesCareerEvidence,
  matchesRoleTitle,
} from "./candidate-profile-matching";
import { CandidateRecommendationFeedback } from "./candidate-recommendation-feedback.entity";

type Recommendation = {
  job: Job;
  score: number;
  reasons: string[];
  skillGap: SkillGapAnalysis;
};

type RankedRecommendation = Recommendation & {
  rankingScore: number;
  feedbackHelpful: boolean | null;
};

@Injectable()
export class CandidateRecommendationsService {
  private readonly logger = new Logger(CandidateRecommendationsService.name);

  constructor(
    @InjectRepository(CandidateProfile)
    private readonly profiles: Repository<CandidateProfile>,
    @InjectRepository(Job)
    private readonly jobs: Repository<Job>,
    @InjectRepository(CandidateRecommendationFeedback)
    private readonly feedbacks: Repository<CandidateRecommendationFeedback>,
    private readonly auditService: AuditService,
  ) {}

  async getForCandidate(user: AuthenticatedUser) {
    const profile = await this.profiles.findOneBy({ userId: user.id });
    const skills = profile ? this.parseSkills(profile.skills) : [];
    const hasSkills = skills.length > 0;
    const preferencesAvailable = Boolean(
      profile &&
      (profile.desiredJobTitles.length ||
        hasSkills ||
        profile.experience?.length ||
        profile.education?.length ||
        profile.certifications?.length ||
        profile.preferredLocations?.length ||
        profile.location ||
        profile.workplaceTypes.length ||
        profile.employmentTypes.length ||
        typeof profile.salaryPreferences.minimum === "number" ||
        typeof profile.salaryPreferences.maximum === "number"),
    );
    if (!profile || !preferencesAvailable) {
      return {
        items: [],
        dismissedItems: [],
        personalized: false,
        searchSuggestions: [],
        message:
          "Add your skills, preferred roles, location, or work preferences to your profile to get personalized job recommendations.",
      };
    }

    const feedback = await this.feedbacks.find({
      where: {
        candidateUserId: user.id,
        algorithm: "rules-v1",
      },
      select: { jobId: true, helpful: true },
    });
    const feedbackByJobId = new Map(
      feedback.map(({ jobId, helpful }) => [jobId, helpful]),
    );
    const roleTitles = [
      ...(profile.desiredJobTitles ?? []),
      ...(profile.experience ?? []).map((entry) => entry.title),
    ].filter((title) => title.trim());
    const careerEvidence = [
      ...(profile.education ?? []).flatMap((entry) => [
        entry.qualification,
        entry.fieldOfStudy,
      ]),
      ...(profile.certifications ?? []).map((entry) => entry.name),
    ].filter((value) => value.trim().length >= 3);
    if (!roleTitles.length && !careerEvidence.length && !skills.length) {
      return {
        items: [],
        dismissedItems: [],
        personalized: true,
        searchSuggestions: candidateSearchSuggestions({
          desiredJobTitles: profile.desiredJobTitles,
          skills,
        }),
        message:
          "Add a preferred role, skills, education, or certifications to get relevant recommendations.",
      };
    }

    const candidateSkillVariants = [
      ...new Set(skills.flatMap((skill) => skillMatchVariants(skill))),
    ];
    const pageSize = 200;
    const ranked: RankedRecommendation[] = [];
    const dismissed: RankedRecommendation[] = [];
    let cursorId: number | null = null;
    while (true) {
      const query = this.jobs
        .createQueryBuilder("job")
        .select([
          "job.id",
          "job.title",
          "job.description",
          "job.company",
          "job.location",
          "job.workplaceType",
          "job.employmentType",
          "job.experience",
          "job.skills",
          "job.preferredSkills",
          "job.salaryMin",
          "job.salaryMax",
          "job.salaryCurrency",
          "job.salaryPeriod",
          "job.createdAt",
        ])
        .where("job.isActive = true")
        .andWhere(
          "(job.applicationDeadline IS NULL OR job.applicationDeadline >= :today)",
          { today: currentJobDeadlineDate() },
        )
        .andWhere(
          `NOT EXISTS (
            SELECT 1
            FROM candidate_applications application
            WHERE application.user_id = :candidateUserId
              AND application.job_id = job.id
              AND application.status <> 'withdrawn'
          )`,
          { candidateUserId: user.id },
        );
      const relevanceConditions: string[] = [];
      const relevanceParameters: Record<string, string | string[]> = {};
      let relevanceIndex = 0;
      const escapeLike = (value: string) =>
        value.replace(/[\\%_]/g, "\\$&");
      const addTextRelevance = (
        column: "job.title" | "CONCAT_WS(' ', job.title, job.description)",
        value: string,
        requireAllWords: boolean,
      ) => {
        const words = value
          .trim()
          .split(/\s+/)
          .filter((word) => word.length >= (requireAllWords ? 3 : 1));
        if (!words.length) return;
        if (!requireAllWords) {
          const phrases: string[] = [];
          for (let start = 0; start < words.length; start += 1) {
            for (let end = start + 1; end <= words.length; end += 1) {
              const parameter = `relevance${relevanceIndex++}`;
              relevanceParameters[parameter] =
                `%${escapeLike(words.slice(start, end).join(" "))}%`;
              phrases.push(`${column} ILIKE :${parameter} ESCAPE '\\'`);
            }
          }
          relevanceConditions.push(`(${phrases.join(" OR ")})`);
          return;
        }
        const wordConditions = words.map((word) => {
          const parameter = `relevance${relevanceIndex++}`;
          relevanceParameters[parameter] = `%${escapeLike(word)}%`;
          return `${column} ILIKE :${parameter} ESCAPE '\\'`;
        });
        if (wordConditions.length > 1) {
          relevanceConditions.push(`(${wordConditions.join(" AND ")})`);
        } else {
          relevanceConditions.push(`(${wordConditions.join(" AND ")})`);
        }
      };
      for (const title of roleTitles) {
        addTextRelevance("job.title", title, false);
      }
      for (const evidence of careerEvidence) {
        addTextRelevance(
          "CONCAT_WS(' ', job.title, job.description)",
          evidence,
          true,
        );
      }
      if (candidateSkillVariants.length) {
        relevanceConditions.push(
          `EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(
              COALESCE(job.skills, '[]'::jsonb) ||
              COALESCE(job.preferred_skills, '[]'::jsonb)
            ) AS job_skill(skill)
            WHERE LOWER(job_skill.skill) IN (:...candidateSkillVariants)
          )`,
        );
        relevanceParameters.candidateSkillVariants = candidateSkillVariants;
      }
      query.andWhere(
        `(${relevanceConditions.join(" OR ")})`,
        relevanceParameters,
      );
      if (cursorId !== null) {
        query.andWhere("job.id < :cursorId", { cursorId });
      }
      const jobs = await query
        .orderBy("job.id", "DESC")
        .take(pageSize)
        .getMany();
      if (!jobs.length) break;
      for (const job of jobs) {
        const recommendation = this.score(profile, job, skills);
        if (recommendation && recommendation.score > 0) {
          const feedbackHelpful = feedbackByJobId.get(job.id) ?? null;
          const rankedRecommendation = {
            ...recommendation,
            feedbackHelpful,
            rankingScore:
              feedbackHelpful === false
                ? -1
                : recommendation.score + (feedbackHelpful === true ? 1 : 0),
          };
          if (feedbackHelpful === false) {
            dismissed.push(rankedRecommendation);
            dismissed.sort(
              (left, right) =>
                right.score - left.score ||
                right.job.createdAt.getTime() -
                  left.job.createdAt.getTime() ||
                right.job.id - left.job.id,
            );
            dismissed.length = Math.min(dismissed.length, 20);
          } else {
            ranked.push(rankedRecommendation);
          }
        }
      }
      ranked.sort(
        (left, right) =>
          right.rankingScore - left.rankingScore ||
          right.score - left.score ||
          right.job.createdAt.getTime() - left.job.createdAt.getTime() ||
          right.job.id - left.job.id,
      );
      ranked.length = Math.min(ranked.length, 20);
      cursorId = jobs[jobs.length - 1].id;
      if (jobs.length < pageSize) break;
    }
    return {
      items: ranked.map(
        ({ job, score, reasons, skillGap, feedbackHelpful }) => ({
        job,
        score,
        reasons,
        skillGap,
        feedbackHelpful,
        }),
      ),
      dismissedItems: dismissed.map(
        ({ job, score, reasons, skillGap, feedbackHelpful }) => ({
          job,
          score,
          reasons,
          skillGap,
          feedbackHelpful,
        }),
      ),
      personalized: true,
      searchSuggestions: candidateSearchSuggestions({
        desiredJobTitles: profile.desiredJobTitles,
        skills,
      }),
      message: ranked.length
        ? null
        : dismissed.length
          ? "You have hidden all current recommendations. Restore a job below to see it again."
          : "No published jobs currently match your saved preferences. Try broadening your profile or job search.",
    };
  }

  async recordFeedback(
    user: AuthenticatedUser,
    jobId: number,
    helpful: boolean,
  ) {
    const [profile, job] = await Promise.all([
      this.profiles.findOneBy({ userId: user.id }),
      this.jobs.findOneBy({ id: jobId, isActive: true }),
    ]);
    const skills = profile ? this.parseSkills(profile.skills) : [];
    const recommendation =
      profile && job ? this.score(profile, job, skills) : null;
    if (
      !profile ||
      !job ||
      (job.applicationDeadline &&
        job.applicationDeadline < currentJobDeadlineDate()) ||
      !recommendation ||
      recommendation.score <= 0
    ) {
      throw new BadRequestException(
        "Feedback is only available for a current personalized recommendation.",
      );
    }
    await this.feedbacks.upsert(
      {
        candidateUserId: user.id,
        jobId: job.id,
        helpful,
        algorithm: "rules-v1",
      },
      ["candidateUserId", "jobId", "algorithm"],
    );
    await this.auditService.record({
      actorUserId: user.id,
      action: "candidate.recommendation_feedback",
      targetType: "job",
      targetId: job.id,
      details: {
        helpful,
        algorithm: "rules-v1",
      },
    });
    return {
      recorded: true,
      message: "Your feedback is saved. You can change it at any time.",
    };
  }

  private score(
    profile: CandidateProfile,
    job: Job,
    skills: string[],
  ): Recommendation | null {
    const reasons: string[] = [];
    let score = 0;
    const roleMatches = [
      ...profile.desiredJobTitles,
      ...(profile.experience ?? []).map((entry) => entry.title),
    ].filter((desired) => matchesRoleTitle(desired, job.title));
    if (roleMatches.length) {
      score += 4;
      reasons.push(`Role or experience matches ${roleMatches[0]}`);
    }
    if (
      matchesCareerEvidence(profile, `${job.title} ${job.description || ""}`)
    ) {
      score += 1;
      reasons.push("Education or certification appears in the job details");
    }
    const skillGap = analyzeSkillGap(
      skills,
      job.skills ?? [],
      job.preferredSkills ?? [],
    );
    const matchedSkills = skillGap.matchedSkills;
    if (matchedSkills.length) {
      score += Math.min(3, matchedSkills.length);
      reasons.push(
        `Listed job skills match: ${matchedSkills.slice(0, 3).join(", ")}`,
      );
    }
    if (skillGap.matchedPreferredSkills.length) {
      score += Math.min(2, skillGap.matchedPreferredSkills.length);
      reasons.push(
        `Preferred job skills match: ${skillGap.matchedPreferredSkills.slice(0, 2).join(", ")}`,
      );
    }
    if (
      (profile.preferredLocations?.length || profile.location.trim()) &&
      matchesCandidateLocation(
        job.location,
        job.workplaceType,
        profile.preferredLocations ?? [],
        profile.location,
      )
    ) {
      score += 2;
      reasons.push("Location matches your preference");
    }
    if (
      profile.workplaceTypes.length &&
      profile.workplaceTypes.includes(job.workplaceType)
    ) {
      score += 1;
      reasons.push(`${job.workplaceType} work preference`);
    }
    if (
      profile.employmentTypes.length &&
      profile.employmentTypes.includes(job.employmentType)
    ) {
      score += 1;
      reasons.push(`${job.employmentType} employment preference`);
    }
    const salaryMatch = matchSalaryPreference(job, profile.salaryPreferences);
    if (salaryMatch === "incompatible") return null;
    if (salaryMatch === "overlap") {
      score += 1;
      reasons.push("Salary overlaps your preferences");
    } else if (salaryMatch === "unknown") {
      reasons.push("Salary is not fully disclosed; check the listing");
    }
    return {
      job,
      score,
      reasons,
      skillGap,
    };
  }

  private parseSkills(value: string): string[] {
    let parsed: unknown;
    try {
      parsed = JSON.parse(value || "[]");
    } catch (error) {
      this.logger.error(
        "Stored candidate skills contain invalid JSON",
        error instanceof Error ? error.stack : undefined,
      );
      throw new InternalServerErrorException(
        "Saved skills could not be read. Contact support if this continues.",
        { cause: error },
      );
    }
    if (
      !Array.isArray(parsed) ||
      parsed.some((skill) => typeof skill !== "string")
    ) {
      this.logger.error("Stored candidate skills have an invalid format");
      throw new InternalServerErrorException(
        "Saved skills could not be read. Contact support if this continues.",
      );
    }
    return parsed;
  }
}
