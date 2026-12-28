import {
  Column,
  Check,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from "typeorm";
import { User } from "./user.entity";

@Entity({ name: "candidate_resume_versions" })
@Index("IDX_candidate_resume_versions_user_created", ["userId", "createdAt"])
@Index(
  "UQ_candidate_resume_versions_user_sha256",
  ["userId", "contentSha256"],
  { unique: true, where: '"content_sha256" IS NOT NULL' },
)
@Check(
  "candidate_resume_versions_mime_type_check",
  `"mime_type" IN ('application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')`,
)
export class CandidateResumeVersion {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "user_id", type: "integer" })
  userId!: number;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "user_id" })
  user!: User;

  @Column({ name: "storage_path", type: "text", unique: true })
  storagePath!: string;

  @Column({ name: "file_name", length: 255 })
  fileName!: string;

  @Column({ name: "mime_type", length: 100 })
  mimeType!: string;

  @Column({ name: "parsed_text", type: "text", default: "" })
  parsedText!: string;

  @Column({ name: "content_sha256", type: "char", length: 64, nullable: true })
  contentSha256!: string | null;

  @Column({
    name: "content_hash_checked_at",
    type: "timestamptz",
    nullable: true,
  })
  contentHashCheckedAt!: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
