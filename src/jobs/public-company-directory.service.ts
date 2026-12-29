import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, SelectQueryBuilder } from "typeorm";
import { EmployerOrganization } from "../employers/organization.entity";
import {
  EmployerOrganizationMember,
  OrganizationMemberRole,
} from "../employers/organization-member.entity";
import { User, UserRole, EmployerApprovalStatus } from "../users/user.entity";
import { Job } from "./job.entity";

export interface PublicCompany {
  id: number;
  slug: string;
  name: string;
  industry: string | null;
  companySize: string | null;
  logoUrl: string | null;
  verificationStatus: string;
  openJobCount: number;
  updatedAt: Date;
}

@Injectable()
export class PublicCompanyDirectoryService {
  constructor(
    @InjectRepository(EmployerOrganization)
    private readonly organizations: Repository<EmployerOrganization>,
    @InjectRepository(Job)
    private readonly jobs: Repository<Job>,
  ) {}

  async findBySlug(slug: string): Promise<EmployerOrganization | null> {
    const row = await this.visibleCompaniesQuery()
      .andWhere("organization.slug = :slug", { slug })
      .select("organization.id", "id")
      .distinct(true)
      .getRawOne<{ id: number | string }>();
    return row ? this.organizations.findOneBy({ id: Number(row.id) }) : null;
  }

  async findById(id: number): Promise<EmployerOrganization | null> {
    const row = await this.visibleCompaniesQuery()
      .andWhere("organization.id = :id", { id })
      .select("organization.id", "id")
      .distinct(true)
      .getRawOne<{ id: number | string }>();
    return row ? this.organizations.findOneBy({ id: Number(row.id) }) : null;
  }

  async list(
    page = 1,
    limit = 12,
  ): Promise<{
    items: PublicCompany[];
    total: number;
    page: number;
    limit: number;
  }> {
    return this.listPage(page, limit, 50);
  }

  async sitemapPage(page: number, limit: number): Promise<PublicCompany[]> {
    const result = await this.listPage(page, limit, 50_000);
    return result.items;
  }

  private async listPage(
    page: number,
    limit: number,
    maximumLimit: number,
  ): Promise<{
    items: PublicCompany[];
    total: number;
    page: number;
    limit: number;
  }> {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(maximumLimit, Math.max(1, limit));
    const query = this.visibleCompaniesQuery();
    const [rows, total] = await Promise.all([
      query
        .clone()
        .select("organization.id", "id")
        .addSelect("organization.slug", "slug")
        .addSelect("organization.name", "name")
        .addSelect("organization.industry", "industry")
        .addSelect("organization.companySize", "companySize")
        .addSelect("organization.logoUrl", "logoUrl")
        .addSelect("organization.verificationStatus", "verificationStatus")
        .addSelect("organization.updatedAt", "updatedAt")
        .addSelect("COUNT(DISTINCT job.id)", "openJobCount")
        .groupBy("organization.id")
        .orderBy("COUNT(DISTINCT job.id)", "DESC")
        .addOrderBy("organization.name", "ASC")
        .skip((safePage - 1) * safeLimit)
        .take(safeLimit)
        .getRawMany<{
          id: number | string;
          slug: string;
          name: string;
          industry: string | null;
          companySize: string | null;
          logoUrl: string | null;
          verificationStatus: string;
          updatedAt: Date | string;
          openJobCount: number | string;
        }>(),
      query.clone().getCount(),
    ]);

    return {
      items: rows.map((row) => ({
        ...row,
        id: Number(row.id),
        openJobCount: Number(row.openJobCount),
        updatedAt: new Date(row.updatedAt),
      })),
      total,
      page: safePage,
      limit: safeLimit,
    };
  }

  async currentJobs(
    organizationId: number,
    page = 1,
    limit = 20,
  ): Promise<{ items: Job[]; total: number; page: number; limit: number }> {
    const safePage = Math.min(1_000_000, Math.max(1, page));
    const safeLimit = Math.min(50, Math.max(1, limit));
    const query = this.jobs
      .createQueryBuilder("job")
      .where("job.organizationId = :organizationId", { organizationId })
      .andWhere("job.isActive = true")
      .andWhere(
        "(job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
      )
      .orderBy("job.createdAt", "DESC")
      .addOrderBy("job.id", "DESC")
      .skip((safePage - 1) * safeLimit)
      .take(safeLimit);
    const [items, total] = await query.getManyAndCount();
    return { items, total, page: safePage, limit: safeLimit };
  }

  async potentialMatches(
    name: string,
    website: string,
  ): Promise<{ items: Pick<PublicCompany, "id" | "slug" | "name">[] }> {
    const compactName = name
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
    const normalizedName =
      Array.from(compactName).length >= 3 ? compactName : "";
    let host = "";
    if (website) {
      try {
        host = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
      } catch {
        host = "";
      }
    }
    if (!normalizedName && !host) return { items: [] };
    const query = this.visibleCompaniesQuery()
      .select("organization.id", "id")
      .addSelect("organization.slug", "slug")
      .addSelect("organization.name", "name")
      .distinct(true)
      .andWhere(
        `(
          (:normalizedName <> '' AND
            regexp_replace(lower(organization.name), '[^[:alnum:]]', '', 'g') = :normalizedName)
          OR (:host <> '' AND
            regexp_replace(
              lower(split_part(split_part(organization.website, '://', 2), '/', 1)),
              '^www\\.',
              ''
            ) = :host)
        )`,
        { normalizedName, host },
      )
      .orderBy("organization.name", "ASC")
      .take(5);
    const rows = await query.getRawMany<{
      id: number | string;
      slug: string;
      name: string;
    }>();
    return {
      items: rows.map((row) => ({
        id: Number(row.id),
        slug: row.slug,
        name: row.name,
      })),
    };
  }

  count(): Promise<number> {
    return this.visibleCompaniesQuery().getCount();
  }

  private visibleCompaniesQuery(): SelectQueryBuilder<EmployerOrganization> {
    return this.organizations
      .createQueryBuilder("organization")
      .innerJoin(
        EmployerOrganizationMember,
        "membership",
        "membership.organizationId = organization.id AND membership.role = :ownerRole AND membership.status = :memberStatus",
        {
          ownerRole: OrganizationMemberRole.OWNER,
          memberStatus: "active",
        },
      )
      .innerJoin(
        User,
        "owner",
        "owner.id = membership.userId AND owner.role = :employerRole AND owner.isActive = true AND owner.emailVerified = true AND owner.employerApprovalStatus = :approvalStatus",
        {
          employerRole: UserRole.EMPLOYER,
          approvalStatus: EmployerApprovalStatus.APPROVED,
        },
      )
      .innerJoin(
        Job,
        "job",
        "job.organizationId = organization.id AND job.isActive = true AND (job.applicationDeadline IS NULL OR job.applicationDeadline >= (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date)",
      );
  }
}
