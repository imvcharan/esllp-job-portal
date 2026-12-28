import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
  Check,
  UpdateDateColumn,
} from "typeorm";

export enum CandidateDeletionRequestStatus {
  OPEN = "open",
  REVIEWING = "reviewing",
  DEFERRED = "deferred",
  APPROVED = "approved",
  SCHEDULED = "scheduled",
  COMPLETED = "completed",
  CANCELLED = "cancelled",
}

@Entity({ name: "candidate_deletion_requests" })
@Index("IDX_candidate_deletion_requests_status_created", [
  "status",
  "createdAt",
])
@Index(
  "IDX_candidate_deletion_requests_scheduled_due",
  ["scheduledFor", "id"],
  {
    where: `"status" = 'scheduled'`,
  },
)
@Check(
  "candidate_deletion_requests_status_check",
  `"status" IN ('open', 'reviewing', 'deferred', 'approved', 'scheduled', 'completed', 'cancelled')`,
)
export class CandidateDeletionRequest {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "requester_user_id", type: "integer", nullable: true })
  requesterUserId!: number | null;

  @Column({
    type: "varchar",
    length: 20,
    default: CandidateDeletionRequestStatus.OPEN,
  })
  status!: CandidateDeletionRequestStatus;

  @Column({ type: "text", nullable: true })
  details!: string | null;

  @Column({
    name: "review_note",
    type: "varchar",
    length: 1000,
    nullable: true,
  })
  reviewNote!: string | null;

  @Column({ name: "reviewed_by_user_id", type: "integer", nullable: true })
  reviewedByUserId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;

  @Column({ name: "scheduled_for", type: "timestamptz", nullable: true })
  scheduledFor!: Date | null;

  @Column({ name: "completed_at", type: "timestamptz", nullable: true })
  completedAt!: Date | null;

  @Column({ name: "processing_attempts", type: "integer", default: 0 })
  processingAttempts!: number;

  @Column({ name: "next_attempt_at", type: "timestamptz", nullable: true })
  nextAttemptAt!: Date | null;

  @Column({
    name: "last_processing_error",
    type: "varchar",
    length: 100,
    nullable: true,
  })
  lastProcessingError!: string | null;
}
