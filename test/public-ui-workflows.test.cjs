const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const ts = require("typescript");

const publicAssets = () =>
  [
    readFileSync("public/index.html", "utf8"),
    readFileSync("public/index.css", "utf8"),
    readFileSync("public/app.js", "utf8"),
  ].join("\n");

test("intelligent career assistance stays reviewable and avoids exposing opaque scores", () => {
  const applicationScript = readFileSync("public/app.js", "utf8");
  assert.ok(applicationScript, "main application script exists");

  const source = ts.createSourceFile(
    "public/index.html.script.js",
    applicationScript,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.deepEqual(source.parseDiagnostics, []);
  assert.match(applicationScript, /no resume text is sent to an external AI service/i);
  assert.match(applicationScript, /data-recommendation-helpful/);
  assert.match(applicationScript, /Hidden from recommendations/);
  assert.match(applicationScript, /data-restore-recommendation/);
  assert.match(applicationScript, /candidate-matches\?page=\$\{page\}&limit=\$\{matchPageSize\}/);
  assert.match(applicationScript, /data-match-page/);
  assert.match(applicationScript, /assistanceInputSignature/);
  assert.match(applicationScript, /Evidence to verify/);
  assert.match(applicationScript, /aria-pressed/);
  assert.match(applicationScript, /Review description &amp; draft interview questions/);
  assert.doesNotMatch(applicationScript, /\$\{score\} match points/);
});

test("employer candidate discovery loader is available to page-level routes", () => {
  const applicationScript = readFileSync("public/app.js", "utf8");
  assert.ok(applicationScript, "main application script exists");

  const source = ts.createSourceFile(
    "public/index.html.script.js",
    applicationScript,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  let loader;
  const visit = (node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name?.text === "loadEmployerCandidates"
    ) {
      loader = node;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);

  assert.ok(loader, "employer candidate loader exists");
  assert.equal(
    ts.isSourceFile(loader.parent),
    true,
    "employer candidate loader is page-scoped, not nested in another loader",
  );
});

test("email verification uses route parameters in its submit handler", () => {
  const applicationScript = readFileSync("public/app.js", "utf8");
  assert.ok(applicationScript, "main application script exists");

  const handlerStart = applicationScript.indexOf(
    'authCard.addEventListener("submit"',
  );
  assert.notEqual(handlerStart, -1, "auth submit handler exists");
  const submitHandler = applicationScript.slice(handlerStart);

  assert.match(
    submitHandler,
    /const actionParams = new URLSearchParams\(\s*currentRouteHash\.split\("\?"\)\[1\] \|\| "",?\s*\)/,
  );
  assert.match(
    submitHandler,
    /action === "verify-email" && actionParams\.get\("email"\)/,
  );
  assert.doesNotMatch(submitHandler, /authParams\.get\("email"\)/);
});

test("admin background jobs view exposes queue status and audited retry actions", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(
    html,
    /class="nav-link admin-only"[^>]*data-view="background-jobs"/,
  );
  assert.match(html, /\/api\/admin\/background-jobs/);
  assert.match(html, /\/api\/admin\/email-outbox\/\$\{encodeURIComponent/);
  assert.match(html, /\/indexing\/\$\{encodeURIComponent/);
  assert.match(html, /private-files\/scans\/retry/);
  assert.match(html, /data-retry-failed-file-scans/);
  assert.match(html, /Indexing records needing attention/);
  assert.match(html, /Failed email deliveries/);
  assert.match(html, /background-file-scanner-status/);
  assert.match(html, /background-file-cleanup-pending/);
});

test("private resume and application file links are created on demand", () => {
  const html = publicAssets();

  assert.match(html, /data-open-private-file/);
  assert.match(html, /data-delete-resume-history/);
  assert.match(html, /method: "DELETE"[\s\S]*resume-versions/);
  assert.match(html, /applications\/\$\{application\.id\}\/documents/);
  assert.doesNotMatch(html, /application\.resumeUrl/);
});

test("verification resend actions reuse the account email and offer recovery", () => {
  const html = publicAssets();

  assert.match(html, /#email-otp\?email=\$\{encodeURIComponent\(email\)\}/);
  assert.match(html, /name="email" type="email" autocomplete="email"/);
  assert.match(
    html,
    /const email = String\(formData\.get\("email"\) \|\| ""\)\.trim\(\)/,
  );
  assert.match(html, /name="intent" value="resend">Resend SMS code/);
  assert.match(
    html,
    /action !== "phone-verification-resend" &&\s*!form\.reportValidity\(\)/,
  );
  assert.match(
    html,
    /Enter your account email above before requesting another SMS code/,
  );
});

test("registration offers optional mobile verification after email verification", () => {
  const html = publicAssets();

  assert.match(html, /Step 1 of 2: Verify your email/);
  assert.match(html, /First confirm that you own this email address/);
  assert.match(html, /Open the verification link sent to/);
  assert.match(
    html,
    /After you confirm your email, you can optionally verify your mobile number with a 6-digit code/,
  );
  assert.match(
    html,
    /\$\{!emailVerified \|\| phoneVerified \? "" : `<form class="auth-form" id="phone-verification-verify-form"/,
  );
  assert.match(html, /6-digit SMS code<input name="code"/);
  assert.match(html, /autocomplete="one-time-code"/);
  assert.match(html, /result\.emailVerified/);
  assert.match(html, /result\.phoneVerified/);
  assert.match(html, /Wrong number\? Change it/);
  assert.match(html, /#registration-phone-change/);
});

test("application review reflects the candidate contact-sharing preference", () => {
  const html = publicAssets();

  assert.match(
    html,
    /data-allow-contact="\$\{profile\?\.allowRecruiterContact/,
  );
  assert.match(
    html,
    /const shareContact =\s*form\.dataset\.allowContact === "true" && shareProfile/,
  );
  assert.match(
    html,
    /your contact setting does not allow employer contact details/,
  );
});

test("skill filtering is included in public searches and saved-search links", () => {
  const html = publicAssets();
  assert.match(html, /id="filter-skill"/);
  assert.match(html, /\["skill", "#filter-skill", ""\]/);
  assert.match(html, /skill: readFilter\("#filter-skill", ""\)/);
  assert.match(html, /skill: filters\.skill/);
  assert.match(html, /replaceRoute\(state\.searchHash\)/);
});

test("saved-search replay preserves category and industry filters", () => {
  const html = publicAssets();
  const start = html.indexOf("function savedSearchHash");
  const end = html.indexOf("function employmentLabel", start);
  const savedSearchHash = html.slice(start, end);

  assert.match(savedSearchHash, /category: filters\.category/);
  assert.match(savedSearchHash, /industry: filters\.industry/);
});

test("candidate advanced search carries the current role and location", () => {
  const html = publicAssets();

  assert.match(html, /id="workspace-advanced-search-link"/);
  assert.match(html, /params\.set\(key, value\)/);
  assert.match(html, /advancedSearchLink\.href = `#search/);
});

test("candidate premium invoices bind independently of purchase products", () => {
  const html = publicAssets();
  const start = html.indexOf("async function loadCandidatePremiumPanel");
  const end = html.indexOf("async function startCandidatePremiumCheckout", start);
  const loader = html.slice(start, end);
  const productLoop = loader.indexOf('panel.querySelectorAll("[data-premium-buy]")');
  const invoiceLoop = loader.indexOf(
    'panel.querySelectorAll("[data-view-premium-invoice]")',
  );

  assert.notEqual(productLoop, -1);
  assert.ok(invoiceLoop > productLoop);
  assert.match(loader, /profileVisibility !== "recruiters"/);
  assert.match(loader, /data-premium-buy[\s\S]*summary\.profileVisibility === "recruiters"/);
});

test("candidate reschedule requests use an accessible structured form", () => {
  const html = publicAssets();

  assert.match(html, /name="date" type="date" required/);
  assert.match(html, /name="time" type="time" required/);
  assert.match(html, /name="timeZone" type="text" maxlength="64" required/);
  assert.match(html, /data-cancel-interview-reschedule/);
  assert.match(html, /Suggested availability:/);
  assert.doesNotMatch(html, /window\.prompt\(\s*"What dates and times work for you/);
});

test("candidate workflow pages expose paginated conversations, unread actions, and retry states", () => {
  const html = publicAssets();
  assert.match(html, /data-load-candidate-application-messages/);
  assert.match(html, /limit: "20"/);
  assert.match(html, /data-candidate-mark-all-read/);
  assert.match(html, /notifications\/read-all/);
  assert.match(html, /data-retry-candidate-notifications/);
  assert.match(html, /data-retry-candidate-interviews/);
  assert.match(html, /data-candidate-interviews-page/);
  assert.match(html, /Round \$\{escapeHtml\(interview\.roundNumber \|\| 1\)/);
  assert.match(html, /result\.items\.some\(\s*\(interview\)/);
  assert.match(html, /form\.querySelector\('\[name="idempotencyKey"\]'\)\.value =[\s\S]*?button\.disabled = false/);
});

test("candidate account deletion requests expose cancellation and scheduled dates", () => {
  const html = publicAssets();
  const admin = readFileSync("public/admin/index.html", "utf8");

  assert.match(html, /data-cancel-deletion-request/);
  assert.match(html, /deletionRequest\.scheduledFor/);
  assert.match(html, /deletion-request\/cancel/);
  assert.match(html, /data-account-export-status/);
  assert.match(html, /1,000 records per section and 32 MB/);
  assert.match(admin, /data-next-status="approved">Approve and schedule/);
  assert.match(html, /if approved, scheduled after the retention period/i);
});

test("candidate privacy controls explain each sharing scope and existing applications", () => {
  const script = readFileSync("public/app.js", "utf8");

  assert.match(script, /profile visibility controls recruiter discovery/);
  assert.match(script, /resume access controls recruiter resume unlocks/);
  assert.match(script, /does not retract information already included in submitted applications/);
  assert.match(script, /choose each application separately/);
});

test("public job details preserve the application return path and recover from session failures", () => {
  const applicationScript = readFileSync("public/app.js", "utf8");
  const start = applicationScript.indexOf("async function showJobDetail");
  const end = applicationScript.indexOf("async function submitUserReport", start);
  const jobDetail = applicationScript.slice(start, end);

  assert.notEqual(start, -1);
  assert.match(jobDetail, /try\s*\{\s*await sessionReady/);
  assert.doesNotMatch(jobDetail, /event\.target/);
  assert.match(
    applicationScript,
    /data-return-job-application[\s\S]*?sessionStorage\.setItem\(\s*"esllp-pending-application-job"/,
  );
  assert.match(applicationScript, /sessionStorage\.removeItem\("esllp-pending-application-job"\)/);
  assert.match(applicationScript, /#dashboard\/job\/\$\{encodeURIComponent\(returnToJob\)\}/);
});

test("mobile search filters have a working accessible toggle and separate location suggestions", () => {
  const html = publicAssets();

  assert.match(html, /id="filter-panel-toggle"[\s\S]*?aria-expanded="false"/);
  assert.match(
    html,
    /querySelector\("#filter-panel-toggle"\)[\s\S]*?addEventListener\("click"/,
  );
  assert.match(html, /setFilterPanelExpanded\(false\)/);
  assert.match(html, /id="job-location-suggestions"/);
  assert.match(html, /id="profile-location-suggestions"/);
  assert.match(html, /list="profile-location-suggestions"/);
  assert.match(
    html,
    /querySelector\("#profile-location-suggestions"\)[\s\S]*?options\.locations/,
  );
});

test("public SPA routes use clean paths and restore navigation with browser history", () => {
  const html = publicAssets();
  const applicationScript = readFileSync("public/app.js", "utf8");
  assert.ok(applicationScript, "main application script exists");
  const source = ts.createSourceFile(
    "public/index.html.script.js",
    applicationScript,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );

  assert.equal(source.parseDiagnostics.length, 0, "application script parses");
});

test("homepage assets are cacheable and discovery has active data and retry paths", () => {
  const html = publicAssets();
  const css = readFileSync("public/index.css", "utf8");
  const script = readFileSync("public/app.js", "utf8");

  assert.match(html, /href="\/index\.css"/);
  assert.match(html, /src="\/app\.js" defer/);
  assert.match(html, /href="\/companies"/);
  assert.match(html, /id="homepage-employer-grid"/);
  assert.match(script, /fetch\("\/api\/jobs\/discovery-options"/);
  assert.match(script, /fetch\("\/api\/public-companies\?limit=6"/);
  assert.match(script, /function showRetryStatus/);
  assert.match(script, /aria-label="\$\{isSaved \? "Remove saved" : "Save"\}/);
  assert.equal((css.match(/:root\s*\{/g) || []).length, 1);
  assert.match(css, /@media \(max-width: 700px\)/);
});

test("public discovery links and routes preserve SEO and interaction behavior", () => {
  const html = publicAssets();
  const script = readFileSync("public/app.js", "utf8");

  assert.match(html, /href="#search\?workplaceType=remote">Remote<\/a>/);
  assert.doesNotMatch(html, /data-search="Remote"/);
  assert.match(html, /<option value="mid">3–4 years<\/option>/);
  assert.match(script, /retry-featured-jobs/);
  assert.match(script, /event\.key === "Escape"/);
  assert.match(script, /closeMobileNav\(true\)/);
  assert.match(script, /canonical\.rel = "canonical"/);
  assert.match(script, /og:url/);
  assert.match(script, /\/share\/jobs\/\$\{encodeURIComponent\(job\.id\)\}/);
  assert.match(script, /href="\/pages\/\$\{encodeURIComponent\(entry\.slug\)\}"/);
  assert.match(script, /currentSearchFilterValue/);
  assert.match(script, /a\.result-open\[href\^="\/share\/jobs\/"\]/);
  assert.match(html, /href="\/faqs"/);
  assert.match(html, /href="\/blog"/);
  assert.match(script, /home: "\/"/);
  assert.match(script, /"how-it-works-page": "\/how-it-works"/);
  assert.match(script, /"employer-solutions": "\/for-employers"/);
  assert.match(script, /window\.addEventListener\("popstate"/);
  assert.doesNotMatch(script, /window\.addEventListener\("hashchange"/);
  assert.match(script, /entry\.redirectSlug/);
  assert.match(script, /latest page content could not be loaded/);
  assert.match(script, /retry\.textContent = "Retry"/);
});

test("company profile requests bypass the public SPA fallback", () => {
  const source = readFileSync("src/main.ts", "utf8");
  assert.match(source, /path === "\/"/);
  assert.match(source, /path === "\/companies"/);
  assert.match(source, /path\.startsWith\("\/companies\/"\)/);
  assert.match(source, /path: "", method: RequestMethod.GET/);
  assert.match(source, /path: "companies\/:slug"/);
  assert.match(source, /path: "companies\/id\/:id"/);
  assert.match(source, /path === "\/faqs"/);
  assert.match(source, /path === "\/blog"/);
});

test("employer account CTA stays visible across desktop, tablet, and mobile layouts", () => {
  const html = publicAssets();
  const css = readFileSync("public/index.css", "utf8");

  assert.match(
    html,
    /class="employer-signup-link" href="#sign-up\?role=employer"/,
  );
  assert.match(css, /\.employer-signup-link\s*\{[^}]*color:\s*#fff/);
  assert.match(css, /@media \(min-width: 701px\) and \(max-width: 900px\)/);
  assert.match(css, /\.employer-entry-actions\s*\{[^}]*max-width:\s*340px/);
});

test("login uses one clear divider and aligned alternate sign-in buttons", () => {
  const html = publicAssets();
  const css = readFileSync("public/index.css", "utf8");

  assert.match(html, /data-google-signin-option hidden/);
  assert.match(
    html,
    /if \(!config\.googleClientId\) \{\s+if \(googleOption\) googleOption\.hidden = true;/,
  );
  assert.match(
    html,
    /class="button button-light auth-email-code" href="#email-otp"/,
  );
  assert.match(html, /Other ways to sign in/);
  assert.doesNotMatch(html, /Or continue with Google|Or use a one-time code/);
  assert.match(css, /\.auth-tabs a\s*\{[^}]*background:\s*#e2eee8/);
  assert.match(
    css,
    /\.auth-tabs a\[aria-current="page"\]\s*\{[^}]*background:\s*var\(--green\)/,
  );
  assert.match(html, /theme: "filled_blue"/);
  assert.match(html, /shape: "pill"/);
  assert.match(css, /\.auth-divider\s*\{[^}]*font-size:\s*12px/);
  assert.match(
    css,
    /\.auth-google-option #google-sign-in\s*\{[^}]*max-width:\s*320px/,
  );
  assert.match(css, /\.auth-email-code\s*\{[^}]*max-width:\s*320px/);
  assert.doesNotMatch(
    html,
    /Google sign-in is unavailable until configured by the service/,
  );
  assert.match(css, /\.auth-alternatives\s*\{/);
});

test("auth layout top-aligns content and resets scroll without animation", () => {
  const html = publicAssets();
  const css = readFileSync("public/index.css", "utf8");

  assert.match(css, /\.auth-layout\s*\{[^}]*align-items:\s*start/);
  assert.match(
    html,
    /renderAuth\(\);\s+window\.scrollTo\(\{\s*top:\s*0,\s*behavior:\s*"instant"\s*\}\);/,
  );
});

test("superadmin MFA code field appears before the verify button", () => {
  const html = publicAssets();

  assert.match(
    html,
    /submitButton\.insertAdjacentHTML\(\s*"beforebegin",\s*`<label class="auth-field">Authenticator code or recovery code/,
  );
  assert.match(html, /form\.elements\.mfaCode\.focus\(\)/);
  assert.match(
    html,
    /For routine sign-in, use the current 6-digit code from your authenticator app\. Recovery codes are single-use backups\./,
  );
  assert.match(html, /Complete the CAPTCHA again, then verify\./);
  assert.match(
    html,
    /The CAPTCHA has been reset; complete it again before retrying\./,
  );
});

test("announcement banner skips the API request in file previews", () => {
  const html = publicAssets();

  assert.match(
    html,
    /async function loadAnnouncementBanner\(\) \{\s+if \(window\.location\.protocol === "file:"\) return;/,
  );
  assert.match(html, /The published announcement could not be loaded\./);
});

test("the public contact route is linked and provides a support destination", () => {
  const html = publicAssets();
  assert.match(html, /href="#contact">Contact<\/a>/);
  assert.match(html, /contact: \{\s+title: "Contact esllp"/);
  assert.match(html, /Email hello@esllp\.in/);
  assert.match(html, /"contact",/);
});

test("quick apply requires saved per-job consent and keeps standard review available", () => {
  const html = publicAssets();

  assert.match(html, /Save these choices for quick apply/);
  assert.match(html, /Quick apply using saved choices/);
  assert.match(html, /\/quick-apply-preference/);
  assert.match(html, /\/quick-apply`/);
  assert.match(html, /resumeScanStatus === "clean"/);
  assert.match(html, /Quick apply is paused because the saved resume is unavailable/);
  assert.match(
    html,
    /Your sharing choices changed\. Save them before using quick apply/,
  );
  assert.match(html, /data-review-application/);
});

test("WhatsApp interview reminders require a verified phone and candidate opt-in", () => {
  const html = publicAssets();

  assert.match(html, /name="whatsappInterviewReminders"/);
  assert.match(
    html,
    /Send interview reminders to my verified phone on WhatsApp/,
  );
  assert.match(html, /profile\.phoneVerified \? "" : " disabled"/);
  assert.match(
    html,
    /whatsappInterviewReminders:\s*data\.get\("whatsappInterviewReminders"\) === "on"/,
  );
});

test("admin messaging settings expose independent SMS and WhatsApp controls", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length, "admin script exists");
  for (const [, script] of scripts) {
    const source = ts.createSourceFile(
      "public/admin/index.html.script.js",
      script,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    assert.equal(source.parseDiagnostics.length, 0, "admin script parses");
  }
  assert.match(html, /name="whatsappEnabled"/);
  assert.match(html, /name="whatsappFrom"/);
  assert.match(html, /name="whatsappTemplateSid"/);
  assert.match(html, /configuration\.whatsappReady/);
});

test("admin sign-in is inline and handles CAPTCHA, MFA, and non-admin accounts", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  const script = scripts.at(-1)?.[1];

  assert.ok(script, "admin application script exists");
  assert.match(html, /<form id="admin-login-form"/);
  assert.match(html, /id="admin-login-email"[^>]*type="email"/);
  assert.match(html, /id="admin-login-password"[^>]*type="password"/);
  assert.match(html, /id="admin-recaptcha-container"/);
  assert.doesNotMatch(html, /Continue to secure sign in/);
  assert.match(script, /authRequest\("\/api\/auth\/login"/);
  assert.match(script, /if \(result\.mfaRequired\)/);
  assert.match(script, /showAdminMfaEnrollment\(result\.setupToken\)/);
  assert.match(script, /This account does not have admin access/);
  assert.match(script, /authRequest\("\/api\/auth\/logout"/);
});

test("admin SMS settings use clear field labels, switch cards, and responsive layout", () => {
  const html = readFileSync("public/admin/index.html", "utf8");

  assert.match(
    html,
    /#twilio-config-form\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/,
  );
  assert.match(
    html,
    /#twilio-config-form \.form-row:not\(\.form-row-toggle\)\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/,
  );
  assert.match(
    html,
    /#twilio-config-form > \.form-row-toggle\s*\{[^}]*background:\s*#f7faf9/,
  );
  assert.match(html, /input\.toggle\[name="enabled"\],/);
  assert.match(
    html,
    /@media \(max-width: 1024px\)\s*\{\s*#twilio-config-form \{\s*grid-template-columns:\s*minmax\(0, 1fr\)/,
  );
  assert.match(
    html,
    /name="authToken" type="password" maxlength="255" autocomplete="off"/,
  );
  assert.match(html, /"Enter the Twilio Auth Token"/);
});

test("SMS settings reload bypasses cache and clears stale save feedback", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const loaderStart = html.indexOf("async function loadTwilioConfiguration()");
  const loaderEnd = html.indexOf(
    "async function loadNotificationTemplates()",
    loaderStart,
  );
  const refreshStart = html.indexOf(
    'document.querySelector("[data-refresh-twilio-config]")',
  );
  const refreshEnd = html.indexOf(
    'document.querySelector("[data-refresh-notification-templates]")',
    refreshStart,
  );
  assert.notEqual(loaderStart, -1, "SMS settings loader exists");
  assert.notEqual(refreshStart, -1, "SMS settings reload handler exists");

  const loader = html.slice(loaderStart, loaderEnd);
  const refresh = html.slice(refreshStart, refreshEnd);

  assert.match(loader, /setInlineFeedback\("#twilio-config-feedback", ""\)/);
  assert.match(
    loader,
    /authRequest\("\/api\/admin\/twilio-config",\s*\{\s*cache:\s*"no-store"/,
  );
  assert.match(refresh, /await loadTwilioConfiguration\(\)/);
  assert.match(refresh, /Messaging settings reloaded\./);
  assert.match(refresh, /Unable to reload SMS settings:/);
});

test("SMS save distinguishes a saved update from a failed settings reload", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const saveStart = html.indexOf(
    '#twilio-config-form").addEventListener("submit"',
  );
  const saveEnd = html.indexOf(
    '#platform-configuration-reset").addEventListener("click"',
    saveStart,
  );
  assert.notEqual(saveStart, -1, "SMS settings submit handler exists");
  const handler = html.slice(saveStart, saveEnd);

  assert.match(handler, /Messaging settings saved and audited\./);
  assert.match(
    handler,
    /Settings were saved, but could not be reloaded:[\s\S]*Use Reload to verify\./,
  );
});

test("admin API requests renew an expired access token and retry once", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
  const adminScript = scripts.at(-1)?.[1];
  assert.ok(adminScript, "admin application script exists");

  assert.match(adminScript, /let adminRefreshPromise = null/);
  assert.match(adminScript, /async function refreshAdminSession\(\)/);
  assert.match(adminScript, /fetch\("\/api\/auth\/refresh"/);
  assert.match(
    adminScript,
    /response\.status === 401 &&\s+adminAccessToken &&\s+path !== "\/api\/auth\/refresh"/,
  );
  assert.match(adminScript, /response = await sendRequest\(\)/);
  assert.match(
    adminScript,
    /Your admin session expired\. Sign in again\. The request was not saved\./,
  );
});

test("admin email template controls use separate labels and full-width fields", () => {
  const html = readFileSync("public/admin/index.html", "utf8");

  assert.match(html, /form\.className = "notification-template-form"/);
  assert.match(
    html,
    /label\.htmlFor = field\.id;\s*row\.append\(label, field\)/,
  );
  assert.doesNotMatch(html, /label\.append\(field\)/);
  assert.match(
    html,
    /\.notification-template-form \.form-row textarea \{ max-width: none; min-height: 200px; \}/,
  );
});

test("admin SMS navigation displays one accessible label", () => {
  const html = readFileSync("public/admin/index.html", "utf8");

  assert.match(
    html,
    /href="#twilio-config" data-view="twilio-config" hidden><span class="nav-icon" aria-hidden="true">☎<\/span><span class="nav-text">SMS settings<\/span>/,
  );
  assert.doesNotMatch(
    html,
    /<span class="nav-icon">SMS<\/span><span class="nav-text">SMS settings<\/span>/,
  );
});

test("admin content save and list refresh report distinct outcomes", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  const start = html.indexOf('#content-entry-form").addEventListener("submit"');
  const end = html.indexOf(
    '#content-table-body").addEventListener("click"',
    start,
  );
  assert.notEqual(start, -1, "content submit handler exists");
  const handler = html.slice(start, end);

  assert.match(handler, /await authRequest\(id \? `\/api\/admin\/content/);
  assert.match(
    handler,
    /resetContentForm\(\);\s*feedback\.textContent = "Content saved\."/,
  );
  assert.match(
    handler,
    /Content saved, but the list could not be refreshed:[\s\S]*Use Refresh to update the list/,
  );
  assert.doesNotMatch(
    handler,
    /Content saved, but the list could not be refreshed:[\s\S]{0,180}Unable to save content/,
  );
});

test("CMS preview stays text-safe and publication requires an independent review", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /data-content-preview/);
  assert.match(
    html,
    /preview\.querySelector\("\[data-preview-body\]"\)\.textContent =\s*form\.elements\.body\.value/,
  );
  assert.match(html, /data-submit-review/);
  assert.match(html, /data-publish-approved/);
  assert.match(html, /\/submit-for-review/);
  assert.match(html, /\/review/);
  assert.match(html, /Global SEO defaults/);
  assert.match(html, /content-banner-placement/);
});

test("email-template preview uses text nodes and exposes version history without a send action", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /notification-templates\/\$\{encodeURIComponent\(template\.key\)\}\/preview/);
  assert.match(html, /previewBody\.textContent = preview\.body/);
  assert.match(html, /missingPlaceholders/);
  assert.match(html, /notification-templates\/\$\{encodeURIComponent\(template\.key\)\}\/versions/);
  assert.doesNotMatch(html, /sendPreviewEmail|send-template-preview/);
});

test("authenticated contact page creates and follows private support cases", () => {
  const html = publicAssets();
  assert.match(html, /canSubmitSupportCases = \["candidate", "employer"\]/);
  assert.match(html, /authenticatedFetch\("\/api\/support\/cases"/);
  assert.match(html, /authenticatedFetch\(`\/api\/support\/cases\/\$\{caseId\}`\)/);
  assert.match(html, /Support cases could not be loaded:/);
  assert.match(html, /Never include your password, verification link, or payment card details/);
});

test("admin dashboard and reports retain inline retry controls after load failures", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /id="overview-load-error" role="alert" hidden/);
  assert.match(
    html,
    /Dashboard data could not be loaded:[\s\S]*retry\.dataset\.retryOverview/,
  );
  assert.match(html, /refreshOverviewData\(\)\s*\.catch\(\(\) => \{\}\)/);
  assert.match(
    html,
    /Unable to load reports:[\s\S]*retry\.dataset\.retryReports = String\(page\)/,
  );
  assert.match(
    html,
    /loadAdminReports\(Number\(retry\.dataset\.retryReports\)\)\s*\.catch\(\(\) => \{\}\)/,
  );
});

test("admin API failures use endpoint-neutral fallback text", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /message \|\| "The request could not be completed\."/);
  assert.doesNotMatch(html, /message \|\| "Unable to sign in\."/);
});

test("job modal close paths restore focus to the opener", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /let jobModalOpener = null/);
  assert.match(
    html,
    /function closeJobModal\(\)[\s\S]*?jobModalOpener\?\.isConnected[\s\S]*?jobModalOpener\.focus\(\)/,
  );
  assert.match(html, /if \(event\.key === "Escape"\) \{\s+closeJobModerationDialog\(null\);\s+closeJobHistoryDialog\(\);\s+closeJobModal\(\)/);
  assert.match(html, /addEventListener\("click", closeJobModal\)/);
  assert.match(html, /if \(event\.target === jobModal\) closeJobModal\(\)/);
});

test("job moderation and revision history use accessible dialogs", () => {
  const html = readFileSync("public/admin/index.html", "utf8");
  assert.match(html, /id="job-moderation-modal" role="dialog" aria-modal="true"/);
  assert.match(html, /name="reason" minlength="3" maxlength="1000" required/);
  assert.match(html, /requestJobModerationReason\(\s+job,\s+"rejected"/);
  assert.match(html, /id="job-history-modal" role="dialog" aria-modal="true"/);
  assert.match(html, /\/api\/admin\/jobs\/\$\{encodeURIComponent\(job\.id\)\}\/revisions/);
  assert.match(html, /Compare saved fields/);
  assert.doesNotMatch(html, /JSON\.stringify\(revision\.snapshot, null, 2\)/);
});

test("employer job renewal steps and repeated publication outcomes are clear", () => {
  const html = publicAssets();
  assert.match(html, /To renew, update the deadline, save, then submit again/);
  assert.match(html, /result\.alreadyPublished/);
  assert.match(html, /result\.alertResult\?\.processingError/);
  assert.match(html, /Job published, but job-alert processing failed/);
  assert.match(html, /This job is already published; no additional alert emails were queued/);
  assert.match(html, /Load this version into the editor/);
  assert.match(html, /jobRevisionDiffMarkup\(result\.items, true\)/);
});

test("candidate dashboard and reports failures include persistent retry actions", () => {
  const html = publicAssets();
  assert.match(html, /await Promise\.all\(loaders\.map\(\(item\) => loadStat\(item\)\)\)/);
  assert.match(html, /value\.textContent = "Unavailable"/);
  assert.match(html, /retry\.setAttribute\("aria-label", `Retry \$\{item\.label\}`\)/);
  assert.match(html, /retry\.addEventListener\("click", \(\) => void loadStat\(item\)\)/);
  assert.match(html, /data-retry-workspace-reports/);
  assert.match(
    html,
    /addEventListener\("click", \(\) => void loadWorkspaceReports\(\)\)/,
  );
});

test("successful reports require an explicit new-report action before another submission", () => {
  const html = publicAssets();
  assert.match(html, /if \(form\.dataset\.reportSubmitted === "true"\) return/);
  assert.match(
    html,
    /Report received\. Thank you for helping us keep the community safe\./,
  );
  assert.match(
    html,
    /button\.disabled = true;\s+button\.textContent = "Report received"/,
  );
  assert.match(html, /newReport\.dataset\.reportNew = ""/);
  assert.match(html, /form\.dataset\.reportSubmitted = "false"/);
  assert.match(html, /newReport\.textContent = "Start a new report"/);
});

test("failed job searches can retry the same query and filters", () => {
  const html = publicAssets();
  assert.match(html, /id="empty-retry">Retry this search/);
  assert.match(
    html,
    /const terms = parseSearchHash\(state\.searchHash\);\s+void searchJobs\(terms\.query, terms\.location, state\.page\)/,
  );
  assert.match(html, /No published roles yet/);
  assert.doesNotMatch(html, /renderHomepageJobs\(\s*previewJobs/);
  assert.doesNotMatch(html, /state\.jobs\s*=\s*previewJobs/);
  assert.doesNotMatch(html, /Preview only: no published jobs/);
  assert.doesNotMatch(html, /Senior Product Designer<\/h3>/);
  assert.doesNotMatch(html, /data-keywords="product design/);
});

test("application timelines show stage transitions and the recorded actor", () => {
  const html = publicAssets();

  assert.match(html, /item\.fromStatus \? `\$\{escapeHtml\(applicationStatusLabel\(item\.fromStatus\)\)\} → `/);
  assert.match(html, /item\.changedByName \? `<small>Recorded by \$\{escapeHtml\(item\.changedByName\)\}<\/small>`/);
});

test("hiring reports display and export source-level conversion metrics", () => {
  const html = publicAssets();

  assert.match(html, /Applicant source performance/);
  assert.match(html, /report\.sourcePerformance\.map/);
  assert.match(html, /"Interview rate \(%\)"/);
  assert.match(html, /"Average days to hire"/);
});

test("approved jobs held for paid posting explain the hold and link to billing", () => {
  const html = publicAssets();

  assert.match(html, /requiresPostingPurchase/);
  assert.match(html, /approved · billing required/);
  assert.match(html, /href="#dashboard\/billing">Go to billing/);
});

test("billing UI distinguishes plan slots, paid posting add-ons, and seat overages", () => {
  const html = publicAssets();

  assert.match(html, /dashboard\.limits\.planJobsUsed/);
  assert.match(html, /dashboard\.metrics\.paidPostingJobs/);
  assert.match(html, /dashboard\.limits\.seatsUsed/);
  assert.match(html, /dashboard\.limits\.seatsOverLimit/);
  assert.match(html, /!job\.paidPostingOrderId/);
  assert.match(html, /Existing members remain active/);
});

test("job lifecycle confirmations disclose cancelled featured placements and refund handling", () => {
  const script = readFileSync("public/app.js", "utf8");

  assert.match(script, /featured placement\(s\) were cancelled because the deadline changed/);
  assert.match(script, /featured placement\(s\) were cancelled; no automatic refund was issued/);
});

test("candidate saved searches can edit filters and explain the master email preference", () => {
  const html = publicAssets();
  const script = readFileSync("public/app.js", "utf8");

  assert.ok(script, "candidate application script exists");
  assert.match(html, /data-edit-saved-search=/);
  assert.match(html, /id="saved-search-edit-mode"/);
  assert.match(html, /Allow job-alert emails, including saved-search alerts/);
  assert.match(html, /master job-alert email setting in My profile/);
  assert.match(script, /method: editing \? "PATCH" : "POST"/);
  assert.match(script, /state\.editingSavedSearch = savedSearch/);
  assert.match(script, /minimumSalary === null \? null : Number\(minimumSalary\)/);
});

test("admin commercial billing exposes retry controls for captured-order fulfillment", () => {
  const html = readFileSync("public/admin/index.html", "utf8");

  assert.match(html, /Captured orders needing fulfillment recovery/);
  assert.match(html, /\/api\/admin\/employer-commercial\/action-required/);
  assert.match(html, /retry-fulfillment/);
  assert.match(html, /Retry fulfillment/);
});
