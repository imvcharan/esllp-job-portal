const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  NotificationTemplatesService,
} = require("../dist/notifications/notification-templates.service.js");

test("email templates interpolate only the selected template values", async () => {
  const service = Object.create(NotificationTemplatesService.prototype);
  service.dataSource = {
    query: async () => [
      {
        subject: "Application update: {{jobTitle}}",
        body: "Your application at {{company}} changed.",
      },
    ],
  };

  assert.deepEqual(
    await service.render("application_status", {
      jobTitle: "Engineer",
      company: "Example",
      status: "interview",
    }),
    {
      subject: "Application update: Engineer",
      body: "Your application at Example changed.",
    },
  );
});

test("email template updates validate placeholders and record audited changes", async () => {
  const service = Object.create(NotificationTemplatesService.prototype);
  const updates = [];
  const auditEvents = [];
  service.dataSource = {
    transaction: async (callback) =>
      callback({
        query: async (sql, parameters) => {
          if (sql.includes("SELECT version")) return [{ version: 1 }];
          if (sql.includes("UPDATE notification_email_templates")) {
            updates.push(parameters);
            return [{
              key: parameters[0],
              subject: parameters[1],
              body: parameters[2],
              customized: true,
              version: 2,
              updatedAt: new Date(),
            }];
          }
          return [];
        },
      }),
  };
  service.auditService = {
    record: async (event) => auditEvents.push(event),
  };
  const actor = { id: 9 };

  await assert.rejects(
    service.update(
      "login_code",
      "Your code",
      "Use {{unexpected}}",
      "Review copy",
      actor,
    ),
    /Unsupported placeholder/,
  );
  await assert.rejects(
    service.update(
      "login_code",
      "Sign-in ready",
      "Your one-time code is ready.",
      "Remove a required placeholder",
      actor,
    ),
    /Missing required placeholders: \{\{code\}\}/,
  );
  assert.equal(updates.length, 0);

  const updated = await service.update(
    "login_code",
    "Sign-in {{code}}",
    "Your one-time code is {{code}}.",
    "Updated sign-in instructions",
    actor,
  );
  assert.equal(updated.customized, true);
  assert.equal(updated.version, 2);
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].action, "notification_template.updated");
  assert.deepEqual(updates[0], [
    "login_code",
    "Sign-in {{code}}",
    "Your one-time code is {{code}}.",
    actor.id,
  ]);
});

test("email template preview explicitly reports missing required values and preserves plain text", async () => {
  const service = Object.create(NotificationTemplatesService.prototype);
  service.dataSource = {
    query: async () => [{
      subject: "Application update: {{jobTitle}}",
      body: "Your application at {{company}} changed.",
    }],
  };
  const preview = await service.preview(
    "application_status",
    { jobTitle: "<b>Engineer</b>" },
  );
  assert.equal(preview.subject, "Application update: <b>Engineer</b>");
  assert.equal(preview.body, "Your application at {{company}} changed.");
  assert.deepEqual(preview.missingPlaceholders, ["status"]);
  assert.deepEqual(preview.missingValues, ["company"]);
});
