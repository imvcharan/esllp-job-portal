import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from "typeorm";

@Entity({ name: "employer_commercial_products" })
@Check(
  "employer_commercial_products_amount_check",
  `"amount_paise" IS NULL OR "amount_paise" > 0`,
)
@Check(
  "employer_commercial_products_enabled_amount_check",
  `"enabled" = false OR "amount_paise" IS NOT NULL`,
)
export class EmployerCommercialProduct {
  @PrimaryColumn({ type: "varchar", length: 60 })
  key!: string;

  @Column({ type: "varchar", length: 100 })
  name!: string;

  @Column({ type: "varchar", length: 500 })
  description!: string;

  @Column({ name: "amount_paise", type: "integer", nullable: true })
  amountPaise!: number | null;

  @Column({ type: "boolean", default: false })
  enabled!: boolean;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
