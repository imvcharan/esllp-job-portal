const assert = require("node:assert/strict");
const { test } = require("node:test");
const { DefaultNamingStrategy, getMetadataArgsStorage } = require("typeorm");
const { ContentEntry } = require("../dist/content/content-entry.entity.js");

test("content entity column names match the content_entries migration", () => {
  const namingStrategy = new DefaultNamingStrategy();
  const columnNames = getMetadataArgsStorage()
    .columns.filter((column) => column.target === ContentEntry)
    .map((column) =>
      namingStrategy.columnName(column.propertyName, column.options.name, []),
    )
    .sort();

  assert.deepEqual(columnNames, [
    "author_name",
    "banner_placement",
    "body",
    "category",
    "created_at",
    "created_by_user_id",
    "cta_label",
    "cta_url",
    "id",
    "image_alt",
    "image_url",
    "is_published",
    "published_at",
    "review_status",
    "reviewed_at",
    "reviewed_by_user_id",
    "seo_description",
    "seo_title",
    "slug",
    "summary",
    "tags",
    "title",
    "type",
    "updated_at",
    "updated_by_user_id",
  ]);
});
