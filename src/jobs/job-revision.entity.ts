import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from "typeorm";

@Entity({ name: "job_revisions" })
@Unique("UQ_job_revisions_job_revision", ["jobId", "revisionNumber"])
@Index("IDX_job_revisions_job_created", ["jobId", "createdAt"])
export class JobRevision {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "job_id", type: "integer" })
  jobId!: number;

  @Column({ name: "revision_number", type: "integer" })
  revisionNumber!: number;

  @Column({ name: "actor_user_id", type: "integer", nullable: true })
  actorUserId!: number | null;

  @Column({ type: "varchar", length: 40 })
  action!: string;

  @Column({ type: "jsonb" })
  snapshot!: Record<string, unknown>;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
