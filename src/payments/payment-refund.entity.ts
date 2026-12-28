import { Check, Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from "typeorm";

export type PaymentRefundStatus =
  | "pending"
  | "approved"
  | "processing"
  | "rejected"
  | "processed"
  | "failed";

@Entity({ name: "payment_refunds" })
@Check(
  "payment_refunds_payment_source_check",
  `"payment_source" IN ('candidate', 'employer', 'commercial')`,
)
@Check("payment_refunds_amount_paise_check", `"amount_paise" > 0`)
@Check(
  "payment_refunds_status_check",
  `"status" IN ('pending', 'approved', 'processing', 'rejected', 'processed', 'failed')`,
)
export class PaymentRefund {
  @PrimaryGeneratedColumn() id!: number;
  @Column({ name: "payment_source", type: "varchar", length: 20 }) paymentSource!: "candidate" | "employer" | "commercial";
  @Column({ name: "payment_reference", length: 100 }) paymentReference!: string;
  @Column({ name: "requester_user_id", type: "integer", nullable: true }) requesterUserId!: number | null;
  @Column({ name: "amount_paise", type: "integer" }) amountPaise!: number;
  @Column({ length: 1000 }) reason!: string;
  @Column({ length: 20, type: "varchar", default: "pending" }) status!: PaymentRefundStatus;
  @Column({ name: "provider_refund_id", type: "varchar", length: 100, nullable: true }) providerRefundId!: string | null;
  @Column({ name: "provider_receipt", type: "varchar", length: 40, nullable: true }) providerReceipt!: string | null;
  @Column({ name: "processing_error", type: "varchar", length: 500, nullable: true }) processingError!: string | null;
  @Column({ name: "reviewed_by_user_id", type: "integer", nullable: true }) reviewedByUserId!: number | null;
  @Column({ name: "review_note", type: "varchar", length: 1000, nullable: true }) reviewNote!: string | null;
  @Column({ name: "processed_at", type: "timestamptz", nullable: true }) processedAt!: Date | null;
  @CreateDateColumn({ name: "created_at", type: "timestamptz" }) createdAt!: Date;
  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" }) updatedAt!: Date;
}
