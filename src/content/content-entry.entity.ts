import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

export enum ContentType {
  PAGE = "page",
  FAQ = "faq",
  BLOG = "blog",
  BANNER = "banner",
}

export enum ContentReviewStatus {
  DRAFT = "draft",
  IN_REVIEW = "in_review",
  APPROVED = "approved",
  PUBLISHED = "published",
}

export enum BannerPlacement {
  HOME_HERO = "home_hero",
  HOME_INLINE = "home_inline",
  JOBS_HEADER = "jobs_header",
  CANDIDATE_DASHBOARD = "candidate_dashboard",
  EMPLOYER_DASHBOARD = "employer_dashboard",
}

@Entity("content_entries")
@Index("IDX_content_entries_type_published", ["type", "isPublished"])
@Index("UQ_content_entries_slug", ["slug"], { unique: true })
export class ContentEntry {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "enum", enum: ContentType })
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

  @Column({ name: "review_status", type: "enum", enum: ContentReviewStatus })
  reviewStatus!: ContentReviewStatus;

  @Column({ name: "reviewed_by_user_id", type: "integer", nullable: true })
  reviewedByUserId!: number | null;

  @Column({ name: "reviewed_at", type: "timestamp", nullable: true })
  reviewedAt!: Date | null;

  @Column({
    name: "banner_placement",
    type: "enum",
    enum: BannerPlacement,
    enumName: "content_entries_banner_placement_enum",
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

  @Column({ name: "is_published", type: "boolean", default: false })
  isPublished!: boolean;

  @Column({ name: "published_at", type: "timestamp", nullable: true })
  publishedAt!: Date | null;

  @Column({ name: "created_by_user_id", type: "integer", nullable: true })
  createdByUserId!: number | null;

  @Column({ name: "updated_by_user_id", type: "integer", nullable: true })
  updatedByUserId!: number | null;

  @CreateDateColumn({ name: "created_at", type: "timestamp" })
  createdAt!: Date;

  @UpdateDateColumn({ name: "updated_at", type: "timestamp" })
  updatedAt!: Date;
}
