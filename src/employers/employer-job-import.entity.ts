import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "employer_job_import_batches" })
@Index("UQ_employer_job_import_batch_key", ["organizationId", "batchKey"], {
  unique: true,
})
export class EmployerJobImportBatch {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "batch_key", type: "varchar", length: 80 })
  batchKey!: string;

  @Column({ name: "requested_by_user_id", type: "integer" })
  requestedByUserId!: number;

  @Column({ type: "varchar", length: 20, default: "processing" })
  status!: "processing" | "completed" | "failed";

  @Column({ name: "row_results", type: "jsonb", default: () => "'[]'::jsonb" })
  rowResults!: Array<{
    row: number;
    jobId: number | null;
    status: "imported" | "failed";
    error?: string;
  }>;

  @Column({ name: "file_sha256", type: "char", length: 64, nullable: true })
  fileSha256!: string | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
