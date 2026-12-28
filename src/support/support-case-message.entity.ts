import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";

@Entity({ name: "support_case_messages" })
@Index("IDX_support_case_messages_case_created", ["caseId", "createdAt"])
export class SupportCaseMessage {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "case_id", type: "integer" })
  caseId!: number;

  @Column({ name: "sender_user_id", type: "integer", nullable: true })
  senderUserId!: number | null;

  @Column({ name: "is_internal", type: "boolean", default: false })
  isInternal!: boolean;

  @Column({ type: "text" })
  body!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;
}
