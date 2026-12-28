import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

export type EmployerCommercialRequestType =
  | "employer_branding"
  | "agency_plan"
  | "managed_hiring"
  | "enterprise_integration";

export type EmployerCommercialRequestStatus =
  | "submitted"
  | "reviewing"
  | "quoted"
  | "accepted"
  | "in_progress"
  | "fulfilled"
  | "declined"
  | "cancelled";

@Entity({ name: "employer_commercial_requests" })
@Check(
  "employer_commercial_requests_type_check",
  `"request_type" IN ('employer_branding', 'agency_plan', 'managed_hiring', 'enterprise_integration')`,
)
@Check(
  "employer_commercial_requests_status_check",
  `"status" IN ('submitted', 'reviewing', 'quoted', 'accepted', 'in_progress', 'fulfilled', 'declined', 'cancelled')`,
)
@Check(
  "employer_commercial_requests_quote_check",
  `"quoted_amount_paise" IS NULL OR "quoted_amount_paise" > 0`,
)
export class EmployerCommercialRequest {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "requested_by_user_id", type: "integer" })
  requestedByUserId!: number;

  @Column({ name: "request_type", type: "varchar", length: 40 })
  requestType!: EmployerCommercialRequestType;

  @Column({ type: "varchar", length: 160 })
  title!: string;

  @Column({ type: "text" })
  details!: string;

  @Column({ type: "varchar", length: 24, default: "submitted" })
  status!: EmployerCommercialRequestStatus;

  @Column({ name: "quoted_amount_paise", type: "integer", nullable: true })
  quotedAmountPaise!: number | null;

  @Column({ name: "quote_expires_at", type: "timestamptz", nullable: true })
  quoteExpiresAt!: Date | null;

  @Column({ name: "customer_note", type: "varchar", length: 1000, nullable: true })
  customerNote!: string | null;

  @Column({ name: "internal_note", type: "text", nullable: true })
  internalNote!: string | null;

  @Column({ name: "assigned_admin_user_id", type: "integer", nullable: true })
  assignedAdminUserId!: number | null;

  @Column({ name: "quoted_at", type: "timestamptz", nullable: true })
  quotedAt!: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
