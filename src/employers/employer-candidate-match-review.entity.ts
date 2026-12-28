import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "employer_candidate_match_reviews" })
@Index(
  "UQ_employer_candidate_match_reviews_organization_job_candidate",
  ["organizationId", "jobId", "candidateUserId"],
  { unique: true },
)
export class EmployerCandidateMatchReview {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "job_id", type: "integer" })
  jobId!: number;

  @Column({ name: "candidate_user_id", type: "integer" })
  candidateUserId!: number;

  @Column({ name: "reviewer_user_id", type: "integer", nullable: true })
  reviewerUserId!: number | null;

  @Column({ type: "varchar", length: 20 })
  decision!: "reviewed" | "follow_up" | "not_relevant";

  @Column({ type: "varchar", length: 500 })
  reason!: string;

  @Column({ type: "varchar", length: 40, default: "local-rules-v1" })
  algorithm!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
