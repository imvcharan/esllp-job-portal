import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
} from "typeorm";

export type CompanyVerificationRequestStatus =
  "pending" | "verified" | "rejected" | "superseded";

@Entity({ name: "employer_company_verification_requests" })
@Index("IDX_employer_company_verification_requests_org", [
  "organizationId",
  "createdAt",
])
export class EmployerCompanyVerificationRequest {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "legal_name", type: "varchar", length: 180 })
  legalName!: string;

  @Column({ name: "registration_number", type: "varchar", length: 100 })
  registrationNumber!: string;

  @Column({ type: "varchar", length: 100 })
  jurisdiction!: string;

  @Column({
    name: "evidence_url",
    type: "varchar",
    length: 500,
    nullable: true,
  })
  evidenceUrl!: string | null;

  @Column({ type: "text", nullable: true })
  details!: string | null;

  @Column({ type: "varchar", length: 20, default: "pending" })
  status!: CompanyVerificationRequestStatus;

  @Column({ name: "review_note", type: "text", nullable: true })
  reviewNote!: string | null;

  @Column({ name: "requested_by_user_id", type: "integer", nullable: true })
  requestedByUserId!: number | null;

  @Column({ name: "reviewed_by_user_id", type: "integer", nullable: true })
  reviewedByUserId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "reviewed_at", type: "timestamptz", nullable: true })
  reviewedAt!: Date | null;
}
