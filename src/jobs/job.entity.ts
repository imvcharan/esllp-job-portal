import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "jobs" })
export class Job {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ length: 160 })
  title!: string;

  @Column({ length: 120 })
  company!: string;

  @Column({ length: 120 })
  location!: string;

  @Column({ type: "varchar", length: 80, nullable: true })
  category!: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  industry!: string | null;

  @Column({ type: "jsonb", default: () => "'[]'::jsonb" })
  skills!: string[];

  @Column({
    name: "preferred_skills",
    type: "jsonb",
    default: () => "'[]'::jsonb",
  })
  preferredSkills!: string[];

  @Column({ name: "workplace_type", length: 20, default: "onsite" })
  workplaceType!: string;

  @Column({ name: "employment_type", length: 30, default: "full-time" })
  employmentType!: string;

  @Column({ name: "salary_min", type: "integer", nullable: true })
  salaryMin!: number | null;

  @Column({ name: "salary_max", type: "integer", nullable: true })
  salaryMax!: number | null;

  @Column({ name: "salary_currency", length: 3, default: "INR" })
  salaryCurrency!: string;

  @Column({ name: "salary_period", length: 10, default: "year" })
  salaryPeriod!: string;

  @Column({ name: "application_deadline", type: "date", nullable: true })
  applicationDeadline!: string | null;

  @Column({ name: "number_of_openings", type: "integer", default: 1 })
  numberOfOpenings!: number;

  @Column({ type: "varchar", length: 80, nullable: true })
  experience!: string | null;

  @Column({ type: "text", nullable: true })
  description!: string | null;

  @Column({
    name: "application_questions",
    type: "jsonb",
    default: () => "'[]'::jsonb",
  })
  applicationQuestions!: Array<{
    id: string;
    question: string;
    required: boolean;
    type?: "text" | "yes_no" | "single_choice";
    options?: string[];
    eligibilityCheck?: boolean;
    ineligibleAnswer?: string;
  }>;

  @Column({
    name: "required_documents",
    type: "jsonb",
    default: () => "'[]'::jsonb",
  })
  requiredDocuments!: Array<{
    id: string;
    label: string;
    required: boolean;
  }>;

  @Column({ name: "is_active", type: "boolean", default: true })
  isActive!: boolean;

  @Column({
    name: "moderation_status",
    type: "varchar",
    length: 20,
    default: "draft",
  })
  moderationStatus!: string;

  @Column({ name: "moderation_note", type: "text", nullable: true })
  moderationNote!: string | null;

  @Column({ name: "employer_user_id", type: "integer", nullable: true })
  employerUserId!: number | null;

  @Column({ name: "organization_id", type: "integer", nullable: true })
  organizationId!: number | null;

  @Column({
    name: "paid_posting_order_id",
    type: "integer",
    nullable: true,
  })
  paidPostingOrderId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "published_at", type: "timestamptz", nullable: true })
  publishedAt!: Date | null;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
