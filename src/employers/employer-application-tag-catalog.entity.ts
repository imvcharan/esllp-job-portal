import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";
import { EmployerOrganization } from "./organization.entity";

@Entity({ name: "employer_application_tag_catalog" })
@Index("UQ_employer_application_tag_catalog", ["organizationId", "label"], {
  unique: true,
})
export class EmployerApplicationTagCatalog {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "organization_id", type: "integer" })
  organizationId!: number;

  @ManyToOne(() => EmployerOrganization, { onDelete: "CASCADE" })
  @JoinColumn({ name: "organization_id" })
  organization!: EmployerOrganization;

  @Column({ length: 40 })
  label!: string;

  @Column({ length: 7, default: "#6e56cf" })
  color!: string;

  @CreateDateColumn({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamptz" })
  updatedAt!: Date;
}
