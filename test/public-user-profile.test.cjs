const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  PublicUserProfileController,
} = require("../dist/users/public-user-profile.controller.js");
const { UserRole } = require("../dist/users/user.entity.js");

function response() {
  return {
    body: "",
    type(value) {
      this.contentType = value;
      return this;
    },
    set(name, value) {
      this.headers = { ...(this.headers || {}), [name]: value };
      return this;
    },
    send(value) {
      this.body = value;
      return this;
    },
  };
}

test("public candidate profiles show opted-in career details but never salary preferences", async () => {
  const controller = new PublicUserProfileController(
    {
      findOneBy: async () => ({
        id: 8,
        username: "candidate",
        displayName: "Candidate",
        isActive: true,
        role: UserRole.CANDIDATE,
      }),
    },
    {
      findOneBy: async () => ({
        publicProfileEnabled: true,
        headline: "Designer",
        location: "Pune",
        summary: "Experienced designer",
        skills: '["Figma"]',
        experience: [],
        education: [
          {
            qualification: "Master of Design",
            institution: "Example Institute",
            fieldOfStudy: "Interaction Design",
            startDate: "2020-06",
            endDate: "2022-05",
            description: "Graduated with distinction.",
          },
        ],
        certifications: [
          {
            name: "Accessibility specialist",
            issuer: "Example Board",
            issueDate: "2024-01",
            credentialUrl: "https://credentials.example.test/123",
          },
          {
            name: "Unsafe legacy credential",
            issuer: "",
            issueDate: "",
            credentialUrl: "javascript:alert(1)",
          },
        ],
        links: {},
        salaryPreferences: { minimum: 9_000_000 },
        phone: "+15551234567",
        resumePath: "private/candidate.pdf",
      }),
    },
    {},
  );
  const result = response();

  await controller.byUsername("candidate", result);

  assert.match(result.body, /Interaction Design/);
  assert.match(result.body, /2020-06 – 2022-05/);
  assert.match(result.body, /Graduated with distinction/);
  assert.match(result.body, /Accessibility specialist/);
  assert.match(result.body, /https:\/\/credentials\.example\.test\/123/);
  assert.doesNotMatch(result.body, /javascript:alert/);
  assert.doesNotMatch(result.body, /9000000|15551234567|private\/candidate\.pdf/);
  assert.match(result.body, /salary preferences.*not displayed/);
  assert.equal(result.headers["Cache-Control"], "private, no-store");
});
