import {
  Controller,
  DefaultValuePipe,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Query,
} from "@nestjs/common";
import { JobsService } from "./jobs.service";
import { toPublicJobResponse } from "./public-job-response";

@Controller("jobs")
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Get("options")
  options() {
    return this.jobsService.jobOptions();
  }

  @Get("discovery-options")
  discoveryOptions() {
    return this.jobsService.publicDiscoveryOptions();
  }

  @Get()
  async findAll(
    @Query("q") query?: string,
    @Query("location") location?: string,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(20), ParseIntPipe) limit = 20,
    @Query("workplaceType") workplaceType?: string,
    @Query("employmentType") employmentType?: string,
    @Query("experience") experience?: string,
    @Query("company") company?: string,
    @Query("category") category?: string,
    @Query("industry") industry?: string,
    @Query("minimumSalary", new DefaultValuePipe(0), ParseIntPipe)
    minimumSalary = 0,
    @Query("maximumSalary", new ParseIntPipe({ optional: true }))
    maximumSalary?: number,
    @Query("salaryCurrency") salaryCurrency?: string,
    @Query("salaryPeriod") salaryPeriod?: string,
    @Query("freshnessDays", new DefaultValuePipe(0), ParseIntPipe)
    freshnessDays = 0,
    @Query("sort") sort?: string,
    @Query("skill") skill?: string,
  ) {
    const result = await this.jobsService.findAll({
      query,
      location,
      page,
      limit,
      workplaceType,
      employmentType,
      experience,
      company,
      category,
      industry,
      minimumSalary,
      maximumSalary,
      salaryCurrency,
      salaryPeriod,
      freshnessDays,
      sort,
      skill,
    });
    return {
      ...result,
      items: result.items.map(toPublicJobResponse),
    };
  }

  @Get(":id")
  async findOne(@Param("id", ParseIntPipe) id: number) {
    const job = await this.jobsService.findOne(id);
    if (!job) {
      throw new NotFoundException(`Job ${id} was not found`);
    }
    return toPublicJobResponse(job);
  }
}
