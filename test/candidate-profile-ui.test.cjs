const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

function applicationScript() {
  const script = readFileSync("public/app.js", "utf8");
  assert.ok(script, "main application script exists");
  return script;
}

test("candidate profile script parses after profile and resume-builder updates", () => {
  const source = ts.createSourceFile(
    "public/index.html.script.js",
    applicationScript(),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.deepEqual(source.parseDiagnostics, []);
});

test("candidate profile preserves drafts during file actions and supports explicit salary clearing", () => {
  const script = applicationScript();

  assert.match(script, /function captureCandidateProfileDraft\(\)/);
  assert.match(script, /function restoreCandidateProfileDraft\(draft\)/);
  assert.match(script, /restoreCandidateProfileDraft\(profileDraft\)/);
  assert.match(script, /preferredLocations,/);
  assert.match(
    script,
    /minimum: salaryMinimum \? Number\(salaryMinimum\) : null/,
  );
  assert.match(
    script,
    /maximum: salaryMaximum \? Number\(salaryMaximum\) : null/,
  );
  assert.match(script, /Based on 11 core profile sections/);
  assert.match(script, /data-profile-version="\$\{escapeHtml\(profile\.profileVersion \?\? ""\)\}"/);
  assert.match(script, /expectedProfileVersion: profile\.profileVersion \?\? null/);
});

test("career history can be reordered and removal controls have unique accessible names", () => {
  const script = applicationScript();

  assert.match(script, /data-move-experience="up"/);
  assert.match(script, /renumberProfileEntries\("experience"\)/);
  assert.match(script, /aria-label="Remove experience \$\{index \+ 1\}"/);
  assert.match(script, /aria-label="Remove education \$\{index \+ 1\}"/);
  assert.match(script, /aria-label="Remove certification \$\{index \+ 1\}"/);
  assert.match(script, /renumberProfileEntries\("certification"\)/);
  assert.match(script, /No \$\{label\} added yet/);
  assert.match(script, /updateExperienceOrderControls\(\)/);
  assert.match(script, /careerEntryError\(experience, education\)/);
});

test("resume builder previews current edits, supports section ordering, links, and truthful dates", () => {
  const script = applicationScript();

  assert.match(script, /data-resume-builder-preview/);
  assert.match(script, /data-move-resume-section/);
  assert.match(script, /function updateResumeBuilderPreview\(\)/);
  assert.match(script, /function downloadCandidateResume\(\)/);
  assert.match(script, /data-download-resume/);
  assert.match(script, /profile\.resumeBuilder\?\.includeEmail === true/);
  assert.match(script, /profile\.resumeBuilder\?\.includePhone === true/);
  assert.match(script, /function safeResumeUrl\(value\)/);
  assert.match(
    script,
    /item\.current \? "Present" : item\.end \? formatResumeMonth/,
  );
  assert.doesNotMatch(script, /item\.end \|\| "Present"/);
  assert.match(script, /End date not provided/);
});

test("candidate resume UI explains terminal scan failures and does not offer unsafe restore", () => {
  const script = applicationScript();

  assert.match(script, /resumeScanStatus === "failed"/);
  assert.match(script, /version\.scanStatus !== "clean"/);
});
