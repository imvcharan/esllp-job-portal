import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

export enum SupportCaseStatus {
  OPEN = "open",
  IN_PROGRESS = "in_progress",
  WAITING_FOR_USER = "waiting_for_user",
  RESOLVED = "resolved",
  CLOSED = "closed",
}

@Entity({ name: "support_cases" })
@Index("IDX_support_cases_requester_updated", ["requesterUserId", "updatedAt"])
@Index("IDX_support_cases_status_updated", ["status", "updatedAt"])
export class SupportCase {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "requester_user_id", type: "integer" })
  requesterUserId!: number;

  @Column({ length: 160 })
  subject!: string;

  @Column({ length: 40 })
  category!: string;

  @Column({ type: "varchar", length: 20, default: SupportCaseStatus.OPEN })
  status!: SupportCaseStatus;

  @Column({ type: "varchar", length: 20, default: "normal" })
  priority!: "normal" | "high";

  @Column({ name: "assigned_to_user_id", type: "integer", nullable: true })
  assignedToUserId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
