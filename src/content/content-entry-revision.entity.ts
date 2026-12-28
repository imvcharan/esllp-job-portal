import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from "typeorm";
import {
  BannerPlacement,
  ContentReviewStatus,
  ContentType,
} from "./content-entry.entity";

@Entity("content_entry_revisions")
@Index("UQ_content_entry_revisions_version", ["contentEntryId", "version"], {
  unique: true,
})
export class ContentEntryRevision {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: "content_entry_id", type: "integer" })
  contentEntryId!: number;

  @Column({ type: "integer" })
  version!: number;

  @Column({
    type: "enum",
    enum: ContentType,
    enumName: "content_entries_type_enum",
  })
  type!: ContentType;

  @Column({ type: "varchar", length: 120 })
  slug!: string;

  @Column({ type: "varchar", length: 200 })
  title!: string;

  @Column({ type: "text", nullable: true })
  summary!: string | null;

  @Column({ type: "text" })
  body!: string;

  @Column({ type: "varchar", length: 80, nullable: true })
  category!: string | null;

  @Column({ name: "author_name", type: "varchar", length: 120, nullable: true })
  authorName!: string | null;

  @Column({ type: "text", array: true, default: () => "ARRAY[]::text[]" })
  tags!: string[];

  @Column({ name: "seo_title", type: "varchar", length: 200, nullable: true })
  seoTitle!: string | null;

  @Column({
    name: "seo_description",
    type: "varchar",
    length: 300,
    nullable: true,
  })
  seoDescription!: string | null;

  @Column({ name: "review_status", type: "varchar", length: 20 })
  reviewStatus!: ContentReviewStatus;

  @Column({ name: "reviewed_by_user_id", type: "integer", nullable: true })
  reviewedByUserId!: number | null;

  @Column({ name: "reviewed_at", type: "timestamp", nullable: true })
  reviewedAt!: Date | null;

  @Column({
    name: "banner_placement",
    type: "varchar",
    length: 40,
    nullable: true,
  })
  bannerPlacement!: BannerPlacement | null;

  @Column({ name: "image_url", type: "varchar", length: 2048, nullable: true })
  imageUrl!: string | null;

  @Column({ name: "image_alt", type: "varchar", length: 300, nullable: true })
  imageAlt!: string | null;

  @Column({ name: "cta_label", type: "varchar", length: 100, nullable: true })
  ctaLabel!: string | null;

  @Column({ name: "cta_url", type: "varchar", length: 2048, nullable: true })
  ctaUrl!: string | null;

  @Column({ name: "is_published", type: "boolean" })
  isPublished!: boolean;

  @Column({ name: "published_at", type: "timestamp", nullable: true })
  publishedAt!: Date | null;

  @Column({ name: "created_by_user_id", type: "integer", nullable: true })
  createdByUserId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamp" })
  createdAt!: Date;
}
