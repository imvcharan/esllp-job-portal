import { Job } from "./job.entity";

type PublicApplicationQuestion = Pick<
  NonNullable<Job["applicationQuestions"]>[number],
  "id" | "question" | "required" | "type" | "options" | "eligibilityCheck"
>;

export type PublicJobResponse = Pick<
  Job,
  | "id"
  | "title"
  | "company"
  | "location"
  | "category"
  | "industry"
  | "skills"
  | "preferredSkills"
  | "workplaceType"
  | "employmentType"
  | "salaryMin"
  | "salaryMax"
  | "salaryCurrency"
  | "salaryPeriod"
  | "applicationDeadline"
  | "numberOfOpenings"
  | "experience"
  | "description"
  | "applicationQuestions"
  | "requiredDocuments"
  | "organizationId"
  | "createdAt"
> & {
  applicationQuestions: PublicApplicationQuestion[];
  requiredDocuments: Array<Pick<Job["requiredDocuments"][number], "id" | "label" | "required">>;
  featuredPlacementTypes: string[];
};

export function toPublicJobResponse(
  job: Job & { featuredPlacementTypes?: string[] },
): PublicJobResponse {
  return {
    id: job.id,
    title: job.title,
    company: job.company,
    location: job.location,
    category: job.category,
    industry: job.industry,
    skills: job.skills,
    preferredSkills: job.preferredSkills,
    workplaceType: job.workplaceType,
    employmentType: job.employmentType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    applicationDeadline: job.applicationDeadline,
    numberOfOpenings: job.numberOfOpenings,
    experience: job.experience,
    description: job.description,
    applicationQuestions: (job.applicationQuestions ?? []).map(
      ({ id, question, required, type, options, eligibilityCheck }) => ({
        id,
        question,
        required,
        ...(type === undefined ? {} : { type }),
        ...(options === undefined ? {} : { options: [...options] }),
        ...(eligibilityCheck === undefined ? {} : { eligibilityCheck }),
      }),
    ),
    requiredDocuments: (job.requiredDocuments ?? []).map(
      ({ id, label, required }) => ({ id, label, required }),
    ),
    organizationId: job.organizationId,
    createdAt: job.createdAt,
    featuredPlacementTypes: job.featuredPlacementTypes ?? [],
  };
}
