import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { AuthenticatedUser } from "../auth/auth.types";
import { Job } from "../jobs/job.entity";
import { matchesJobExperienceLevel } from "../jobs/job-experience-filter";
import {
  CandidateSavedSearch,
  CandidateSavedSearchFilters,
} from "./candidate-saved-search.entity";
import { CreateCandidateSavedSearchDto } from "./dto/create-candidate-saved-search.dto";
import { UpdateCandidateSavedSearchDto } from "./dto/update-candidate-saved-search.dto";
import { AuditService } from "../audit/audit.service";

@Injectable()
export class CandidateSavedSearchesService {
  constructor(
    @InjectRepository(CandidateSavedSearch)
    private readonly savedSearchesRepository: Repository<CandidateSavedSearch>,
    private readonly auditService: AuditService,
  ) {}

  list(user: AuthenticatedUser) {
    return this.savedSearchesRepository.find({
      where: { userId: user.id },
      order: { createdAt: "DESC", id: "DESC" },
    });
  }

  async create(user: AuthenticatedUser, dto: CreateCandidateSavedSearchDto) {
    const name = this.validateSearchName(dto.name);
    this.validateSalaryRange(dto.minimumSalary, dto.maximumSalary);
    const savedSearch = await this.savedSearchesRepository.manager.transaction(
      async (manager) => {
        await manager.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`candidate-saved-search-limit:${user.id}`],
        );
        const repository = manager.getRepository(CandidateSavedSearch);
        const count = await repository.countBy({ userId: user.id });
        if (count >= 25) {
          throw new BadRequestException("You can save up to 25 searches.");
        }
        return repository.save(
          repository.create({
            userId: user.id,
            name,
            query: dto.query?.trim() ?? "",
            location: dto.location?.trim() ?? "",
            filters: this.toFilters(dto),
            emailAlerts: dto.emailAlerts ?? false,
          }),
        );
      },
    );
    await this.auditService.record({
      actorUserId: user.id,
      action: "candidate.saved_search_created",
      targetType: "candidate_saved_search",
      targetId: savedSearch.id,
      details: { name: savedSearch.name, emailAlerts: savedSearch.emailAlerts },
    });
    return savedSearch;
  }

  async update(
    user: AuthenticatedUser,
    id: number,
    dto: UpdateCandidateSavedSearchDto,
  ) {
    const savedSearch = await this.findOwned(user, id);
    if (dto.name !== undefined)
      savedSearch.name = this.validateSearchName(dto.name);
    if (dto.query !== undefined) savedSearch.query = dto.query.trim();
    if (dto.location !== undefined) savedSearch.location = dto.location.trim();
    if (dto.emailAlerts !== undefined)
      savedSearch.emailAlerts = dto.emailAlerts;
    const filterValues: Array<
      [keyof CandidateSavedSearchFilters, string | number | null | undefined]
    > = [
      ["workplaceType", dto.workplaceType],
      ["employmentType", dto.employmentType],
      ["category", dto.category],
      ["industry", dto.industry],
      ["skill", dto.skill],
      ["experience", dto.experience],
      ["company", dto.company],
      ["minimumSalary", dto.minimumSalary],
      ["maximumSalary", dto.maximumSalary],
      ["salaryCurrency", dto.salaryCurrency],
      ["salaryPeriod", dto.salaryPeriod],
      ["freshnessDays", dto.freshnessDays],
      ["sort", dto.sort],
    ];
    const filterUpdates = this.toFilters(dto);
    const nextFilters = { ...savedSearch.filters };
    Object.assign(nextFilters, filterUpdates);
    for (const [field, value] of filterValues) {
      if (value === null || value === "") delete nextFilters[field];
    }
    savedSearch.filters = nextFilters;
    this.validateSalaryRange(
      nextFilters.minimumSalary,
      nextFilters.maximumSalary,
    );
    const saved = await this.savedSearchesRepository.save(savedSearch);
    await this.auditService.record({
      actorUserId: user.id,
      action: "candidate.saved_search_updated",
      targetType: "candidate_saved_search",
      targetId: saved.id,
      details: {
        fields: Object.keys(dto).sort().join(","),
        fieldCount: Object.keys(dto).length,
      },
    });
    return saved;
  }

  async remove(user: AuthenticatedUser, id: number) {
    const savedSearch = await this.findOwned(user, id);
    await this.savedSearchesRepository.remove(savedSearch);
    await this.auditService.record({
      actorUserId: user.id,
      action: "candidate.saved_search_deleted",
      targetType: "candidate_saved_search",
      targetId: savedSearch.id,
      details: { name: savedSearch.name },
    });
    return { success: true };
  }

  async matchingForJob(job: Job) {
    const searches = await this.savedSearchesRepository.findBy({
      emailAlerts: true,
    });
    const title = job.title.toLocaleLowerCase();
    const company = job.company.toLocaleLowerCase();
    const description = (job.description ?? "").toLocaleLowerCase();
    const skills = (job.skills ?? []).map((skill) => skill.toLocaleLowerCase());
    const location = job.location.toLocaleLowerCase();
    return searches.filter((search) => {
      const filters = search.filters;
      const queryTerms = search.query
        .trim()
        .toLocaleLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const roleMatches = queryTerms.every((term) =>
        [title, company, description, ...skills].some((value) =>
          value.includes(term),
        ),
      );
      const remoteLocationSearch =
        search.location.trim().toLocaleLowerCase() === "remote";
      const locationMatches = remoteLocationSearch
        ? job.workplaceType === "remote"
        : !search.location ||
          location.includes(search.location.toLocaleLowerCase());
      const workplaceMatches =
        !filters.workplaceType || filters.workplaceType === job.workplaceType;
      const employmentMatches =
        !filters.employmentType ||
        filters.employmentType === job.employmentType;
      const categoryMatches =
        !filters.category || filters.category === job.category;
      const industryMatches =
        !filters.industry || filters.industry === job.industry;
      const skillFilter = filters.skill?.toLocaleLowerCase();
      const skillMatches =
        !skillFilter ||
        (job.skills ?? []).some((skill) =>
          skill.toLocaleLowerCase().includes(skillFilter),
        );
      const experienceMatches =
        !filters.experience ||
        matchesJobExperienceLevel(job.experience, filters.experience);
      const companyMatches =
        !filters.company || filters.company.toLocaleLowerCase() === company;
      const hasSalaryFilter =
        filters.minimumSalary !== undefined ||
        filters.maximumSalary !== undefined;
      const salaryCurrency = hasSalaryFilter
        ? (filters.salaryCurrency ?? "INR")
        : filters.salaryCurrency;
      const salaryPeriod = hasSalaryFilter
        ? (filters.salaryPeriod ?? "year")
        : filters.salaryPeriod;
      const salaryUnitMatches =
        (!salaryCurrency || salaryCurrency === job.salaryCurrency) &&
        (!salaryPeriod || salaryPeriod === job.salaryPeriod);
      const advertisedMaximum = job.salaryMax ?? job.salaryMin;
      const advertisedMinimum = job.salaryMin ?? job.salaryMax;
      const salaryMatches =
        (!hasSalaryFilter ||
          (salaryUnitMatches &&
            advertisedMaximum !== null &&
            advertisedMinimum !== null &&
            (filters.minimumSalary === undefined ||
              advertisedMaximum >= filters.minimumSalary) &&
            (filters.maximumSalary === undefined ||
              advertisedMinimum <= filters.maximumSalary)));
      const freshnessMatches =
        !filters.freshnessDays ||
        job.createdAt.getTime() >=
          Date.now() - filters.freshnessDays * 24 * 60 * 60 * 1000;
      return (
        roleMatches &&
        locationMatches &&
        workplaceMatches &&
        employmentMatches &&
        categoryMatches &&
        industryMatches &&
        skillMatches &&
        experienceMatches &&
        companyMatches &&
        salaryUnitMatches &&
        salaryMatches &&
        freshnessMatches
      );
    });
  }

  private async findOwned(user: AuthenticatedUser, id: number) {
    const savedSearch = await this.savedSearchesRepository.findOneBy({
      id,
      userId: user.id,
    });
    if (!savedSearch) {
      throw new NotFoundException("Saved search was not found.");
    }
    return savedSearch;
  }

  private toFilters(
    dto: CreateCandidateSavedSearchDto | UpdateCandidateSavedSearchDto,
  ): CandidateSavedSearchFilters {
    return {
      ...(dto.workplaceType
        ? {
            workplaceType:
              dto.workplaceType as CandidateSavedSearchFilters["workplaceType"],
          }
        : {}),
      ...(dto.employmentType
        ? { employmentType: dto.employmentType }
        : {}),
      ...(dto.category ? { category: dto.category } : {}),
      ...(dto.industry ? { industry: dto.industry } : {}),
      ...(dto.skill?.trim() ? { skill: dto.skill.trim() } : {}),
      ...(dto.experience
        ? {
            experience:
              dto.experience as CandidateSavedSearchFilters["experience"],
          }
        : {}),
      ...(dto.company?.trim() ? { company: dto.company.trim() } : {}),
      ...(dto.minimumSalary !== undefined && dto.minimumSalary !== null
        ? { minimumSalary: dto.minimumSalary }
        : {}),
      ...(dto.maximumSalary !== undefined && dto.maximumSalary !== null
        ? { maximumSalary: dto.maximumSalary }
        : {}),
      ...(dto.salaryCurrency
        ? { salaryCurrency: dto.salaryCurrency }
        : {}),
      ...(dto.salaryPeriod ? { salaryPeriod: dto.salaryPeriod } : {}),
      ...(dto.freshnessDays !== undefined && dto.freshnessDays !== null
        ? { freshnessDays: dto.freshnessDays }
        : {}),
      ...(dto.sort
        ? { sort: dto.sort as CandidateSavedSearchFilters["sort"] }
        : {}),
    };
  }

  private validateSalaryRange(minimum?: number, maximum?: number): void {
    if (minimum !== undefined && maximum !== undefined && maximum < minimum) {
      throw new BadRequestException(
        "Maximum salary cannot be lower than minimum salary.",
      );
    }
  }

  private validateSearchName(name: string): string {
    const normalized = name.trim();
    if (!normalized) {
      throw new BadRequestException("Search name cannot be empty.");
    }
    return normalized;
  }
}
