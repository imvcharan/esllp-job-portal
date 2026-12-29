import {
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Column,
} from "typeorm";

@Entity({ name: "employer_company_verification_documents" })
@Index("IDX_employer_company_verification_documents_request", [
  "requestId",
  "createdAt",
])
export class EmployerCompanyVerificationDocument {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "request_id", type: "integer" })
  requestId!: number;

  @Column({ name: "uploaded_by_user_id", type: "integer" })
  uploadedByUserId!: number;

  @Column({ name: "storage_path", type: "text", unique: true })
  storagePath!: string;

  @Column({ name: "original_name", type: "varchar", length: 255 })
  originalName!: string;

  @Column({ name: "content_type", type: "varchar", length: 100 })
  contentType!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
