import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "employer_commercial_orders" })
@Check(
  "employer_commercial_orders_payment_status_check",
  `"payment_status" IN ('pending', 'paid')`,
)
@Check(
  "employer_commercial_orders_status_check",
  `"status" IN ('open', 'expired', 'fulfilling', 'completed', 'action_required')`,
)
@Check(
  "employer_commercial_orders_amount_check",
  `"amount_paise" > 0 AND "currency" = 'INR'`,
)
@Index("IDX_employer_commercial_orders_org_created", [
  "organizationId",
  "createdAt",
])
export class EmployerCommercialOrder {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index({ unique: true })
  @Column({ name: "razorpay_order_id", type: "varchar", length: 100 })
  razorpayOrderId!: string;

  @Index({ unique: true })
  @Column({
    name: "razorpay_payment_id",
    type: "varchar",
    length: 100,
    nullable: true,
  })
  razorpayPaymentId!: string | null;

  @Column({ name: "invoice_id", type: "varchar", length: 100, nullable: true })
  invoiceId!: string | null;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @Column({ name: "requester_user_id", type: "integer", nullable: true })
  requesterUserId!: number | null;

  @Column({ name: "product_key", type: "varchar", length: 60 })
  productKey!: string;

  @Column({ name: "product_name", type: "varchar", length: 100 })
  productName!: string;

  @Column({ name: "amount_paise", type: "integer" })
  amountPaise!: number;

  @Column({ type: "varchar", length: 3, default: "INR" })
  currency!: string;

  @Column({ name: "payment_status", type: "varchar", length: 20, default: "pending" })
  paymentStatus!: "pending" | "paid";

  @Column({ type: "varchar", length: 24, default: "open" })
  status!: "open" | "expired" | "fulfilling" | "completed" | "action_required";

  @Column({ name: "fulfillment_note", type: "varchar", length: 500, nullable: true })
  fulfillmentNote!: string | null;

  @Column({ name: "job_id", type: "integer", nullable: true })
  jobId!: number | null;

  @Column({ name: "placement_type", type: "varchar", length: 20, nullable: true })
  placementType!: "homepage" | "search" | "email" | null;

  @Column({ name: "starts_at", type: "timestamptz", nullable: true })
  startsAt!: Date | null;

  @Column({ name: "ends_at", type: "timestamptz", nullable: true })
  endsAt!: Date | null;

  @Column({ name: "expires_at", type: "timestamptz" })
  expiresAt!: Date;

  @Column({ name: "paid_at", type: "timestamptz", nullable: true })
  paidAt!: Date | null;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
