import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "candidate_recommendation_feedback" })
@Index(
  "UQ_candidate_recommendation_feedback_candidate_job_algorithm",
  ["candidateUserId", "jobId", "algorithm"],
  { unique: true },
)
export class CandidateRecommendationFeedback {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "candidate_user_id", type: "integer" })
  candidateUserId!: number;

  @Column({ name: "job_id", type: "integer" })
  jobId!: number;

  @Column({ type: "boolean" })
  helpful!: boolean;

  @Column({ type: "varchar", length: 40, default: "rules-v1" })
  algorithm!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
