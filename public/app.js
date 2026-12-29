      const savedJobsKey = "esllp-saved-jobs";
      const savedDashboardReturn = sessionStorage.getItem(
        "esllp-dashboard-job-return",
      );
      const applicationAttributionParams = {
        source: "utm_source",
        medium: "utm_medium",
        campaign: "utm_campaign",
      };
      const normalizeAttributionValue = (value) => {
        const normalized = String(value || "").trim();
        if (!/^[a-zA-Z0-9][a-zA-Z0-9 ._-]{0,119}$/.test(normalized))
          return null;
        return normalized.toLowerCase().replace(/\s+/g, "-").slice(0, 64);
      };
      const currentAttributionParams = new URLSearchParams(
        window.location.search,
      );
      const hasCurrentAttribution = Object.values(
        applicationAttributionParams,
      ).some((parameter) => currentAttributionParams.has(parameter));
      if (hasCurrentAttribution) {
        for (const [field, parameter] of Object.entries(
          applicationAttributionParams,
        )) {
          const value = normalizeAttributionValue(
            currentAttributionParams.get(parameter),
          );
          const storageKey = `esllp-attribution-${field}`;
          if (value) sessionStorage.setItem(storageKey, value);
          else sessionStorage.removeItem(storageKey);
        }
      }
      const getApplicationSourceAttribution = () => {
        const values = {};
        for (const [field, parameter] of Object.entries(
          applicationAttributionParams,
        )) {
          const value =
            normalizeAttributionValue(currentAttributionParams.get(parameter)) ||
            normalizeAttributionValue(
              sessionStorage.getItem(`esllp-attribution-${field}`),
            );
          if (value) values[field] = value;
        }
        return Object.keys(values).length ? values : undefined;
      };
      function routePathFromHash(hash) {
        const [route, query = ""] = hash.replace(/^#/, "").split("?", 2);
        const pathAliases = {
          home: "/",
          "how-it-works-page": "/how-it-works",
          "employer-solutions": "/for-employers",
        };
        const path = route.startsWith("content/")
          ? `/pages/${route.slice("content/".length)}`
          : pathAliases[route] || `/${route}`;
        return `${path}${query ? `?${query}` : ""}`;
      }

      function routeHashFromLocation() {
        if (location.hash) return location.hash;
        const path = location.pathname.replace(/\/+$/, "") || "/";
        const routeAliases = {
          "/": "#home",
          "/how-it-works": "#how-it-works-page",
          "/for-employers": "#employer-solutions",
        };
        const route = routeAliases[path] || `#${path.slice(1)}`;
        return route === "#home" ? route : `${route}${location.search}`;
      }

      let defaultPageDescription =
        document.querySelector('meta[name="description"]')?.content || "";

      function setPageMetadata(title, description, canonicalPath, noindex = false) {
        document.title = title;
        const resolvedDescription = description || defaultPageDescription;
        const descriptionTag = document.querySelector(
          'meta[name="description"]',
        );
        if (descriptionTag) descriptionTag.content = resolvedDescription;

        const setMetaContent = (selector, content) => {
          let tag = document.querySelector(selector);
          if (!tag) {
            tag = document.createElement("meta");
            if (selector.startsWith('meta[property="')) {
              tag.setAttribute(
                "property",
                selector.slice('meta[property="'.length, -2),
              );
            } else {
              tag.setAttribute(
                "name",
                selector.slice('meta[name="'.length, -2),
              );
            }
            document.head.append(tag);
          }
          tag.content = content;
        };
        setMetaContent('meta[property="og:title"]', title);
        setMetaContent('meta[property="og:description"]', resolvedDescription);
        setMetaContent(
          'meta[property="og:url"]',
          canonicalPath
            ? new URL(canonicalPath, window.location.origin).href
            : "",
        );
        setMetaContent('meta[name="twitter:title"]', title);
        setMetaContent('meta[name="twitter:description"]', resolvedDescription);

        let canonical = document.querySelector('link[rel="canonical"]');
        if (canonicalPath) {
          if (!canonical) {
            canonical = document.createElement("link");
            canonical.rel = "canonical";
            document.head.append(canonical);
          }
          canonical.href = new URL(
            canonicalPath,
            window.location.origin,
          ).href;
        } else {
          canonical?.remove();
        }

        let robots = document.querySelector('meta[name="robots"]');
        if (noindex) {
          if (!robots) {
            robots = document.createElement("meta");
            robots.name = "robots";
            document.head.append(robots);
          }
          robots.content = "noindex,follow";
        } else {
          robots?.remove();
        }
      }

      let currentRouteHash = routeHashFromLocation();
      if (!location.hash || currentRouteHash === "#home") {
        fetch("/api/content/seo-settings", { headers: { Accept: "application/json" } })
          .then((response) => response.ok ? response.json() : null)
          .then((settings) => {
            if (!settings || (location.hash && routeHashFromLocation() !== "#home")) return;
            defaultPageDescription = settings.defaultSeoDescription || settings.siteDescription || defaultPageDescription;
            setPageMetadata(
              settings.defaultSeoTitle || settings.siteTitle || document.title,
              settings.siteDescription || defaultPageDescription,
              "/",
            );
          })
          .catch((error) => {
            console.warn(
              "Site SEO settings could not be loaded; using built-in metadata.",
              error,
            );
          });
      }
      if (location.hash) {
        const routeUrl = new URL(
          routePathFromHash(currentRouteHash),
          location.origin,
        );
        new URLSearchParams(location.search).forEach((value, key) => {
          if (!routeUrl.searchParams.has(key))
            routeUrl.searchParams.set(key, value);
        });
        history.replaceState(
          history.state,
          "",
          `${routeUrl.pathname}${routeUrl.search}`,
        );
      }
      const state = {
        jobs: [],
        page: 1,
        searchTotal: 0,
        searchLimit: 20,
        searchErrorKind: "",
        searchErrorMessage: "",
        searchHash: "#search",
        dashboardJobReturn: [
          "#dashboard/saved",
          "#dashboard/applications",
        ].includes(savedDashboardReturn)
          ? savedDashboardReturn
          : "#dashboard/jobs",
        serverSavedJobs: new Map(),
        detailRequest: 0,
        featuredRequest: 0,
        searchRequest: 0,
        savedSearches: new Map(),
        editingSavedSearch: null,
        jobTaxonomies: {
          categories: ["Accounting", "Administration", "Customer Service", "Design", "Education", "Engineering", "Finance", "Healthcare", "Human Resources", "Information Technology", "Legal", "Marketing", "Operations", "Sales", "Other"],
          industries: ["Education", "Finance", "Government", "Healthcare", "Hospitality", "Manufacturing", "Media", "Retail", "Technology", "Other"],
          locations: ["Bengaluru", "Chennai", "Delhi NCR", "Hyderabad", "Kolkata", "Mumbai", "Pune", "Remote"],
          employmentTypes: ["full-time", "part-time", "contract", "internship", "temporary"],
          workplaceTypes: ["onsite", "hybrid", "remote"],
          applicationStages: [
            { key: "submitted", label: "Submitted", transitions: ["shortlisted", "in_review", "interview", "rejected"] },
            { key: "in_review", label: "In review", transitions: ["shortlisted", "interview", "rejected"] },
            { key: "shortlisted", label: "Shortlisted", transitions: ["interview", "rejected"] },
            { key: "interview", label: "Interview", transitions: ["rejected"] },
            { key: "rejected", label: "Rejected", transitions: [] },
          ],
        },
        homepageDiscovery: { categories: [], locations: [] },
        homepageDiscoveryLoaded: false,
        homepageEmployerRequest: 0,
        employerOrganizations: [],
        platformConfiguration: {
          candidateRegistrationEnabled: true,
          employerRegistrationEnabled: true,
          employerApprovalRequired: true,
          captchaSiteKey: null,
          captchaRequired: false,
        },
        employerOrganizationId:
          Number(localStorage.getItem("esllp-employer-organization-id")) ||
          null,
        employerJobsPage: 1,
        employerJobRevisions: new Map(),
        employerApplicantsPage: 1,
        employerApplicantFilters: {},
        workspaceJobPage: 1,
        workspaceJobQuery: "",
        workspaceJobLocation: "",
        candidateApplicationsPage: 1,
        candidateNotificationsPage: 1,
        employerCandidatePage: 1,
        employerCandidateQuery: "",
      };
      function jobRevisionDiffMarkup(items, allowLoad = false) {
        return items
          .map((revision, index) => {
            const previous = items[index + 1]?.snapshot;
            const current = revision.snapshot || {};
            const changed = Object.entries(current).filter(
              ([key, value]) =>
                !["schemaVersion", "id", "createdAt", "updatedAt"].includes(
                  key,
                ) &&
                (!previous ||
                  JSON.stringify(previous[key]) !== JSON.stringify(value)),
            );
            const valueText = (value) => {
              if (value == null) return "—";
              if (typeof value === "string") return value;
              return JSON.stringify(value, null, 2) ?? String(value);
            };
            const fields = changed.length
              ? changed
                  .map(
                    ([key, value]) =>
                      `<div class="job-revision-diff-row"><strong>${escapeHtml(key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (letter) => letter.toUpperCase()))}</strong><p><b>Before:</b><br><pre>${escapeHtml(previous ? valueText(previous[key]) : "No earlier revision")}</pre></p><p><b>After:</b><br><pre>${escapeHtml(valueText(value))}</pre></p></div>`,
                  )
                  .join("")
              : "<p>No tracked fields changed in this revision.</p>";
            return `<details class="workspace-notice"><summary>Revision ${revision.revisionNumber} · ${escapeHtml(revision.action.replaceAll("_", " "))} · ${escapeHtml(new Date(revision.createdAt).toLocaleString())}</summary><p>${previous ? `Compared with revision ${items[index + 1].revisionNumber}.` : "Baseline snapshot; earlier history is unavailable."}</p><div class="job-revision-diff">${fields}</div>${allowLoad ? `<button class="button" type="button" data-load-job-revision="${revision.revisionNumber}">Load this version into the editor</button>` : ""}</details>`;
          })
          .join("");
      }
      function populateEmployerJobForm(form, job, heading) {
        for (const field of [
          "category",
          "industry",
          "workplaceType",
          "employmentType",
        ]) {
          const select = form.elements[field];
          if (
            job[field] &&
            ![...select.options].some((option) => option.value === job[field])
          ) {
            select.add(new Option(`${job[field]} · inactive`, job[field]));
          }
        }
        form.elements.jobId.value = String(job.id);
        for (const field of [
          "title",
          "location",
          "category",
          "industry",
          "workplaceType",
          "employmentType",
          "salaryMin",
          "salaryMax",
          "salaryCurrency",
          "salaryPeriod",
          "numberOfOpenings",
          "applicationDeadline",
          "experience",
          "skills",
          "preferredSkills",
          "description",
          "applicationQuestions",
          "requiredDocuments",
        ]) {
          form.elements[field].value =
            field === "applicationQuestions"
              ? (job.applicationQuestions || [])
                  .map((question) => {
                    const optional = question.required ? "" : "[optional] ";
                    const prefix = question.eligibilityCheck
                      ? "[eligibility] "
                      : question.type === "yes_no"
                        ? "[yes/no] "
                        : question.type === "single_choice"
                          ? `[choice:${(question.options || []).join("|")}] `
                          : "";
                    return `${optional}${prefix}${question.question}`;
                  })
                  .join("\n")
              : field === "requiredDocuments"
                ? (job.requiredDocuments || [])
                    .map(
                      (document) =>
                        `${document.required ? "" : "[optional] "}${document.label}`,
                    )
                    .join("\n")
                : field === "skills"
                  ? (job.skills || []).join(", ")
                  : field === "preferredSkills"
                    ? (job.preferredSkills || []).join(", ")
                    : (job[field] ?? "");
        }
        form.querySelector("#employer-job-form-title").textContent =
          heading || `Edit ${job.title}`;
        form.querySelector('[type="submit"]').textContent =
          "Save job changes";
        form.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      const searchForm = document.querySelector("#job-search");
      const keywordInput = document.querySelector("#keyword");
      const locationInput = document.querySelector("#location");
      const searchView = document.querySelector("#search-view");
      const detailView = document.querySelector("#job-detail-view");
      const resultsList = document.querySelector("#results-list");
      const sourceNote = document.querySelector("#results-source-note");
      const portalStatus = document.querySelector("#portal-status");
      const authView = document.querySelector("#auth-view");
      const authCard = document.querySelector("#auth-card");
      const informationView = document.querySelector("#information-view");
      const profileView = document.querySelector("#profile-view");
      const profileContent = document.querySelector("#profile-content");
      const workspaceNav = document.querySelector("#workspace-nav");
      const authState = {
        accessToken: null,
        user: null,
        notice: "",
        noticeType: "",
        mfaSetupToken: null,
      };
      const forcedPasswordDialog = document.querySelector(
        "#forced-password-change-dialog",
      );
      const formatter = new Intl.NumberFormat("en-IN", {
        maximumFractionDigits: 0,
      });
      let toastTimer;
      let sessionReady = Promise.resolve();
      let contentRouteRequest = 0;
      let recaptchaScriptPromise = null;

      function escapeHtml(value) {
        return String(value ?? "").replace(
          /[&<>"']/g,
          (character) =>
            ({
              "&": "&amp;",
              "<": "&lt;",
              ">": "&gt;",
              '"': "&quot;",
              "'": "&#39;",
            })[character],
        );
      }

      function parseIstDateTime(value) {
        const normalized = String(value || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(normalized))
          return new Date(Number.NaN);
        return new Date(`${normalized}:00+05:30`);
      }

      function savedJobIds() {
        try {
          const saved = JSON.parse(localStorage.getItem(savedJobsKey) || "[]");
          const localIds = Array.isArray(saved) ? saved.map(String) : [];
          return [...new Set([...localIds, ...state.serverSavedJobs.keys()])];
        } catch (error) {
          showToast("Saved jobs could not be read from this browser.");
          return [];
        }
      }

      function setLocalSavedJobIds(ids) {
        localStorage.setItem(
          savedJobsKey,
          JSON.stringify([...new Set(ids.map(String))]),
        );
      }

      function updateSavedJobButtons() {
        document.querySelectorAll("[data-save-job]").forEach((button) => {
          const id = String(button.dataset.saveJob);
          const saved = savedJobIds().includes(id);
          const title =
            button.closest(".result-card, .job-card")?.querySelector("h2, h3")
              ?.innerText || "job";
          button.setAttribute("aria-pressed", String(saved));
          button.setAttribute(
            "aria-label",
            `${saved ? "Remove saved" : "Save"} ${title}`,
          );
          button.classList.toggle("saved", saved);
          button.textContent = saved ? "♥" : "♡";
        });
      }

      function showToast(message) {
        portalStatus.textContent = message;
        portalStatus.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
          portalStatus.hidden = true;
        }, 4200);
      }

      function parseSearchHash(hash = currentRouteHash) {
        const queryString = hash.includes("?")
          ? hash.slice(hash.indexOf("?") + 1)
          : "";
        const params = new URLSearchParams(queryString);
        return {
          query: params.get("query") || "",
          location: params.get("location") || "",
          page: Number.isSafeInteger(Number(params.get("page"))) &&
              Number(params.get("page")) > 0
            ? Number(params.get("page"))
            : 1,
        };
      }

      function makeSearchHash(query, locationValue, filters = {}, page = 1) {
        const params = new URLSearchParams();
        if (query.trim()) params.set("query", query.trim());
        if (locationValue.trim()) params.set("location", locationValue.trim());
        if (page > 1) params.set("page", String(page));
        Object.entries(filters).forEach(([key, value]) => {
          if (value !== undefined && value !== null && value !== "")
            params.set(key, String(value));
        });
        const suffix = params.toString();
        return `#search${suffix ? `?${suffix}` : ""}`;
      }

      function searchFilterValue(key, selector) {
        const value = document.querySelector(selector).value;
        return key === "skill" ? value.trim() : value;
      }

      function currentSearchFilterValue(key, selector) {
        const control = document.querySelector(selector);
        const value = searchFilterValue(key, selector);
        const routeValue = new URLSearchParams(
          state.searchHash.includes("?")
            ? state.searchHash.slice(state.searchHash.indexOf("?") + 1)
            : "",
        ).get(key);
        if (
          routeValue !== null &&
          control instanceof HTMLSelectElement &&
          ![...control.options].some((option) => option.value === routeValue)
        ) {
          return routeValue;
        }
        return value;
      }

      function currentSearchFilters() {
        const controls = [
          ["workplaceType", "#filter-workplace", "all"],
          ["employmentType", "#filter-employment", "all"],
          ["category", "#filter-category", "all"],
          ["industry", "#filter-industry", "all"],
          ["skill", "#filter-skill", ""],
          ["experience", "#filter-experience", "all"],
          ["company", "#filter-company", "all"],
          ["minimumSalary", "#filter-salary", "0"],
          ["maximumSalary", "#filter-salary-maximum", ""],
          ["salaryCurrency", "#filter-salary-currency", "all"],
          ["salaryPeriod", "#filter-salary-period", "all"],
          ["freshnessDays", "#filter-freshness", "all"],
          ["sort", "#sort-jobs", "newest"],
        ];
        return Object.fromEntries(
          controls
            .map(([key, selector, defaultValue]) => [
              key,
              currentSearchFilterValue(key, selector),
              defaultValue,
            ])
            .filter(
              ([, value, defaultValue]) =>
                value !== defaultValue && value !== "",
            )
            .map(([key, value]) => [key, value]),
        );
      }

      function setFilterPanelExpanded(expanded) {
        const panel = document.querySelector(".filter-panel");
        const toggle = document.querySelector("#filter-panel-toggle");
        panel.classList.toggle("is-open", expanded);
        toggle.setAttribute("aria-expanded", String(expanded));
        toggle.textContent = expanded ? "Hide filters" : "Show filters";
      }

      function applySearchRouteFilters(hash = state.searchHash) {
        const searchParams = new URLSearchParams(
            hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "",
        );
        const controls = [
            ["workplaceType", "#filter-workplace"],
            ["employmentType", "#filter-employment"],
            ["category", "#filter-category"],
            ["industry", "#filter-industry"],
            ["experience", "#filter-experience"],
            ["company", "#filter-company"],
            ["minimumSalary", "#filter-salary"],
            ["maximumSalary", "#filter-salary-maximum"],
            ["salaryCurrency", "#filter-salary-currency"],
            ["salaryPeriod", "#filter-salary-period"],
            ["freshnessDays", "#filter-freshness"],
            ["skill", "#filter-skill"],
            ["sort", "#sort-jobs"],
        ];
        controls.forEach(([key, selector]) => {
            const value = searchParams.get(key);
            if (value === null) return;
            const control = document.querySelector(selector);
            if (
              control instanceof HTMLSelectElement &&
              ![...control.options].some((option) => option.value === value)
            ) {
              return;
            }
            control.value = value;
        });
      }

      function taxonomySlug(value) {
        return value
          .normalize("NFKD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      }

      function uniqueTaxonomyValues(values) {
        const counts = new Map();
        values.forEach((value) => {
          const slug = taxonomySlug(value);
          if (slug) counts.set(slug, (counts.get(slug) || 0) + 1);
        });
        return values.filter(
          (value) => counts.get(taxonomySlug(value)) === 1,
        );
      }

      function taxonomyLandingUrl(kind, value) {
        const section = kind === "category" ? "categories" : "locations";
        return `/jobs/${section}/${taxonomySlug(value)}`;
      }

      function renderHomepageDiscovery() {
        const icons = ["⌘", "✳", "◒", "↗", "▤", "◫", "♧", "◎"];
        const categoryValues = uniqueTaxonomyValues(
          state.homepageDiscovery.categories,
        );
        const locationValues = uniqueTaxonomyValues(
          state.homepageDiscovery.locations,
        );
        const emptyMessage = state.homepageDiscoveryLoaded
          ? "No current published roles match this discovery list yet."
          : "Loading active job categories…";
        document.querySelector("#homepage-category-grid").innerHTML =
          (categoryValues.length
            ? categoryValues
            .map(
              (category, index) =>
                `<a class="category" href="${taxonomyLandingUrl("category", category)}"><span class="category-icon" aria-hidden="true">${icons[index % icons.length]}</span><span><span class="category-name">${escapeHtml(category)} <span class="category-arrow">↗</span></span><span class="category-count">Explore ${escapeHtml(category.toLowerCase())} roles</span></span></a>`,
            )
            .join("")
            : `<p class="discovery-empty">${emptyMessage}</p>`);
        document.querySelector("#homepage-location-grid").innerHTML =
          (locationValues.length
            ? locationValues
            .map(
              (location) =>
                `<a class="category" href="${taxonomyLandingUrl("location", location)}"><span class="category-icon" aria-hidden="true">⌖</span><span><span class="category-name">${escapeHtml(location)} <span class="category-arrow">↗</span></span><span class="category-count">Explore jobs in ${escapeHtml(location)}</span></span></a>`,
            )
            .join("")
            : `<p class="discovery-empty">${emptyMessage}</p>`);
      }

      function showRetryStatus(selector, message, retry) {
        const status = document.querySelector(selector);
        status.hidden = false;
        status.replaceChildren(document.createTextNode(`${message} `));
        const button = document.createElement("button");
        button.className = "button button-light";
        button.type = "button";
        button.textContent = "Retry";
        button.addEventListener("click", retry, { once: true });
        status.append(button);
      }

      async function loadHomepageDiscovery() {
        try {
          const response = await fetch("/api/jobs/discovery-options", {
            cache: "no-store",
          });
          if (!response.ok)
            throw new Error(`Discovery service returned ${response.status}.`);
          const result = await response.json();
          if (
            !result ||
            !["categories", "locations"].every(
              (key) =>
                Array.isArray(result[key]) &&
                result[key].every((value) => typeof value === "string"),
            )
          ) {
            throw new Error("Discovery service returned invalid options.");
          }
          state.homepageDiscovery = result;
          state.homepageDiscoveryLoaded = true;
          renderHomepageDiscovery();
          document.querySelector("#homepage-discovery-status").hidden = true;
        } catch {
          showRetryStatus(
            "#homepage-discovery-status",
            "Job categories and locations could not be loaded.",
            () => void loadHomepageDiscovery(),
          );
        }
      }

      async function loadHomepageEmployers() {
        const request = ++state.homepageEmployerRequest;
        const grid = document.querySelector("#homepage-employer-grid");
        try {
          const response = await fetch("/api/public-companies?limit=6");
          if (!response.ok)
            throw new Error(`Company directory returned ${response.status}.`);
          const result = await response.json();
          if (
            !result ||
            !Array.isArray(result.items) ||
            result.items.some(
              (company) =>
                !company ||
                typeof company.slug !== "string" ||
                typeof company.name !== "string" ||
                !Number.isSafeInteger(Number(company.openJobCount)),
            )
          ) {
            throw new Error("Company directory returned invalid results.");
          }
          if (request !== state.homepageEmployerRequest) return;
          grid.innerHTML = result.items.length
            ? result.items
                .map(
                  (company) =>
                    `<a class="category employer-discovery-card" href="/companies/${encodeURIComponent(company.slug)}"><span class="category-icon" aria-hidden="true">${escapeHtml(company.name.trim().charAt(0) || "?")}</span><span><span class="category-name">${escapeHtml(company.name)}</span><span class="category-count">${escapeHtml(company.industry || "Hiring team")} · ${Number(company.openJobCount)} current role${Number(company.openJobCount) === 1 ? "" : "s"}</span></span></a>`,
                )
                .join("")
            : '<p class="discovery-empty">No approved hiring companies with current published roles yet.</p>';
          document.querySelector("#homepage-employer-status").hidden = true;
        } catch {
          if (request !== state.homepageEmployerRequest) return;
          if (!grid.querySelector(".employer-discovery-card")) {
            grid.innerHTML =
              '<p class="discovery-empty">Hiring companies are temporarily unavailable.</p>';
          }
          showRetryStatus(
            "#homepage-employer-status",
            grid.querySelector(".employer-discovery-card")
              ? "Company updates could not be loaded. Showing companies from this page."
              : "The company directory could not be loaded.",
            () => void loadHomepageEmployers(),
          );
        }
      }

      function savedSearchHash(savedSearch) {
        const params = new URLSearchParams();
        if (savedSearch.query) params.set("query", savedSearch.query);
        if (savedSearch.location) params.set("location", savedSearch.location);
        const filters = savedSearch.filters || {};
        Object.entries({
          workplaceType: filters.workplaceType,
          employmentType: filters.employmentType,
          category: filters.category,
          industry: filters.industry,
          experience: filters.experience,
          company: filters.company,
          minimumSalary: filters.minimumSalary,
          maximumSalary: filters.maximumSalary,
          salaryCurrency: filters.salaryCurrency,
          salaryPeriod: filters.salaryPeriod,
          freshnessDays: filters.freshnessDays,
          sort: filters.sort,
          skill: filters.skill,
        }).forEach(([key, value]) => {
          if (value !== undefined && value !== null && value !== "")
            params.set(key, String(value));
        });
        const suffix = params.toString();
        return `#search${suffix ? `?${suffix}` : ""}`;
      }

      function renderSavedSearchEditMode() {
        const mode = document.querySelector("#saved-search-edit-mode");
        const saveButton = document.querySelector("#save-search-open");
        const editing = state.editingSavedSearch;
        mode.hidden = !editing;
        document.querySelector("#saved-search-edit-message").textContent =
          editing
            ? `Editing “${editing.name}”. Change the filters, then update this saved search.`
            : "";
        saveButton.textContent = editing
          ? "Update saved search"
          : "Save this search";
      }

      function clearSavedSearchEditState() {
        state.editingSavedSearch = null;
        state.savedSearches.clear();
        renderSavedSearchEditMode();
      }

      function employmentLabel(value) {
        return (
          {
            "full-time": "Full-time",
            "part-time": "Part-time",
            contract: "Contract",
            internship: "Internship",
            temporary: "Temporary",
          }[value] ||
          value ||
          "Employment type not specified"
        );
      }

      function workplaceLabel(value) {
        return (
          { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[value] ||
          value ||
          "Work arrangement not specified"
        );
      }

      function formatSalary(job) {
        if (job.salaryLabel) return job.salaryLabel;
        if (job.salaryMin == null && job.salaryMax == null)
          return "Salary not provided";
        const currency = job.salaryCurrency || "INR";
        const min =
          job.salaryMin == null
            ? ""
            : new Intl.NumberFormat(undefined, {
                style: "currency",
                currency,
                maximumFractionDigits: 0,
              }).format(job.salaryMin);
        const max =
          job.salaryMax == null
            ? ""
            : new Intl.NumberFormat(undefined, {
                style: "currency",
                currency,
                maximumFractionDigits: 0,
              }).format(job.salaryMax);
        const range = min && max ? `${min} – ${max}` : `${min || max}+`;
        return `${range} / ${job.salaryPeriod || "year"}`;
      }

      function deadlineLabel(value) {
        if (!value) return "";
        const date = new Date(`${value}T00:00:00`);
        return Number.isNaN(date.getTime())
          ? ""
          : `Apply by ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date)}`;
      }

      function postedLabel(value) {
        const timestamp = Date.parse(value);
        if (!Number.isFinite(timestamp)) return "Posting date not provided";
        const days = Math.max(
          0,
          Math.floor((Date.now() - timestamp) / 86400000),
        );
        if (days === 0) return "Posted today";
        if (days === 1) return "Posted 1 day ago";
        return `Posted ${days} days ago`;
      }

      function companyMark(company) {
        return escapeHtml(
          (company || "?").trim().charAt(0).toLowerCase() || "?",
        );
      }

      function companyColor(job) {
        if (["co-1", "co-2", "co-3"].includes(job.color)) return job.color;
        const letter =
          (job.company || "?").trim().toLowerCase().charCodeAt(0) || 0;
        return `co-${(letter % 3) + 1}`;
      }

      function jobCardMarkup(job, inWorkspace = false) {
        const isSaved = savedJobIds().includes(String(job.id));
        const detailHash = inWorkspace
          ? `#dashboard/job/${encodeURIComponent(job.id)}`
          : `/share/jobs/${encodeURIComponent(job.id)}`;
        const meta = [
          employmentLabel(job.employmentType),
          workplaceLabel(job.workplaceType),
          job.experience,
          Number.isSafeInteger(job.numberOfOpenings)
            ? `${job.numberOfOpenings} opening${job.numberOfOpenings === 1 ? "" : "s"}`
            : "",
          deadlineLabel(job.applicationDeadline),
        ]
          .filter(Boolean)
          .map((item) => `<span>${escapeHtml(item)}</span>`)
          .join("");
        return `<article class="result-card">
        <div class="result-card-main">
          <span class="company-icon ${companyColor(job)}" aria-hidden="true">${job.mark ? escapeHtml(job.mark) : companyMark(job.company)}</span>
          <div class="result-card-copy">
            <h2><a class="result-open" href="${detailHash}">${escapeHtml(job.title)}</a></h2>
            <p class="result-company">${job.organizationId ? `<a href="/companies/id/${encodeURIComponent(job.organizationId)}">${escapeHtml(job.company)}</a>` : escapeHtml(job.company)} · ${escapeHtml(job.location)}</p>
            ${job.featuredPlacementTypes?.some((type) => type === "homepage" || type === "search") ? '<span class="preview-badge">Featured</span>' : ""}
            <div class="result-meta">${meta}</div>
          </div>
        </div>
        <div class="result-aside">
          ${job.isPreview ? '<span class="preview-badge">Preview</span>' : ""}
          <strong>${escapeHtml(formatSalary(job))}</strong>
          <span>${escapeHtml(postedLabel(job.createdAt))}</span>
          <button class="save-button${isSaved ? " saved" : ""}" type="button" data-save-job="${escapeHtml(job.id)}" aria-label="${isSaved ? "Remove saved" : "Save"} ${escapeHtml(job.title)}" aria-pressed="${isSaved}">${isSaved ? "♥" : "♡"}</button>
        </div>
      </article>`;
      }

      function renderHomepageJobs(jobs, isPreview, total = jobs.length) {
        const list = document.querySelector("#job-list");
        list.innerHTML = jobs
          .slice(0, 3)
          .map(
            (job) => {
              const isSaved = savedJobIds().includes(String(job.id));
              return `
        <article class="job-card">
          <div class="job-card-top"><span class="company-icon ${companyColor(job)}" aria-hidden="true">${job.mark ? escapeHtml(job.mark) : companyMark(job.company)}</span>
            ${job.isPreview ? '<span class="preview-badge">Preview</span>' : ""}
            ${job.featuredPlacementTypes?.includes("homepage") ? '<span class="preview-badge">Featured</span>' : ""}
            <button class="save-button${isSaved ? " saved" : ""}" type="button" data-save-job="${escapeHtml(job.id)}" aria-label="${isSaved ? "Remove saved" : "Save"} ${escapeHtml(job.title)}" aria-pressed="${isSaved}">${isSaved ? "♥" : "♡"}</button></div>
          <h3><a class="result-open" href="/share/jobs/${encodeURIComponent(job.id)}">${escapeHtml(job.title)}</a></h3>
          <p class="job-company">${job.organizationId ? `<a href="/companies/id/${encodeURIComponent(job.organizationId)}">${escapeHtml(job.company)}</a>` : escapeHtml(job.company)} · ${escapeHtml(job.location)}</p>
          <div class="job-meta"><span>${escapeHtml(employmentLabel(job.employmentType))}</span><span>${escapeHtml(workplaceLabel(job.workplaceType))}</span>${job.experience ? `<span>${escapeHtml(job.experience)}</span>` : ""}</div>
          <div class="job-footer"><span><strong>${escapeHtml(formatSalary(job))}</strong><br>Salary range as provided</span><span class="fresh">${escapeHtml(postedLabel(job.createdAt))}</span></div>
        </article>`;
            },
          )
          .join("");
        const note = document.querySelector("#featured-source-note");
        note.hidden = !isPreview;
        note.classList.remove("error");
        document.querySelector("#search-status").textContent =
          `${total} published job${total === 1 ? "" : "s"} available.`;
      }

      async function loadFeaturedJobs() {
        const request = ++state.featuredRequest;
        try {
          const response = await fetch("/api/jobs");
          if (!response.ok)
            throw new Error(`Job service returned ${response.status}.`);
          const result = await response.json();
          if (!result || !Array.isArray(result.items))
            throw new Error("The job service returned an unexpected response.");
          if (request !== state.featuredRequest) return;
          const jobs = result.items;
          if (jobs.length) {
            renderHomepageJobs(jobs, false, result.total);
          } else {
            document.querySelector("#job-list").innerHTML =
              '<div class="empty-state"><h2>No published roles yet</h2><p>Approved live vacancies will appear here as soon as employers publish them.</p></div>';
            document.querySelector("#featured-source-note").hidden = true;
            document.querySelector("#search-status").textContent =
              "0 published jobs available.";
          }
        } catch (error) {
          if (request !== state.featuredRequest) return;
          if (document.querySelector("#job-list .job-card")) {
            showRetryStatus(
              "#featured-source-note",
              "Live listings could not be refreshed. Showing roles loaded with this page.",
              () => void loadFeaturedJobs(),
            );
            document
              .querySelector("#featured-source-note")
              .classList.add("error");
            return;
          }
          document.querySelector("#job-list").innerHTML =
            '<div class="empty-state"><h2>Published roles unavailable</h2><p>The live job service could not be reached. Please try again.</p><button class="button button-dark" id="retry-featured-jobs" type="button">Retry</button></div>';
          document
            .querySelector("#retry-featured-jobs")
            .addEventListener("click", () => void loadFeaturedJobs());
          const note = document.querySelector("#featured-source-note");
          note.hidden = false;
          note.classList.add("error");
          note.textContent = `Live job listings could not be loaded (${error instanceof Error ? error.message : "network error"}).`;
          document.querySelector("#search-status").textContent =
            "Live role data unavailable.";
        }
      }

      function setSourceNote(text, type = "preview") {
        sourceNote.hidden = !text;
        sourceNote.classList.toggle("error", type === "error");
        sourceNote.textContent = text;
      }

      function populateCompanyFilter(companies) {
        const select = document.querySelector("#filter-company");
        const current = select.value;
        select.innerHTML =
          '<option value="all">Any company</option>' +
          companies
            .map(
              (company) =>
                `<option value="${escapeHtml(company)}">${escapeHtml(company)}</option>`,
            )
            .join("");
        if (companies.includes(current)) select.value = current;
        if (state.searchHash.startsWith("#search")) {
          applySearchRouteFilters();
        }
      }

      function populateTaxonomyFilter(selector, values, prompt) {
        const select = document.querySelector(selector);
        const current = select.value;
        select.replaceChildren(new Option(prompt, "all"));
        values.forEach((value) => select.add(new Option(value.replaceAll("-", " "), value)));
        if (values.includes(current)) select.value = current;
      }

      async function loadJobTaxonomies() {
        const [optionsResponse, discoveryResponse] = await Promise.all([
          fetch("/api/jobs/options", { cache: "no-store" }),
          fetch("/api/jobs/discovery-options", { cache: "no-store" }),
        ]);
        if (!optionsResponse.ok)
          throw new Error(`Job options service returned ${optionsResponse.status}.`);
        if (!discoveryResponse.ok)
          throw new Error(`Active job options returned ${discoveryResponse.status}.`);
        const [options, discovery] = await Promise.all([
          optionsResponse.json(),
          discoveryResponse.json(),
        ]);
        const keys = ["categories", "industries", "locations", "employmentTypes", "workplaceTypes"];
        if (!options || keys.some((key) => !Array.isArray(options[key]) || options[key].some((value) => typeof value !== "string")))
          throw new Error("The job options service returned an unexpected response.");
        if (
          !discovery ||
          keys.some(
            (key) =>
              !Array.isArray(discovery[key]) ||
              discovery[key].some((value) => typeof value !== "string"),
          )
        )
          throw new Error("Active job options returned an unexpected response.");
        if (
          !Array.isArray(options.applicationStages) ||
          options.applicationStages.some(
            (stage) =>
              !stage ||
              typeof stage.key !== "string" ||
              typeof stage.label !== "string" ||
              !Array.isArray(stage.transitions),
          )
        )
          throw new Error("The application stage options are invalid.");
        state.jobTaxonomies = options;
        populateTaxonomyFilter("#filter-workplace", discovery.workplaceTypes, "Any arrangement");
        populateTaxonomyFilter("#filter-employment", discovery.employmentTypes, "Any employment type");
        populateTaxonomyFilter("#filter-category", discovery.categories, "Any category");
        populateTaxonomyFilter("#filter-industry", discovery.industries, "Any industry");
        const locations = document.querySelector("#job-location-suggestions");
        locations.replaceChildren(...discovery.locations.map((value) => new Option(value, value)));
        document
          .querySelector("#profile-location-suggestions")
          .replaceChildren(...options.locations.map((value) => new Option(value, value)));
        if (currentRouteHash === "#careers") renderInformationPage("careers");
        if (currentRouteHash.startsWith("#search")) {
          applySearchRouteFilters(currentRouteHash);
          setFilterPanelExpanded(
            Object.keys(currentSearchFilters()).length > 0,
          );
          const { query, location: place } = parseSearchHash(currentRouteHash);
          void searchJobs(query, place, state.page);
        }
      }

      async function loadJobTaxonomiesWithStatus() {
        try {
          await loadJobTaxonomies();
          document.querySelector("#homepage-options-status").hidden = true;
        } catch {
          showRetryStatus(
            "#homepage-options-status",
            "Search filters are using defaults. Updated options could not be loaded.",
            () => void loadJobTaxonomiesWithStatus(),
          );
        }
      }

      function applicationStatusLabel(status) {
        const configured = state.jobTaxonomies.applicationStages?.find(
          (stage) => stage.key === status,
        );
        if (configured) return configured.label;
        const systemLabels = {
          offer: "Offer",
          offer_expired: "Offer expired",
          offer_accepted: "Offer accepted",
          offer_declined: "Offer declined",
          hired: "Hired",
          withdrawal_requested: "Withdrawal requested",
          withdrawn: "Withdrawn",
        };
        return systemLabels[status] || String(status || "").replace(/[-_]/g, " ");
      }

      function renderResults() {
        const pageCount = Math.max(
          1,
          Math.ceil(state.searchTotal / state.searchLimit),
        );
        const visibleJobs = state.jobs;
        document.querySelector("#results-count").textContent =
          `${state.searchTotal} ${state.searchTotal === 1 ? "role" : "roles"}`;
        const terms = parseSearchHash();
        const searchLabel = [terms.query, terms.location]
          .filter(Boolean)
          .join(" · ");
        document.querySelector("#results-summary").textContent =
          state.searchTotal
            ? `${searchLabel ? `Results for ${searchLabel}. ` : ""}Compare role details, location, work style, and salary before choosing your next step.`
            : "Try a broader search or clear filters to see more opportunities.";

        const pagination = document.querySelector("#pagination");
        pagination.hidden = pageCount <= 1;
        document.querySelector("#page-indicator").textContent =
          `Page ${state.page} of ${pageCount}`;
        document.querySelector("#previous-page").disabled = state.page <= 1;
        document.querySelector("#next-page").disabled = state.page >= pageCount;
        if (visibleJobs.length) {
          resultsList.innerHTML = visibleJobs.map(jobCardMarkup).join("");
        } else {
          const emptyText = state.searchError
            ? state.searchErrorMessage ||
              "The job service could not be reached. Try again when the service is available."
            : state.noMatches
              ? "No published roles match this search yet. Try a different title, skill, or location."
              : "No roles match these filters. Try changing or clearing a filter.";
          resultsList.innerHTML = `<div class="empty-state"><h2>${state.searchError ? state.searchErrorKind === "validation" ? "Check search filters" : "Job listings unavailable" : "No matching roles yet"}</h2><p>${escapeHtml(emptyText)}</p>${state.searchError && state.searchErrorKind !== "validation" ? '<button class="button button-dark" type="button" id="empty-retry">Retry this search</button> ' : ""}<button class="button button-light" type="button" id="empty-reset">Clear search and filters</button></div>`;
          document.querySelector("#empty-retry")?.addEventListener("click", () => {
            const terms = parseSearchHash(state.searchHash);
            void searchJobs(terms.query, terms.location, state.page);
          });
          document
            .querySelector("#empty-reset")
            .addEventListener("click", () => {
              document.querySelector("#filter-workplace").value = "all";
              document.querySelector("#filter-employment").value = "all";
              document.querySelector("#filter-category").value = "all";
              document.querySelector("#filter-industry").value = "all";
              document.querySelector("#filter-skill").value = "";
              document.querySelector("#filter-experience").value = "all";
              document.querySelector("#filter-company").value = "all";
              document.querySelector("#filter-salary").value = "0";
              document.querySelector("#filter-salary-maximum").value = "";
              document.querySelector("#filter-salary-currency").value = "all";
              document.querySelector("#filter-salary-period").value = "all";
              document.querySelector("#filter-freshness").value = "all";
              document.querySelector("#sort-jobs").value = "newest";
              keywordInput.value = "";
              locationInput.value = "";
              setFilterPanelExpanded(false);
              navigate(makeSearchHash("", ""));
            });
        }
      }

      async function searchJobs(query, locationValue, page = 1) {
        const request = ++state.searchRequest;
        state.page = page;
        state.searchError = false;
        state.searchErrorKind = "";
        state.searchErrorMessage = "";
        state.noMatches = false;
        resultsList.innerHTML =
          '<div class="empty-state"><p>Finding relevant roles…</p></div>';
        document.querySelector("#results-count").textContent = "Loading roles…";
        setSourceNote("");
        const params = new URLSearchParams();
        if (query) params.set("q", query);
        if (locationValue) params.set("location", locationValue);
        params.set("page", String(page));
        params.set("limit", String(state.searchLimit));
        const filters = [
          ["workplaceType", "#filter-workplace", "all"],
          ["employmentType", "#filter-employment", "all"],
          ["category", "#filter-category", "all"],
          ["industry", "#filter-industry", "all"],
          ["experience", "#filter-experience", "all"],
          ["company", "#filter-company", "all"],
          ["minimumSalary", "#filter-salary", "0"],
          ["maximumSalary", "#filter-salary-maximum", ""],
          ["salaryCurrency", "#filter-salary-currency", "all"],
          ["salaryPeriod", "#filter-salary-period", "all"],
          ["freshnessDays", "#filter-freshness", "all"],
          ["skill", "#filter-skill", ""],
          ["sort", "#sort-jobs", "newest"],
        ];
        for (const [key, selector, defaultValue] of filters) {
          const value = currentSearchFilterValue(key, selector);
          if (value !== defaultValue && value !== "") params.set(key, value);
        }
        try {
          const response = await fetch(`/api/jobs?${params}`);
          if (!response.ok) {
            let message = `Job service returned ${response.status}.`;
            try {
              const errorBody = await response.json();
              if (typeof errorBody.message === "string") {
                message = errorBody.message;
              } else if (Array.isArray(errorBody.message)) {
                message = errorBody.message.join(" ");
              }
            } catch {
              message = `Job service returned ${response.status}.`;
            }
            state.searchErrorKind =
              response.status === 400 ? "validation" : "service";
            throw new Error(message);
          }
          const result = await response.json();
          if (request !== state.searchRequest) return;
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Array.isArray(result.companies) ||
            result.items.some(
              (job) =>
                !job ||
                typeof job.id !== "number" ||
                typeof job.title !== "string",
            )
          ) {
            throw new Error("The job service returned an unexpected response.");
          }
          populateCompanyFilter(result.companies);
          state.searchTotal = result.total;
          state.searchError = false;
          const hasFilters = filters.some(
            ([key, selector, defaultValue]) => {
              const value = searchFilterValue(key, selector);
              return (
                key !== "sort" &&
                value !== defaultValue &&
                value !== ""
              );
            },
          );
          state.noMatches =
            result.total === 0 && Boolean(query || locationValue || hasFilters);
          if (result.total === 0 && !query && !locationValue && !hasFilters) {
            state.jobs = [];
            state.searchTotal = 0;
            setSourceNote(
              "No published roles are available yet.",
            );
          } else {
            state.jobs = result.items.map((job) => ({
              ...job,
              isPreview: false,
            }));
            setSourceNote(
              result.total
                ? "Showing published roles from the live job service."
                : "",
            );
          }
        } catch (error) {
          if (request !== state.searchRequest) return;
          state.jobs = [];
          state.searchTotal = 0;
          state.searchError = true;
          state.searchErrorMessage =
            error instanceof Error
              ? error.message
              : "The job service could not be reached.";
          state.searchErrorKind ||= "service";
          setSourceNote(state.searchErrorMessage, "error");
        }
        renderResults();
      }

      function detailMarkup(
        job,
        application = null,
        workspace = false,
        profile = null,
        quickApplyPreference = null,
        previouslyWithdrawn = false,
      ) {
        const hasCleanResume =
          profile?.hasResume && profile.resumeScanStatus === "clean";
        const withdrawnApplication =
          previouslyWithdrawn || application?.status === "withdrawn";
        if (withdrawnApplication) application = null;
        const meta = [
          employmentLabel(job.employmentType),
          workplaceLabel(job.workplaceType),
          job.experience,
        ]
          .filter(Boolean)
          .map((item) => `<span>${escapeHtml(item)}</span>`)
          .join("");
        const description =
          job.description?.trim() ||
          "The employer has not provided a detailed job description yet.";
        const skills = Array.isArray(job.skills)
          ? job.skills.filter((skill) => typeof skill === "string" && skill.trim())
          : [];
        const preferredSkills = Array.isArray(job.preferredSkills)
          ? job.preferredSkills.filter(
              (skill) => typeof skill === "string" && skill.trim(),
            )
          : [];
        const quickApplyEligible =
          !(job.applicationQuestions || []).length &&
          !(job.requiredDocuments || []).length;
        const applicationNote = application?.coverLetter
          ? `<div class="application-note"><strong>Your submitted note</strong><p>${escapeHtml(application.coverLetter)}</p></div>`
          : "";
        const applicationPanel = job.isPreview
          ? `<p>This is an illustrative listing, not an open vacancy.</p><button class="button button-dark apply-unavailable" type="button" disabled>Preview listing</button>`
          : application
            ? `<p>You applied to this role on ${escapeHtml(new Date(application.createdAt).toLocaleDateString())}. Current status: <strong>${escapeHtml(applicationStatusLabel(application.status || "submitted"))}</strong>.</p><a class="button button-dark" href="#dashboard/applications">View application status</a>${applicationNote}`
            : workspace
              ? `<p>Submit an application to add this role to your account’s application tracker. After an employer confirms a withdrawal, you may apply again while the role remains open.</p>
              <form class="application-form" id="candidate-application-form" data-job-id="${escapeHtml(job.id)}" data-allow-contact="${profile?.allowRecruiterContact ? "true" : "false"}" data-quick-apply-saved="${quickApplyPreference ? "true" : "false"}" data-quick-apply-resume="${quickApplyPreference?.includeResume ? "true" : "false"}" data-quick-apply-profile="${quickApplyPreference?.shareProfile ? "true" : "false"}">
                  <div class="workspace-notice" role="note">Your account name is always shared with the employer. Profile sharing adds your profile snapshot; contact details follow your contact setting. Resume sharing is a separate choice.</div>
                ${withdrawnApplication ? '<div class="workspace-notice" role="note">Your previous application was withdrawn. You may submit a new application while this role is open.</div>' : ""}
                ${(Array.isArray(job.requiredDocuments) ? job.requiredDocuments : []).length ? `<section class="application-documents"><h3>Documents requested by the employer</h3>${job.requiredDocuments.map((document) => `<label>${escapeHtml(document.label)}${document.required ? " <span>(required)</span>" : " <span>(optional)</span>"}<input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" data-application-document="${escapeHtml(document.id)}" data-application-document-required="${document.required ? "true" : "false"}"><button class="button" type="button" data-upload-application-document="${escapeHtml(document.id)}">Upload document</button><small role="status" data-application-document-status="${escapeHtml(document.id)}">PDF or DOCX, up to 8 MB.</small></label>`).join("")}</section>` : ""}
                ${(Array.isArray(job.applicationQuestions)
                  ? job.applicationQuestions
                  : []
                )
                  .map(
                    (
                      question,
                    ) => {
                      const type = question.type || "text";
                      const choices =
                        type === "yes_no"
                          ? ["yes", "no"]
                          : type === "single_choice"
                            ? question.options || []
                            : [];
                      const input =
                        choices.length
                          ? `<select name="applicationAnswer:${escapeHtml(question.id)}" data-application-question="${escapeHtml(question.id)}"${question.required ? " required" : ""}><option value="">Choose an answer</option>${choices.map((choice) => `<option value="${escapeHtml(choice)}">${escapeHtml(choice)}</option>`).join("")}</select>`
                          : `<textarea name="applicationAnswer:${escapeHtml(question.id)}" data-application-question="${escapeHtml(question.id)}" maxlength="2000"${question.required ? " required" : ""}></textarea>`;
                      return `<label>${escapeHtml(question.question)}${question.required ? " <span>(required)</span>" : ""}
                  ${input}${question.eligibilityCheck ? "<small>Some answers may be flagged for employer review; they do not automatically reject your application.</small>" : ""}
                </label>`;
                    }
                  )
                  .join("")}
                <label for="application-cover-letter">Short note <span>(optional)</span>
                  <textarea id="application-cover-letter" name="coverLetter" maxlength="5000" placeholder="Briefly introduce yourself and explain your interest in this role."></textarea>
                    <small>Do not include sensitive personal information in this note.</small>
                </label>
                  <div class="profile-checkboxes">
                    <label class="profile-checkbox"><input name="includeResume" type="checkbox"${quickApplyPreference?.includeResume ? " checked" : ""}${hasCleanResume || quickApplyPreference?.includeResume ? "" : " disabled"}>Include my uploaded resume${hasCleanResume ? ` (${escapeHtml(profile.resumeFileName)})` : profile?.hasResume ? " (unavailable until its security scan is clean)" : " (upload one in My profile first)"}</label>
                    <label class="profile-checkbox"><input name="shareProfile" type="checkbox"${quickApplyPreference?.shareProfile ? " checked" : ""}${profile?.shareProfileOnApplication && profile?.profileVisibility !== "private" ? "" : " disabled"}>Share my profile details with this employer${profile?.shareProfileOnApplication && profile?.profileVisibility !== "private" ? "" : " (enable application sharing and choose Applications or Recruiters visibility in My profile first)"}</label>
                  </div>
                  ${quickApplyEligible ? `<section class="application-review"><h3>Optional quick apply</h3><p>Save the resume and profile-sharing choices above specifically for this role. Quick apply submits immediately with those saved choices; it is available only when this role does not request documents or answers.</p>${quickApplyPreference?.includeResume && !hasCleanResume ? '<p class="workspace-notice" role="status">Quick apply is paused because the saved resume is unavailable. Upload a clean resume or update your sharing choices to continue.</p>' : ""}<div class="application-review-actions"><button class="button" type="button" data-save-quick-apply>${quickApplyPreference ? "Update saved quick-apply choices" : "Save these choices for quick apply"}</button><button class="button button-dark" type="button" data-quick-apply${quickApplyPreference ? "" : " hidden"}${quickApplyPreference?.includeResume && !hasCleanResume ? " disabled" : ""}>Quick apply using saved choices</button></div></section>` : `<p class="workspace-muted">This role requests answers or documents, so use the reviewed application form.</p>`}
                  <section class="application-review" id="application-review" hidden aria-live="polite">
                    <h3>Review before submitting</h3>
                    <p><strong>Applying as:</strong> <span id="application-review-name"></span></p>
                    <p><strong>Email:</strong> <span id="application-review-email"></span></p>
                    <p><strong>Your note:</strong> <span id="application-review-note"></span></p>
                    <div id="application-review-answers"></div>
                    <p><strong>Resume:</strong> <span id="application-review-resume"></span></p>
                    <p><strong>Profile sharing:</strong> <span id="application-review-profile"></span></p>
                </section>
                <p role="status" aria-live="polite"></p>
                <div class="application-review-actions">
                  <button class="button button-dark" type="button" data-review-application>Review application <span aria-hidden="true">→</span></button>
                  <button class="button button-dark" type="submit" data-confirm-application hidden>Confirm &amp; submit application</button>
                  <button class="button" type="button" data-edit-application hidden>Edit application</button>
                </div>
              </form>`
              : authState.user?.role === "candidate"
                ? `<p>You’re signed in. Continue to your application form.</p><a class="button button-dark" href="#dashboard/job/${encodeURIComponent(job.id)}">Continue to apply</a>`
                : authState.user
                  ? "<p>A candidate account is required to apply for this role.</p>"
                  : `<p>Sign in to your candidate workspace to apply for this role.</p><a class="button button-dark" data-return-job-application="${escapeHtml(job.id)}" href="#sign-in?returnToJob=${encodeURIComponent(job.id)}">Sign in to apply</a>`;
        const reportPanel =
          !job.isPreview && /^\d+$/.test(String(job.id))
            ? ["candidate", "employer"].includes(authState.user?.role)
              ? `<form class="application-form job-report-form" data-report-target="job" data-report-id="${escapeHtml(job.id)}">
              <h3>Report this listing</h3>
              <label>Reason
                <select name="reason" required>
                  <option value="misleading">Misleading or fraudulent</option>
                  <option value="spam">Spam or duplicate</option>
                  <option value="discriminatory">Discriminatory content</option>
                  <option value="inaccurate">Inaccurate or expired details</option>
                  <option value="other">Other concern</option>
                </select>
              </label>
              <label>Additional details <span>(optional)</span>
                <textarea name="details" maxlength="2000" rows="3"></textarea>
              </label>
              <p role="status" aria-live="polite"></p>
              <button class="button button-light" type="submit">Send report</button>
            </form>
            ${job.organizationId ? `<form class="application-form job-report-form" data-report-target="company" data-report-id="${escapeHtml(job.organizationId)}">
              <h3>Report this company</h3>
              <label>Reason
                <select name="reason" required>
                  <option value="misleading">Misleading or fraudulent</option>
                  <option value="spam">Spam or duplicate</option>
                  <option value="discriminatory">Discriminatory conduct</option>
                  <option value="inaccurate">Inaccurate company information</option>
                  <option value="other">Other concern</option>
                </select>
              </label>
              <label>Additional details <span>(optional)</span>
                <textarea name="details" maxlength="2000" rows="3"></textarea>
              </label>
              <p role="status" aria-live="polite"></p>
              <button class="button button-light" type="submit">Send company report</button>
            </form>` : ""}`
              : `<p><a href="#sign-in">Sign in</a> to report a concern about this listing or company.</p>`
            : "";
        return `<article class="detail-main">
        <div class="detail-heading">
          <span class="company-icon ${companyColor(job)}" aria-hidden="true">${job.mark ? escapeHtml(job.mark) : companyMark(job.company)}</span>
          <div><div class="view-eyebrow">${job.isPreview ? "Illustrative preview listing" : "Published job listing"}</div>
            <h1 id="detail-title" tabindex="-1">${escapeHtml(job.title)}</h1>
            <p class="detail-company">${job.organizationId ? `<a href="/companies/id/${encodeURIComponent(job.organizationId)}">${escapeHtml(job.company)}</a>` : escapeHtml(job.company)} · ${escapeHtml(job.location)}</p>
          </div>
        </div>
        <div class="detail-meta">${meta}</div>
        <div class="detail-salary"><strong>${escapeHtml(formatSalary(job))}</strong><span>Salary range as provided by the listing${job.isPreview ? " · example only" : ""}</span></div>
        ${skills.length || preferredSkills.length ? `<section class="detail-description"><h2>Skills</h2>${skills.length ? `<p><strong>Required:</strong> ${skills.map((skill) => escapeHtml(skill)).join(" · ")}</p>` : ""}${preferredSkills.length ? `<p><strong>Preferred:</strong> ${preferredSkills.map((skill) => escapeHtml(skill)).join(" · ")}</p>` : ""}</section>` : ""}
        ${!job.isPreview && /^\d+$/.test(String(job.id)) ? `<p><a class="text-link" href="/share/jobs/${encodeURIComponent(job.id)}" target="_blank" rel="noopener noreferrer">Open shareable job page ↗</a> <button class="button button-light" type="button" data-share-job="${escapeHtml(job.id)}">Share job</button></p>` : ""}
        <section class="detail-description"><h2>About this role</h2><p id="detail-description-text"></p></section>
      </article>
      <aside class="detail-aside">
        <h2>Interested in this role?</h2>
        ${applicationPanel}
        ${reportPanel}
        <div class="detail-posted">${escapeHtml(postedLabel(job.createdAt))}</div>
      </aside>`;
      }

      async function showJobDetail(jobId) {
        const request = ++state.detailRequest;
        const detail = document.querySelector("#detail-content");
        const note = document.querySelector("#detail-source-note");
        note.hidden = true;
        detail.innerHTML =
          '<div class="empty-state"><p>Loading job details…</p></div>';
        if (!/^\d+$/.test(jobId)) {
          detail.innerHTML =
            '<div class="empty-state"><h2 tabindex="-1">Job not found</h2><p>This job link is not valid. Return to the results to choose another role.</p></div>';
          detail.querySelector("h2").focus({ preventScroll: true });
          return;
        }
        try {
          await sessionReady;
          if (request !== state.detailRequest) return;
          if (authState.user?.role === "candidate") {
            state.dashboardJobReturn = state.searchHash.startsWith("#search")
              ? state.searchHash
              : "#dashboard/jobs";
            sessionStorage.setItem(
              "esllp-dashboard-job-return",
              state.dashboardJobReturn,
            );
            navigate(`#dashboard/job/${encodeURIComponent(jobId)}`);
            return;
          }
          const response = await fetch(
            `/api/jobs/${encodeURIComponent(jobId)}`,
          );
          if (!response.ok)
            throw new Error(
              response.status === 404
                ? "This job is no longer available."
                : `Job service returned ${response.status}.`,
            );
          const job = await response.json();
          if (request !== state.detailRequest) return;
          if (
            !job ||
            Number(job.id) !== Number(jobId) ||
            typeof job.title !== "string"
          )
            throw new Error("The job service returned an unexpected response.");
          const description = String(job.description || "")
            .replace(/<[^>]*>/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 300);
          setPageMetadata(
            `${job.title} at ${job.company} — esllp`,
            description || `${job.title} at ${job.company} in ${job.location}.`,
            `/share/jobs/${encodeURIComponent(job.id)}`,
          );
          detail.innerHTML = detailMarkup({ ...job, isPreview: false });
          detail.querySelector("#detail-description-text").textContent =
            job.description?.trim() ||
            "The employer has not provided a detailed job description yet.";
          detail.querySelector("#detail-title").focus({ preventScroll: true });
        } catch (error) {
          if (request !== state.detailRequest) return;
          note.hidden = false;
          note.classList.add("error");
          note.textContent =
            error instanceof Error
              ? error.message
              : "Job details could not be loaded.";
          detail.innerHTML =
            '<div class="empty-state"><h2 tabindex="-1">Job details unavailable</h2><p>Return to the results and try again. We do not replace a failed live listing with sample information.</p></div>';
          detail.querySelector("h2").focus({ preventScroll: true });
        }
      }

      async function submitUserReport(event) {
        const form = event.target.closest("[data-report-target]");
        if (!form) return;
        event.preventDefault();
        if (form.dataset.reportSubmitted === "true") return;
        if (!form.reportValidity()) return;
        const button = form.querySelector('[type="submit"]');
        const status = form.querySelector('[role="status"]');
        const formData = new FormData(form);
        button.disabled = true;
        status.textContent = "";
        try {
          await readAuthResponse(
            await authenticatedFetch("/api/reports", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                targetType: form.dataset.reportTarget,
                targetId: Number(form.dataset.reportId),
                reason: formData.get("reason"),
                details:
                  String(formData.get("details") || "").trim() || undefined,
              }),
            }),
          );
          form.dataset.reportSubmitted = "true";
          status.textContent =
            "Report received. Thank you for helping us keep the community safe.";
          button.disabled = true;
          button.textContent = "Report received";
          form.querySelectorAll("select, textarea").forEach((field) => {
            field.disabled = true;
          });
          const newReport = document.createElement("button");
          newReport.className = "button button-light";
          newReport.type = "button";
          newReport.dataset.reportNew = "";
          newReport.textContent = "Start a new report";
          button.insertAdjacentElement("afterend", newReport);
        } catch (error) {
          status.textContent = displayAuthError(error);
        } finally {
          if (form.dataset.reportSubmitted !== "true") button.disabled = false;
        }
      }

      document
        .querySelector("#detail-content")
        .addEventListener("submit", submitUserReport);
      profileContent.addEventListener("submit", submitUserReport);
      document.addEventListener("click", (event) => {
        const newReport = event.target.closest("[data-report-new]");
        if (!newReport) return;
        const form = newReport.closest("form[data-report-target]");
        if (!form) return;
        form.reset();
        form.dataset.reportSubmitted = "false";
        form.querySelectorAll("select, textarea").forEach((field) => {
          field.disabled = false;
        });
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = false;
        submit.textContent =
          form.dataset.reportTarget === "company"
            ? "Send company report"
            : "Send report";
        form.querySelector('[role="status"]').textContent = "";
        newReport.remove();
      });

      function hideViews() {
        contentRouteRequest += 1;
        searchView.hidden = true;
        detailView.hidden = true;
        authView.hidden = true;
        informationView.hidden = true;
        profileView.hidden = true;
        document.body.classList.remove(
          "search-mode",
          "detail-mode",
          "auth-mode",
          "info-mode",
        );
      }

      function navigate(hash) {
        currentRouteHash = hash;
        if (routeHashFromLocation() === hash) {
          route();
        } else {
          history.pushState(history.state, "", routePathFromHash(hash));
          route();
        }
      }

      function replaceRoute(hash) {
        currentRouteHash = hash;
        history.replaceState(history.state, "", routePathFromHash(hash));
      }

      function updateAuthNavigation() {
        const loginLink = document.querySelector("[data-auth-login]");
        const signupLink = document.querySelector("[data-auth-signup]");
        loginLink.textContent = authState.user ? "My account" : "Log in";
        signupLink.hidden = Boolean(authState.user);
        loginLink.href = !authState.user
          ? "#sign-in"
          : ["admin", "superadmin"].includes(authState.user.role)
            ? "/admin/"
            : "#dashboard";
      }

      function setMainNavigationCurrent(href) {
        document.querySelectorAll("#main-nav a").forEach((link) => {
          if (href && link.getAttribute("href") === href) {
            link.setAttribute("aria-current", "page");
          } else {
            link.removeAttribute("aria-current");
          }
        });
      }

      function authRouteName(hash = currentRouteHash) {
        return hash.slice(1).split("?")[0];
      }

      function redirectAuthenticatedUser() {
        if (!authState.user) return;
        if (["staff", "admin", "superadmin"].includes(authState.user.role)) {
          sessionStorage.removeItem("esllp-pending-application-job");
          window.location.assign("/admin/");
          return;
        }
        const returnToJob =
          new URLSearchParams(currentRouteHash.split("?")[1] || "").get(
            "returnToJob",
          ) || sessionStorage.getItem("esllp-pending-application-job");
        if (
          authState.user.role === "candidate" &&
          returnToJob &&
          /^\d+$/.test(returnToJob)
        ) {
          sessionStorage.removeItem("esllp-pending-application-job");
          state.dashboardJobReturn = state.searchHash.startsWith("#search")
            ? state.searchHash
            : "#dashboard/jobs";
          sessionStorage.setItem(
            "esllp-dashboard-job-return",
            state.dashboardJobReturn,
          );
          navigate(`#dashboard/job/${encodeURIComponent(returnToJob)}`);
          return;
        }
        sessionStorage.removeItem("esllp-pending-application-job");
        navigate("#dashboard");
      }

      function showForcedPasswordChange() {
        if (!forcedPasswordDialog.open) forcedPasswordDialog.showModal();
        document.querySelector("#forced-current-password").focus();
      }

      function setAuthNotice(message, type = "") {
        authState.notice = message;
        authState.noticeType = type;
        const notice = authCard.querySelector("#auth-notice");
        if (notice) {
          notice.textContent = message;
          notice.classList.toggle("error", type === "error");
        }
      }

      function displayAuthError(error) {
        if (error instanceof Error && error.message) return error.message;
        return "We could not complete that request. Please try again.";
      }

      async function readAuthResponse(response) {
        let payload;
        try {
          payload = await response.json();
        } catch {
          if (!response.ok) {
            throw new Error(
              `Account service returned ${response.status}. Please try again when it is available.`,
            );
          }
          throw new Error(
            "The account service returned an unexpected response.",
          );
        }
        if (!response.ok) {
          const message = Array.isArray(payload?.message)
            ? payload.message.join(" ")
            : payload?.message;
          throw new Error(
            typeof message === "string"
              ? message
              : `Account service returned ${response.status}.`,
          );
        }
        return payload;
      }

      function validAuthPayload(payload) {
        return (
          payload &&
          typeof payload.accessToken === "string" &&
          payload.accessToken.length > 0 &&
          payload.user &&
          Number.isSafeInteger(payload.user.id) &&
          typeof payload.user.email === "string" &&
          typeof payload.user.displayName === "string" &&
          typeof payload.user.role === "string" &&
          ["not_applicable", "pending", "approved", "rejected"].includes(
            payload.user.employerApprovalStatus,
          )
        );
      }

      async function completeCandidateSignIn(payload) {
        if (!validAuthPayload(payload) || payload.user.role !== "candidate") {
          throw new Error("Candidate sign-in returned an unexpected response.");
        }
        if (authState.user?.id !== payload.user.id)
          clearSavedSearchEditState();
        authState.accessToken = payload.accessToken;
        authState.user = payload.user;
        authState.notice = "";
        authState.noticeType = "";
        state.employerOrganizations = [];
        updateAuthNavigation();
        try {
          await syncLocalSavedJobs();
        } catch (error) {
          showToast(
            `Saved jobs could not be synced: ${displayAuthError(error)}`,
          );
        }
        redirectAuthenticatedUser();
      }

      async function mountGoogleSignInButton() {
        const container = authCard.querySelector("#google-sign-in");
        if (!container) return;
        const googleOption = container.closest("[data-google-signin-option]");
        try {
          await loadPublicPlatformConfiguration();
          const configResponse = await fetch("/api/auth/config", {
            cache: "no-store",
          });
          const config = await readAuthResponse(configResponse);
          if (!config.googleClientId) {
            if (googleOption) googleOption.hidden = true;
            return;
          }
          if (googleOption) googleOption.hidden = false;
          if (!window.google?.accounts?.id) {
            await new Promise((resolve, reject) => {
              const script = document.createElement("script");
              script.src = "https://accounts.google.com/gsi/client";
              script.async = true;
              script.defer = true;
              script.onload = resolve;
              script.onerror = () =>
                reject(new Error("Google sign-in could not be loaded."));
              document.head.append(script);
            });
          }
          if (!window.google?.accounts?.id) {
            throw new Error("Google sign-in could not be initialized.");
          }
          window.google.accounts.id.initialize({
            client_id: config.googleClientId,
            callback: async ({ credential }) => {
              try {
                if (!captchaConfigurationReady()) return;
                const form = authCard.querySelector("#auth-form");
                const captchaToken = captchaTokenForForm(form);
                if (state.platformConfiguration.captchaSiteKey && !captchaToken) {
                  setAuthNotice("Complete the CAPTCHA challenge.", "error");
                  return;
                }
                const response = await fetch("/api/auth/google", {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      idToken: credential,
                      captchaToken,
                    }),
                });
                await completeCandidateSignIn(await readAuthResponse(response));
              } catch (error) {
                setAuthNotice(displayAuthError(error), "error");
                resetCaptchaForForm(authCard.querySelector("#auth-form"));
              }
            },
          });
          window.google.accounts.id.renderButton(container, {
            theme: "filled_blue",
            size: "large",
            shape: "pill",
            text: "continue_with",
            width: Math.min(320, Math.floor(container.clientWidth || 320)),
          });
        } catch (error) {
          if (googleOption) googleOption.hidden = false;
          container.textContent = displayAuthError(error);
          container.classList.add("error");
        }
      }

      async function loadRecaptchaScript() {
        if (window.grecaptcha?.render) return;
        if (!recaptchaScriptPromise) {
          recaptchaScriptPromise = new Promise((resolve, reject) => {
            window.__esllpRecaptchaLoaded = resolve;
            const script = document.createElement("script");
            script.src =
              "https://www.google.com/recaptcha/api.js?onload=__esllpRecaptchaLoaded&render=explicit";
            script.async = true;
            script.defer = true;
            script.onerror = () => {
              recaptchaScriptPromise = null;
              reject(new Error("CAPTCHA could not be loaded."));
            };
            document.head.append(script);
          });
        }
        await recaptchaScriptPromise;
      }

      async function mountCaptchaWidgets() {
        const containers = authCard.querySelectorAll(
          "[data-recaptcha-container]",
        );
        if (!containers.length) return;
        try {
          const configuration = await loadPublicPlatformConfiguration();
          if (!configuration.captchaSiteKey) {
            containers.forEach((container) => (container.hidden = true));
            if (configuration.captchaRequired) {
              setAuthNotice(
                "CAPTCHA is not configured for this service. Please try again later.",
                "error",
              );
            }
            return;
          }
          await loadRecaptchaScript();
          containers.forEach((container) => {
            if (container.dataset.widgetId) return;
            const widgetId = window.grecaptcha.render(container, {
              sitekey: configuration.captchaSiteKey,
              callback: () => container.dataset.captchaComplete = "true",
              "expired-callback": () =>
                delete container.dataset.captchaComplete,
            });
            container.dataset.widgetId = String(widgetId);
          });
        } catch (error) {
          setAuthNotice(displayAuthError(error), "error");
        }
      }

      function captchaTokenForForm(form) {
        const container = form.querySelector("[data-recaptcha-container]");
        if (!container?.dataset.widgetId || !window.grecaptcha?.getResponse)
          return "";
        return window.grecaptcha.getResponse(
          Number(container.dataset.widgetId),
        );
      }

      function captchaConfigurationReady() {
        if (
          state.platformConfiguration.captchaRequired &&
          !state.platformConfiguration.captchaSiteKey
        ) {
          setAuthNotice(
            "CAPTCHA is not configured for this service. Please try again later.",
            "error",
          );
          return false;
        }
        return true;
      }

      function resetCaptchaForForm(form) {
        const container = form.querySelector("[data-recaptcha-container]");
        if (!container?.dataset.widgetId || !window.grecaptcha?.reset) return;
        window.grecaptcha.reset(Number(container.dataset.widgetId));
        delete container.dataset.captchaComplete;
      }

      async function showSuperadminMfaEnrollment(setupToken) {
        authState.mfaSetupToken = setupToken;
        const response = await fetch("/api/auth/mfa/setup/start", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ setupToken }),
        });
        const enrollment = await readAuthResponse(response);
        authCard.innerHTML = `<h2>Secure your superadmin account</h2>
          <p class="auth-card-copy">Add this account to an authenticator app, then enter its current 6-digit code. Keep the setup key private.</p>
          <p class="auth-field">Manual setup key <code>${escapeHtml(enrollment.secret)}</code></p>
          <p class="auth-card-copy">You can also use this provisioning link in a compatible authenticator: <a href="${escapeHtml(enrollment.otpauthUri)}">Open authenticator setup</a></p>
          <p class="auth-notice" id="auth-notice" role="status"></p>
          <form class="auth-form" id="superadmin-mfa-setup-form">
            <label class="auth-field">Authenticator code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label>
            <button class="button button-dark" type="submit">Enable MFA</button>
          </form>`;
      }

      function showSuperadminRecoveryCodes(recoveryCodes) {
        authCard.innerHTML = `<h2>Save your recovery codes</h2>
          <p class="auth-card-copy">Each code works once if you lose access to your authenticator. Save these offline now; they will not be shown again.</p>
          <ul class="auth-recovery-codes">${recoveryCodes.map((code) => `<li><code>${escapeHtml(code)}</code></li>`).join("")}</ul>
          <label class="auth-field"><span><input id="mfa-recovery-saved" type="checkbox" required> I saved these recovery codes somewhere private.</span></label>
          <button class="button button-dark" id="mfa-recovery-continue" type="button" disabled>Continue to admin workspace</button>`;
        const checkbox = authCard.querySelector("#mfa-recovery-saved");
        const button = authCard.querySelector("#mfa-recovery-continue");
        checkbox.addEventListener("change", () => {
          button.disabled = !checkbox.checked;
        });
        button.addEventListener("click", () => {
          if (checkbox.checked) window.location.assign("/admin/");
        });
      }

      async function restoreSession() {
        try {
          const response = await fetch("/api/auth/refresh", {
            method: "POST",
            credentials: "same-origin",
          });
          if (response.status === 401) return;
          const payload = await readAuthResponse(response);
          if (!validAuthPayload(payload)) {
            throw new Error(
              "The account service returned an unexpected response.",
            );
          }
          if (authState.user?.id !== payload.user.id)
            clearSavedSearchEditState();
          authState.accessToken = payload.accessToken;
          authState.user = payload.user;
          updateAuthNavigation();
          if (payload.user.mustChangePassword) {
            showForcedPasswordChange();
            return;
          }
          if (payload.user.role === "candidate") {
            try {
              await syncLocalSavedJobs();
            } catch (error) {
              showToast(
                `Saved jobs could not be synced: ${displayAuthError(error)}`,
              );
            }
          }
          if (
            ["sign-in", "sign-up", "employer-sign-up"].includes(authRouteName())
          ) {
            redirectAuthenticatedUser();
          }
        } catch (error) {
          authState.notice = displayAuthError(error);
          authState.noticeType = "error";
          if (
            ["sign-in", "sign-up", "employer-sign-up"].includes(authRouteName())
          )
            renderAuth();
        }
      }

      function renderAuth() {
        authView.hidden = false;
        const action = authRouteName();
        const isSignup = action === "sign-up" || action === "employer-sign-up";
        const verificationMode =
          action === "registration-verification" ||
          action === "registration-phone-change";
        document.body.classList.toggle(
          "auth-verification-mode",
          verificationMode,
        );
        const verificationDescription = document.querySelector(
          "#auth-description",
        );
        if (
          action === "registration-verification" ||
          action === "registration-phone-change"
        ) {
          document.body.classList.add("auth-mode");
          document.title =
            action === "registration-phone-change"
              ? "Change mobile number — esllp"
              : "Verify your account — esllp";
          verificationDescription.textContent =
            action === "registration-phone-change"
              ? "Update the mobile number for your new account."
              : "A quick final step keeps your account and contact details secure.";
        }
        const authParams = new URLSearchParams(
          currentRouteHash.split("?")[1] || "",
        );
        const token = authParams.get("token") || "";
        const inviteToken = authParams.get("invite") || "";
        if (action === "registration-phone-change") {
          const email = authParams.get("email") || "";
          const emailVerified = authParams.get("emailVerified") === "1";
          if (!emailVerified) {
            authCard.innerHTML = `<h2>Verify your email first</h2>
            <p class="auth-card-copy">To safely change the mobile number on this account, verify the email address first.</p>
            <p class="auth-notice" role="status">Open the verification link we sent to your email, then return here to update your mobile number.</p>
            <p class="auth-switch"><a href="#registration-verification?email=${encodeURIComponent(email)}&phoneRequired=${authParams.get("phoneRequired") === "0" ? "0" : "1"}">Return to verification</a></p>`;
            return;
          }
          authCard.innerHTML = `<h2>Change mobile number</h2>
          <p class="auth-card-copy">Verify your email and enter the password used to create this account. We’ll send a new 6-digit code to the updated number.</p>
          <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>
          <form class="auth-form" data-action="registration-phone-change" novalidate>
            <label class="auth-field">Account email<input name="email" type="email" autocomplete="email" maxlength="254" required value="${escapeHtml(email)}" readonly></label>
            <label class="auth-field">Account password<input name="password" type="password" autocomplete="current-password" minlength="8" maxlength="72" required></label>
            <label class="auth-field">Correct mobile number<input name="phoneNumber" type="tel" inputmode="tel" autocomplete="tel" pattern="\\+[1-9][0-9]{7,14}" placeholder="+919876543210" maxlength="16" required><small>Include the country calling code in international format.</small></label>
            <div class="auth-captcha" data-recaptcha-container></div>
            <button class="button button-dark" type="submit">Send code to new number</button>
          </form>
          <p class="auth-switch"><a href="#registration-verification?email=${encodeURIComponent(email)}&emailVerified=1&phoneRequired=${authParams.get("phoneRequired") === "0" ? "0" : "1"}">Return to verification</a></p>`;
          void mountCaptchaWidgets();
          return;
        }
        if (action === "registration-verification") {
          const email = authParams.get("email") || "";
          if (!email) {
            document.title = "Resume verification — esllp";
            document.querySelector("#auth-description").textContent =
              "Sign in with your account email and password to resume the verification step still required.";
            authState.notice = "";
            authState.noticeType = "";
            authCard.innerHTML = `<h2>Resume verification</h2>
              <p class="auth-card-copy">Your verification status is checked when you sign in, so completed steps won’t be requested again.</p>
              <div class="account-actions"><a class="button button-dark" href="#sign-in">Continue to sign in</a></div>`;
            return;
          }
          const emailVerified = authParams.get("emailVerified") === "1";
          const phoneVerified = authParams.get("phoneVerified") === "1";
          const phoneCodeSent = authParams.get("phoneCodeSent");
          const phoneVerificationRequired =
            authParams.get("phoneRequired") !== "0";
          const signInReady =
            emailVerified && (phoneVerified || !phoneVerificationRequired);
          document.title =
            signInReady
              ? phoneVerified
                ? "Account verified — esllp"
                : "Sign-in ready — esllp"
              : emailVerified
                ? "Verify your mobile — esllp"
                : "Verify your email — esllp";
          const verificationHeading =
            signInReady
              ? phoneVerified
                ? "Account verified"
                : "Email verified — sign-in ready"
              : emailVerified
                ? "Step 2 of 2: Verify your mobile"
                : phoneVerificationRequired
                  ? "Step 1 of 2: Verify your email"
                  : "Verify your email";
          const verificationCopy =
            signInReady
              ? phoneVerified
                ? "Your email and mobile number are verified. You can now sign in."
                : "Your email is verified. You can sign in now; mobile verification is optional and can be completed now or later."
              : emailVerified
                ? "Your email is confirmed. Next, verify the mobile number on your account with a one-time SMS code."
                : phoneVerificationRequired
                  ? "First confirm that you own this email address. We’ll send the mobile verification code only after this step is complete."
                  : "First confirm that you own this email address. After that, you can optionally verify your mobile number with a one-time SMS code.";
          document.querySelector("#auth-description").textContent =
            verificationCopy;
          const resendReturnParams = new URLSearchParams({
            email,
            returnToRegistration: "1",
            ...(emailVerified ? { emailVerified: "1" } : {}),
            ...(phoneVerified ? { phoneVerified: "1" } : {}),
            phoneRequired: phoneVerificationRequired ? "1" : "0",
            ...(phoneCodeSent ? { phoneCodeSent } : {}),
          });
          const resendEmailHref = email
            ? `#resend-verification?${resendReturnParams.toString()}`
            : "#resend-verification";
          authCard.innerHTML = `<h2>${verificationHeading}</h2>
          <p class="auth-card-copy">${verificationCopy}</p>
          <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>
          <div class="verification-steps" aria-label="Verification progress">
            <section class="verification-step${emailVerified ? " is-verified" : " is-current"}" aria-current="${emailVerified ? "false" : "step"}">
              <div class="verification-step-header"><strong><span class="verification-step-number" aria-hidden="true">${emailVerified ? "✓" : "1"}</span>Email address</strong><span class="verification-step-status">${emailVerified ? "Verified" : "Step 1 — Action needed"}</span></div>
              <p>${emailVerified ? `Confirmed: ${escapeHtml(email)}` : `Open the verification link sent to ${escapeHtml(email || "your email address")}. The link expires after 24 hours.`}</p>
              ${emailVerified ? "" : `<a href="${resendEmailHref}">Resend email link</a>`}
            </section>
            <section class="verification-step${phoneVerified ? " is-verified" : emailVerified && phoneVerificationRequired ? " is-current" : ""}" aria-current="${emailVerified && !phoneVerified && phoneVerificationRequired ? "step" : "false"}">
              <div class="verification-step-header"><strong><span class="verification-step-number" aria-hidden="true">${phoneVerified ? "✓" : "2"}</span>Mobile number</strong><span class="verification-step-status">${phoneVerified ? "Verified" : !phoneVerificationRequired ? "Optional" : !emailVerified ? "Locked until step 1" : phoneCodeSent === "1" ? "Code sent" : phoneCodeSent === "0" ? "SMS not sent" : "Step 2 — Action needed"}</span></div>
              <p>${phoneVerified ? "Your mobile number is verified." : !emailVerified ? "After you confirm your email, you can optionally verify your mobile number with a 6-digit code." : !phoneVerificationRequired ? phoneCodeSent === "0" ? "We couldn’t send the optional SMS code. You can sign in now and request a code later." : phoneCodeSent === "1" ? "We sent a 6-digit code to your registered mobile number. It expires in 10 minutes. Verification is optional; you can sign in now." : "Verify your mobile number with a 6-digit code if you like. This step is optional, and you can sign in now." : phoneCodeSent === "0" ? "We couldn’t send the SMS code. Choose Resend SMS code below to try again." : phoneCodeSent === "1" ? "We sent a 6-digit code to your registered mobile number. It expires in 10 minutes. If it hasn’t arrived, choose Resend SMS code." : "Enter the 6-digit code if you received it. If not, choose Resend SMS code below. Codes expire in 10 minutes."}</p>
              ${emailVerified && !phoneVerified ? `<a href="#registration-phone-change?email=${encodeURIComponent(email)}&emailVerified=1&phoneRequired=${phoneVerificationRequired ? "1" : "0"}">Wrong number? Change it</a>` : ""}
            </section>
          </div>
          ${!emailVerified || phoneVerified ? "" : `<form class="auth-form" id="phone-verification-verify-form" data-action="phone-verification" novalidate>
            <label class="auth-field">Account email<input name="email" type="email" autocomplete="email" maxlength="254" required value="${escapeHtml(email)}"${email ? " readonly" : ""}></label>
            <label class="auth-field">6-digit SMS code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required autofocus></label>
            <div class="auth-captcha" data-recaptcha-container></div>
            <div class="verification-form-actions"><button class="button button-dark" type="submit" name="intent" value="verify">Verify mobile number</button><button class="button button-light" type="submit" name="intent" value="resend">Resend SMS code</button></div>
          </form>`}
          ${signInReady ? `<div class="account-actions"><a class="button button-dark" href="#sign-in?email=${encodeURIComponent(email)}">Continue to sign in</a></div>` : `<p class="auth-switch"><a href="#sign-in">Return to sign in</a></p>`}`;
          void mountCaptchaWidgets();
          authCard
            .querySelector('#phone-verification-verify-form [name="code"]')
            ?.focus();
          return;
        }
        if (action === "email-otp") {
          const verifyCode = authParams.get("step") === "verify";
          const email = authParams.get("email") || "";
          document.body.classList.add("auth-mode");
          authCard.innerHTML = `<h2>${verifyCode ? "Enter your sign-in code" : "Sign in with email code"}</h2>
          <p class="auth-card-copy">${verifyCode ? "Enter the 6-digit code we emailed you. It expires in 10 minutes." : "We’ll send a one-time code to the email address on your verified candidate account."}</p>
          <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>
          <form class="auth-form" id="account-action-form" data-action="${verifyCode ? "email-otp-verify" : "email-otp-request"}" novalidate>
            <label class="auth-field">Email address<input name="email" type="email" autocomplete="email" maxlength="254" required value="${escapeHtml(email)}"${verifyCode ? " readonly" : ""}></label>
            ${verifyCode ? '<label class="auth-field">Sign-in code<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label>' : ""}
            <div class="auth-captcha" data-recaptcha-container></div>
            <button class="button button-dark" type="submit">${verifyCode ? "Verify and sign in" : "Email me a code"}</button>
          </form>
          <p class="auth-switch">${verifyCode ? `<a href="#email-otp?email=${encodeURIComponent(email)}">Send a new code</a> · <a href="#email-otp">Use a different email</a> · ` : ""}<a href="#sign-in">Return to password sign in</a></p>`;
          void mountCaptchaWidgets();
          return;
        }
        const accountType =
          action === "employer-sign-up" ||
          (["sign-up", "sign-in"].includes(action) &&
            authParams.get("role") === "employer") ||
          (!isSignup && action === "sign-in" && inviteToken)
            ? "employer"
            : "candidate";
        document.body.classList.add("auth-mode");
        document.title = isSignup
          ? accountType === "employer"
            ? "Employer registration — esllp"
            : "Create your profile — esllp"
          : "Log in — esllp";
        document.querySelector("#auth-description").textContent = isSignup
          ? accountType === "employer"
            ? "Build your team with an employer workspace. Verify your email to continue."
            : "Create a candidate account to save your details and get ready for your next opportunity."
          : "Sign in to continue. We’ll take you to the right workspace for your account.";
        if (
          [
            "forgot-password",
            "reset-password",
            "verify-email",
            "resend-verification",
          ].includes(action)
        ) {
          const isReset = action === "reset-password";
          const isVerification = action === "verify-email";
          const isResend = action === "resend-verification";
          document.title = isReset
            ? "Choose a new password — esllp"
            : isVerification
              ? "Verify your email — esllp"
              : isResend
                ? "Resend verification link — esllp"
                : "Reset your password — esllp";
          const heading = isReset
            ? "Choose a new password"
            : isVerification
              ? "Verify your email"
              : isResend
                ? "Resend verification link"
                : "Reset your password";
          const copy = isReset
            ? "Use a strong password you do not reuse elsewhere."
            : isVerification
              ? "Confirm this email address to activate your account. Candidates can optionally verify a mobile number; employer accounts may require it."
              : isResend
                ? "Enter the address used for your candidate or employer account."
                : "If an account exists for this address, we will send a one-time reset link.";
          document.querySelector("#auth-description").textContent = copy;
          const input = isReset
            ? `<span class="auth-password"><input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" required>${passwordVisibilityButton()}</span>`
            : isVerification
              ? ""
              : `<input name="email" type="email" autocomplete="email" maxlength="254" required value="${escapeHtml(authParams.get("email") || "")}">`;
          const label = isReset
            ? "New password"
            : isVerification
              ? ""
              : "Email address";
          const button = isReset
            ? "Update password"
            : isVerification
              ? "Confirm email address"
              : isResend
                ? "Send verification link"
                : "Send reset link";
          const returnToVerification =
            isResend && authParams.get("returnToRegistration") === "1";
          authCard.innerHTML = `<h2>${heading}</h2><p class="auth-card-copy">${copy}</p>
          <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>
          <form class="auth-form" id="account-action-form" data-action="${escapeHtml(action)}" novalidate>
            ${isReset || isVerification ? `<input name="token" type="hidden" value="${escapeHtml(token)}">` : ""}
            ${label ? `<label class="auth-field">${label}${input}</label>` : ""}
            ${isVerification ? "" : '<div class="auth-captcha" data-recaptcha-container></div>'}
            <button class="button button-dark" type="submit">${button}</button>
          </form>
          <p class="auth-switch">${isVerification ? `<a href="#resend-verification?email=${encodeURIComponent(authParams.get("email") || "")}">Request a new verification link</a> · ` : ""}${returnToVerification ? `<a href="#registration-verification?email=${encodeURIComponent(authParams.get("email") || "")}${authParams.get("emailVerified") === "1" ? "&emailVerified=1" : ""}${authParams.get("phoneVerified") === "1" ? "&phoneVerified=1" : ""}${authParams.has("phoneRequired") ? `&phoneRequired=${authParams.get("phoneRequired")}` : ""}">Return to account verification</a>` : '<a href="#sign-in">Return to sign in</a>'}</p>`;
          void mountCaptchaWidgets();
          return;
        }
        if (authState.user) {
          const adminAccount = ["admin", "superadmin"].includes(
            authState.user.role,
          );
          authCard.innerHTML = `<h2>Welcome, ${escapeHtml(authState.user.displayName)}</h2>
          <p class="auth-card-copy">You’re signed in as ${escapeHtml(authState.user.email)}.</p>
          <p class="account-summary">${adminAccount ? "Your administrator workspace is ready." : "Open your role-specific esllp workspace to continue."}</p>
          <div class="account-actions"><a class="button button-dark" href="${adminAccount ? "/admin/" : "#dashboard"}">${adminAccount ? "Open admin workspace" : "Open my workspace"} <span aria-hidden="true">→</span></a>
            <button class="button button-light" type="button" data-auth-logout>Log out</button></div>
          <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>`;
          return;
        }
        const authTabs = `<nav class="auth-tabs" aria-label="Account access">
          <a href="#sign-in${inviteToken && !isSignup ? `?invite=${encodeURIComponent(inviteToken)}` : ""}"${!isSignup ? ' aria-current="page"' : ""}>Sign in</a>
          <a href="${accountType === "employer" ? "#sign-up?role=employer" : "#sign-up"}${inviteToken ? `${accountType === "employer" ? "&" : "?"}invite=${encodeURIComponent(inviteToken)}` : ""}"${isSignup ? ' aria-current="page"' : ""}>Create account</a>
        </nav>`;
        const roleOptions = isSignup
          ? `<nav class="auth-role-options" aria-label="Choose account type">
          <a href="#sign-up${inviteToken ? `?invite=${encodeURIComponent(inviteToken)}` : ""}"${accountType === "candidate" ? ' aria-current="page"' : ""}>Candidate</a>
          <a href="#sign-up?role=employer${inviteToken ? `&invite=${encodeURIComponent(inviteToken)}` : ""}"${accountType === "employer" ? ' aria-current="page"' : ""}>Employer</a>
        </nav>`
          : "";
        const description =
          inviteToken && !isSignup
            ? "Sign in with the email address that received the company invitation. We’ll connect you to that team after sign-in."
            : isSignup && accountType === "employer"
              ? inviteToken
                ? "Create your account using the email address that received the company invitation."
                : "Register your organization and verify your work email. You can preview a read-only dashboard while your account awaits administrator approval."
              : isSignup
                ? "Create a candidate account to save your details and get ready for your next opportunity."
                : "Sign in to continue. We’ll take you to the right workspace for your account.";
        authCard.innerHTML = `${authTabs}<h2>${isSignup ? (accountType === "employer" ? "Create an employer account" : "Create your profile") : "Welcome back"}</h2>
        <p class="auth-card-copy">${description}</p>
        ${roleOptions}
        <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="auth-notice" role="status">${escapeHtml(authState.notice)}</p>
        <form class="auth-form" id="auth-form" data-account-type="${isSignup ? accountType : ""}" novalidate>
          ${
            isSignup
              ? `<label class="auth-field" for="auth-name">Your name
            <input id="auth-name" name="displayName" type="text" autocomplete="name" minlength="2" maxlength="120" required>
          </label>`
              : ""
          }
          ${
            isSignup
              ? `<label class="auth-field" for="auth-phone">Mobile number
            <input id="auth-phone" name="phoneNumber" type="tel" autocomplete="tel" inputmode="tel" pattern="\\+[1-9][0-9]{7,14}" placeholder="+919876543210" maxlength="16" required>
            <small>Include the country calling code in international format (E.164).</small>
          </label>`
              : ""
          }
          ${
            isSignup && accountType === "employer" && !inviteToken
              ? `<label class="auth-field" for="auth-company-name">Company name
            <input id="auth-company-name" name="companyName" type="text" autocomplete="organization" minlength="2" maxlength="160" required>
          </label>
          <label class="auth-field" for="auth-company-website"><span class="auth-field-label">Company website <span>(optional)</span></span>
            <input id="auth-company-website" name="companyWebsite" type="url" autocomplete="url" maxlength="500" placeholder="https://example.com">
          </label><p id="employer-company-match-status" class="auth-card-copy" role="status" aria-live="polite"></p>`
              : ""
          }
          ${isSignup && accountType === "employer" && inviteToken ? `<input name="invitationToken" type="hidden" value="${escapeHtml(inviteToken)}">` : ""}
          <label class="auth-field" for="auth-email">Email address
            <input id="auth-email" name="email" type="email" autocomplete="email" maxlength="254" required${!isSignup && authParams.get("email") ? ` value="${escapeHtml(authParams.get("email"))}"` : ""}${inviteToken && !isSignup ? ' aria-describedby="invitation-signin-note"' : ""}>
          </label>
          ${inviteToken && !isSignup ? '<p class="auth-card-copy" id="invitation-signin-note">Use the invited email address. You can also create an employer account from the Create account tab.</p>' : ""}
          <label class="auth-field" for="auth-password">Password
            <span class="auth-password"><input id="auth-password" name="password" type="password" autocomplete="${isSignup ? "new-password" : "current-password"}" ${isSignup ? 'minlength="8"' : ""} maxlength="72" required>${passwordVisibilityButton()}</span>
          </label>
          ${isSignup ? `<p class="auth-card-copy">${accountType === "employer" ? "Use at least 8 characters. Verify both your email and mobile number; employer publishing also requires administrator approval." : "Use at least 8 characters. Verify your email before signing in. Mobile verification is optional and can be completed later."}</p>` : ""}
          <div class="auth-captcha" data-recaptcha-container></div>
          <button class="button button-dark" type="submit">${isSignup ? (accountType === "employer" ? (inviteToken ? "Create account" : "Submit for approval") : "Create candidate account") : "Log in"} <span aria-hidden="true">→</span></button>
        </form>
        ${
          !isSignup && accountType === "candidate" && !inviteToken
            ? `<div class="auth-alternatives" aria-label="Other sign-in options">
                <div class="auth-divider"><span>Other ways to sign in</span></div>
                <div class="auth-alternative-methods">
                  <div class="auth-google-option" data-google-signin-option hidden>
                    <div id="google-sign-in"></div>
                  </div>
                  <a class="button button-light auth-email-code" href="#email-otp">
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5">
                      <rect x="2.5" y="4" width="15" height="12" rx="2"></rect>
                      <path d="m3.5 5 6.5 5.5L16.5 5"></path>
                    </svg>
                    Use email code
                  </a>
                </div>
              </div>`
            : ""
        }
        ${!isSignup ? '<p class="auth-switch"><a href="#forgot-password">Forgot password?</a></p>' : ""}`;
        if (isSignup) {
          void updateRegistrationAvailability(accountType);
        }
        void mountCaptchaWidgets();
        if (!isSignup && accountType === "candidate" && !inviteToken) {
          void mountGoogleSignInButton();
        }
      }

      let employerCompanyMatchSequence = 0;

      async function checkEmployerCompanyMatches() {
        const form = authCard.querySelector(
          '#auth-form[data-account-type="employer"]',
        );
        const status = form?.querySelector("#employer-company-match-status");
        if (!form || !status || inviteTokenFromAuthRoute()) return;
        status.classList.remove("error");
        const name = String(
          new FormData(form).get("companyName") || "",
        ).trim();
        const website = String(
          new FormData(form).get("companyWebsite") || "",
        ).trim();
        if (!name && !website) {
          status.textContent = "";
          return;
        }
        const sequence = ++employerCompanyMatchSequence;
        status.textContent = "Checking existing public company profiles…";
        try {
          const params = new URLSearchParams({ name, website });
          const response = await fetch(
            `/api/public-companies/matches?${params}`,
            { cache: "no-store" },
          );
          const result = await readAuthResponse(response);
          if (sequence !== employerCompanyMatchSequence) return;
          const matches = Array.isArray(result.items) ? result.items : [];
          if (!matches.length) {
            status.innerHTML =
              'No matching public company with current roles was found. Private or inactive workspaces are not searchable here; if you are joining an existing team, contact its owner or <a href="/contact">esllp support</a> before creating another workspace.';
            return;
          }
          status.innerHTML = `A public company profile may already exist: ${matches
            .map(
              (company) =>
                `<a href="/companies/${encodeURIComponent(company.slug)}">${escapeHtml(company.name)}</a>`,
            )
            .join(", ")}. These results include approved companies with current roles. If this is your company, sign in or ask its owner for an invitation instead of creating another workspace.`;
        } catch (error) {
          if (sequence !== employerCompanyMatchSequence) return;
          status.textContent = `Existing company profiles could not be checked: ${displayAuthError(error)}`;
          status.classList.add("error");
        }
      }

      async function updateRegistrationAvailability(accountType) {
        try {
          const config = await loadPublicPlatformConfiguration();
          if (
            accountType === "employer" &&
            !config.employerApprovalRequired &&
            !inviteTokenFromAuthRoute()
          ) {
            document.querySelector("#auth-description").textContent =
              "Build your team with an employer workspace. Verify your email to access the employer workspace.";
            const description = authCard.querySelector(".auth-card-copy");
            if (description) {
              description.textContent =
                "Register your organization and verify your work email to access the employer workspace.";
            }
          }
          const enabled =
            accountType === "employer"
              ? config.employerRegistrationEnabled
              : config.candidateRegistrationEnabled;
          if (enabled) return;
          const form = authCard.querySelector("#auth-form");
          const submit = form?.querySelector('[type="submit"]');
          if (submit) {
            submit.disabled = true;
            submit.textContent = "Registration currently unavailable";
          }
          const notice = document.createElement("p");
          notice.className = "auth-card-copy";
          notice.textContent =
            "New account registration is temporarily unavailable. Please try again later.";
          form?.before(notice);
        } catch (error) {
          const notice = authCard.querySelector("#auth-notice");
          if (notice) {
            notice.textContent =
              error instanceof Error
                ? `Registration options could not be loaded: ${error.message}`
                : "Registration options could not be loaded.";
            notice.classList.add("error");
          }
        }
      }

      function inviteTokenFromAuthRoute() {
        return new URLSearchParams(currentRouteHash.split("?")[1] || "").has(
          "invite",
        );
      }

      function passwordVisibilityButton() {
        return `<button type="button" data-password-toggle aria-label="Show password" aria-pressed="false" title="Show password">
        <svg class="password-eye-open" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.7"/></svg>
        <svg class="password-eye-closed" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A10.7 10.7 0 0 1 12 6c6.2 0 9.5 6 9.5 6a16 16 0 0 1-2.7 3.4M6.2 6.3C3.8 8 2.5 12 2.5 12s3.3 6 9.5 6c1 0 2-.2 2.8-.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
      </button>`;
      }

      function renderInformationPage(page) {
        const infoPages = {
          careers: {
            title: "Explore careers",
            description:
              "Browse opportunities by the kind of work you want to do. Search results show published roles from hiring teams.",
            content: `<h2>Browse by category</h2><div class="info-card-grid">${uniqueTaxonomyValues(state.jobTaxonomies.categories)
              .map(
                (category) =>
                  `<article class="info-card"><span class="category-icon" aria-hidden="true">✳</span><h2>${escapeHtml(category)}</h2><p>Explore current ${escapeHtml(category.toLowerCase())} opportunities.</p><a class="text-link" href="${taxonomyLandingUrl("category", category)}">Explore ${escapeHtml(category.toLowerCase())} jobs →</a></article>`,
              )
              .join("")}</div>
          <h2 style="margin-top: 32px">Browse by location</h2><div class="info-card-grid">${uniqueTaxonomyValues(state.jobTaxonomies.locations)
            .map(
              (location) =>
                `<article class="info-card"><h2>${escapeHtml(location)}</h2><p>Find published opportunities in ${escapeHtml(location)}.</p><a class="text-link" href="${taxonomyLandingUrl("location", location)}">Explore jobs in ${escapeHtml(location)} →</a></article>`,
            )
            .join("")}</div>
          <div class="info-cta"><a class="button button-dark" href="#search">Search all published jobs →</a></div>`,
          },
          "how-it-works-page": {
            title: "How esllp works",
            description:
              "A straightforward path from discovering an opportunity to following your application.",
            content: `<div class="info-steps">
            <article class="info-step"><span class="info-step-number">01</span><div><h2>Discover published roles</h2><p>Search by job title, skill or location. Filter roles by work arrangement, employment type, experience and other available details.</p></div></article>
            <article class="info-step"><span class="info-step-number">02</span><div><h2>Build your candidate profile</h2><p>Add your experience, education, skills and preferences. Your profile stays private unless you choose to share it with an application.</p></div></article>
            <article class="info-step"><span class="info-step-number">03</span><div><h2>Apply with your choices</h2><p>Submit an application to a live role, optionally include your resume and choose whether the employer can see your profile.</p></div></article>
            <article class="info-step"><span class="info-step-number">04</span><div><h2>Follow progress</h2><p>Review application status and updates in your workspace. You can withdraw an application while it is still submitted.</p></div></article>
          </div><div class="info-cta"><a class="button button-dark" href="#search">Find a job →</a><a class="button button-light" href="#sign-up">Create a candidate account</a></div>`,
          },
          "employer-solutions": {
            title: "Find people who move your team forward",
            description:
              "Create an employer workspace to publish roles, review applicants and coordinate hiring with your team.",
            content: `<div class="info-card-grid">
            <article class="info-card"><span class="category-icon" aria-hidden="true">▤</span><h2>Publish roles</h2><p>Create and manage job listings from one employer workspace.</p></article>
            <article class="info-card"><span class="category-icon" aria-hidden="true">♙</span><h2>Review applicants</h2><p>Search applications, review shared candidate details and manage each role’s hiring pipeline.</p></article>
            <article class="info-card"><span class="category-icon" aria-hidden="true">◷</span><h2>Coordinate interviews</h2><p>Schedule interviews, add internal notes and keep hiring activity with the relevant application.</p></article>
            <article class="info-card"><span class="category-icon" aria-hidden="true">▣</span><h2>Work as a team</h2><p>Set up your company profile and invite teammates to collaborate in your organization.</p></article>
            <article class="info-card"><span class="category-icon" aria-hidden="true">✓</span><h2>Account access and verification</h2><p>Employer workspace access follows the platform’s current account verification and approval settings.</p></article>
            <article class="info-card"><span class="category-icon" aria-hidden="true">◎</span><h2>Manage your plan</h2><p>Review available workspace plan and billing actions from the employer dashboard.</p></article>
          </div><div class="info-cta"><a class="button button-dark" href="#sign-up?role=employer">Create an employer account →</a><a class="button button-light" href="#sign-in?role=employer">Employer sign in</a></div>`,
          },
          about: {
            title: "A more thoughtful way to find work",
            description:
              "esllp brings job discovery, candidate profiles and hiring workflows into one clear place.",
            content: `<article class="info-copy"><h2>For people looking for their next step</h2><p>Search published opportunities, save roles to revisit, build your profile and keep track of applications from your candidate workspace.</p><h2>For teams building theirs</h2><p>Employers can set up a company workspace, publish roles, review applications and coordinate interviews with invited teammates.</p><h2>Built around useful information</h2><p>Job details, salary information and work arrangements are shown when provided by the hiring team. Candidate profile sharing is controlled through your profile and application choices.</p><div class="info-cta"><a class="button button-dark" href="#search">Explore published jobs</a><a class="button button-light" href="#employer-solutions">For employers</a></div></article>`,
          },
          help: {
            title: "How can we help?",
            description:
              "Find a quick answer or contact the esllp support team.",
            content: `<div class="info-card-grid">
            <article class="info-card"><h2>I can’t sign in</h2><p>Check that you have verified your email. Use password recovery if you need to set a new password.</p><a class="text-link" href="#forgot-password">Reset my password →</a></article>
            <article class="info-card"><h2>I need another verification email</h2><p>Request a fresh verification link for your candidate or employer account.</p><a class="text-link" href="#resend-verification">Resend verification →</a></article>
            <article class="info-card"><h2>I’m an employer</h2><p>Verify your email to sign in to a read-only preview while an administrator reviews your employer account.</p><a class="text-link" href="#employer-solutions">Employer information →</a></article>
          </div><article class="info-copy" style="margin-top:18px"><h2>Contact support</h2><p>For account, job listing or workspace help, email us from the address associated with your account and include a short description of the issue. Never send your password or verification link.</p><a class="button button-dark" href="mailto:hello@esllp.in?subject=esllp%20portal%20support">Email hello@esllp.in</a></article>`,
          },
          contact: {
            title: "Contact esllp",
            description:
              "Get help with your account, a job listing, or your employer workspace.",
            content: `<article class="info-copy"><h2>Contact support</h2><p>Email us from the address associated with your account and include a short description of the issue. Never send your password or a verification link.</p><p><a class="button button-dark" href="mailto:hello@esllp.in?subject=esllp%20portal%20support">Email hello@esllp.in</a></p><p>For sign-in help, you can also <a href="#help">visit Help & support</a>.</p></article>`,
          },
          privacy: {
            title: "Privacy",
            description:
              "The published esllp privacy policy is temporarily unavailable.",
            content: `<article class="info-copy"><p>The current privacy policy has not been published. Contact <a href="mailto:hello@esllp.in?subject=Privacy%20policy">hello@esllp.in</a> for assistance.</p></article>`,
          },
          terms: {
            title: "Terms of use",
            description: "The published esllp terms of use are temporarily unavailable.",
            content: `<article class="info-copy"><p>The current terms of use have not been published. Contact <a href="mailto:hello@esllp.in?subject=Terms%20of%20use">hello@esllp.in</a> for assistance.</p></article>`,
          },
        };
        const content = infoPages[page];
        const canSubmitSupportCases = ["candidate", "employer"].includes(
          authState.user?.role,
        );
        if (page === "contact" && canSubmitSupportCases) {
          content.content += `<section class="info-copy" style="margin-top:20px">
            <h2>Support cases</h2>
            <p>Submit a private request and follow replies here. Never include your password, verification link, or payment card details.</p>
            <form id="support-case-form">
              <label class="profile-field" for="support-case-category">Topic
                <select id="support-case-category" name="category" required>
                  <option value="account">Account</option><option value="job_listing">Job listing</option>
                  <option value="employer_workspace">Employer workspace</option><option value="billing">Billing</option><option value="other">Other</option>
                </select>
              </label>
              <label class="profile-field" for="support-case-subject">Subject
                <input id="support-case-subject" name="subject" required minlength="5" maxlength="160">
              </label>
              <label class="profile-field" for="support-case-message">Describe the issue
                <textarea id="support-case-message" name="message" required minlength="10" maxlength="5000" rows="4"></textarea>
              </label>
              <button class="button button-dark" type="submit">Create support case</button>
              <p id="support-case-form-feedback" role="status" aria-live="polite"></p>
            </form>
            <div id="support-case-list" aria-live="polite"><p>Loading your support cases…</p></div>
            <section id="support-case-detail" aria-live="polite"></section>
          </section>`;
        }
        if (!content) return false;
        informationView.innerHTML = `<div class="info-page"><div class="wrap">
        <header class="info-page-header"><div class="section-kicker">${page === "employer-solutions" ? "For hiring teams" : page === "careers" ? "Explore opportunities" : "esllp"}</div><h1>${content.title}</h1><p>${content.description}</p></header>
        ${content.content}
      </div></div>`;
        if (page === "contact" && canSubmitSupportCases) {
          const supportForm = informationView.querySelector("#support-case-form");
          const list = informationView.querySelector("#support-case-list");
          const detail = informationView.querySelector("#support-case-detail");
          const feedback = informationView.querySelector("#support-case-form-feedback");
          const readSupportResponse = async (response) => {
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
              const message = Array.isArray(payload.message)
                ? payload.message.join(" ")
                : payload.message;
              throw new Error(message || `Support request failed (${response.status}).`);
            }
            return payload;
          };
          const loadSupportCase = async (caseId) => {
            detail.textContent = "Loading case…";
            try {
              const supportCase = await readSupportResponse(
                await authenticatedFetch(`/api/support/cases/${caseId}`),
              );
              detail.replaceChildren();
              const heading = document.createElement("h3");
              heading.textContent = `${supportCase.subject} · ${supportCase.status.replaceAll("_", " ")}`;
              detail.append(heading);
              supportCase.messages.forEach((message) => {
                const item = document.createElement("article");
                item.className = "info-card";
                const body = document.createElement("p");
                body.style.whiteSpace = "pre-wrap";
                body.textContent = message.body;
                const timestamp = document.createElement("small");
                timestamp.textContent = new Date(message.createdAt).toLocaleString();
                item.append(body, timestamp);
                detail.append(item);
              });
              if (!["resolved", "closed"].includes(supportCase.status)) {
                const replyForm = document.createElement("form");
                replyForm.innerHTML = `<label class="profile-field">Reply<textarea name="body" required minlength="2" maxlength="5000" rows="3"></textarea></label><button class="button button-dark" type="submit">Send reply</button><p role="status" aria-live="polite"></p>`;
                replyForm.addEventListener("submit", async (event) => {
                  event.preventDefault();
                  const button = replyForm.querySelector("button");
                  const replyStatus = replyForm.querySelector("[role=status]");
                  button.disabled = true;
                  try {
                    await readSupportResponse(await authenticatedFetch(
                      `/api/support/cases/${caseId}/messages`,
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ body: new FormData(replyForm).get("body") }),
                      },
                    ));
                    await loadSupportCase(caseId);
                    await loadSupportCases();
                  } catch (error) {
                    replyStatus.textContent = error.message;
                    button.disabled = false;
                  }
                });
                detail.append(replyForm);
              }
            } catch (error) {
              detail.textContent = `Case could not be loaded: ${error.message}`;
            }
          };
          const loadSupportCases = async () => {
            list.textContent = "Loading your support cases…";
            try {
              const result = await readSupportResponse(
                await authenticatedFetch("/api/support/cases?page=1&limit=25"),
              );
              list.replaceChildren();
              if (!result.items.length) {
                list.textContent = "No support cases yet.";
                return;
              }
              result.items.forEach((supportCase) => {
                const button = document.createElement("button");
                button.className = "button";
                button.type = "button";
                button.textContent = `${supportCase.subject} · ${supportCase.status.replaceAll("_", " ")} · ${new Date(supportCase.updatedAt).toLocaleDateString()}`;
                button.addEventListener("click", () => loadSupportCase(supportCase.id));
                list.append(button);
              });
            } catch (error) {
              list.textContent = `Support cases could not be loaded: ${error.message}`;
            }
          };
          supportForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!supportForm.reportValidity()) return;
            const button = supportForm.querySelector('[type="submit"]');
            button.disabled = true;
            feedback.textContent = "";
            try {
              const data = new FormData(supportForm);
              await readSupportResponse(await authenticatedFetch("/api/support/cases", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  category: data.get("category"),
                  subject: data.get("subject"),
                  message: data.get("message"),
                }),
              }));
              supportForm.reset();
              feedback.textContent = "Support case created. You can follow replies below.";
              await loadSupportCases();
            } catch (error) {
              feedback.textContent = error.message;
            } finally {
              button.disabled = false;
            }
          });
          loadSupportCases();
        }
        informationView.hidden = false;
        document.body.classList.add("info-mode");
        setPageMetadata(
          `${content.title} — esllp`,
          content.description,
          routePathFromHash(`#${page}`),
          page === "privacy" || page === "terms",
        );
        const navigationPage =
          page === "careers"
            ? "#careers"
            : page === "how-it-works-page"
              ? "#how-it-works-page"
              : page === "employer-solutions"
                ? "#employer-solutions"
                : "";
        setMainNavigationCurrent(navigationPage);
        return true;
      }

      function renderContentText(value) {
        return String(value || "")
          .split(/\n{2,}/)
          .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
          .join("");
      }

      async function renderPublishedContent(slug, fallbackPage = "") {
        hideViews();
        informationView.hidden = false;
        setPageMetadata("Loading content — esllp", "", null, true);
        informationView.innerHTML = '<div class="info-page"><div class="wrap"><p role="status">Loading content…</p></div></div>';
        document.body.classList.add("info-mode");
        setMainNavigationCurrent("");
        const requestId = ++contentRouteRequest;
        try {
          const response = await fetch(`/api/content/${encodeURIComponent(slug)}`, {
            credentials: "same-origin",
            signal: AbortSignal.timeout(15000),
          });
          if (response.status === 404 && fallbackPage) {
            if (requestId === contentRouteRequest) {
              renderInformationPage(fallbackPage);
            }
            return;
          }
          if (!response.ok) throw new Error(response.status === 404 ? "This content is not available." : "Unable to load this content.");
          const entry = await response.json();
          if (requestId !== contentRouteRequest) return;
          if (typeof entry?.redirectSlug === "string") {
            navigate(`#content/${encodeURIComponent(entry.redirectSlug)}`);
            return;
          }
          if (fallbackPage && entry.type !== "page") {
            throw new Error("This CMS item is not a public page.");
          }
          const title = entry.seoTitle || entry.title;
          const description = entry.seoDescription || entry.summary;
          setPageMetadata(
            `${title} — esllp`,
            description,
            fallbackPage
              ? `/${fallbackPage}`
              : `/pages/${encodeURIComponent(entry.slug)}`,
          );
          informationView.innerHTML = `<div class="info-page"><div class="wrap">
            <header class="info-page-header"><div class="section-kicker">${escapeHtml(entry.category || entry.type)}</div><h1>${escapeHtml(entry.title)}</h1>${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}${entry.authorName || entry.publishedAt ? `<p>${entry.authorName ? `By ${escapeHtml(entry.authorName)}` : ""}${entry.authorName && entry.publishedAt ? " · " : ""}${entry.publishedAt ? escapeHtml(new Date(entry.publishedAt).toLocaleDateString()) : ""}</p>` : ""}</header>
            <article class="info-copy">${renderContentText(entry.body)}</article>
            ${entry.tags?.length ? `<p>${entry.tags.map(escapeHtml).join(" · ")}</p>` : ""}
            <div class="info-cta"><a class="button button-light" href="#home">Back to esllp</a></div>
          </div></div>`;
        } catch (error) {
          if (requestId !== contentRouteRequest || error.name === "AbortError") return;
          if (fallbackPage && renderInformationPage(fallbackPage)) {
            const header = informationView.querySelector(".info-page-header");
            const warning = document.createElement("p");
            warning.setAttribute("role", "status");
            warning.textContent =
              "The latest page content could not be loaded. This fallback may be out of date.";
            header.append(warning);
            const retry = document.createElement("button");
            retry.className = "button button-dark";
            retry.type = "button";
            retry.textContent = "Retry";
            retry.addEventListener("click", () =>
              void renderPublishedContent(slug, fallbackPage),
            );
            header.append(retry);
            return;
          }
          informationView.innerHTML = `<div class="info-page"><div class="wrap"><header class="info-page-header"><h1>Content unavailable</h1><p>${escapeHtml(error.message || "Unable to load this content.")}</p></header><button class="button button-dark" id="content-page-retry" type="button">Retry</button> <a class="button button-light" href="#home">Back to esllp</a></div></div>`;
          document
            .querySelector("#content-page-retry")
            .addEventListener("click", () =>
              void renderPublishedContent(slug, fallbackPage),
            );
          setPageMetadata("Content unavailable — esllp", "", null, true);
        }
      }

      async function renderContentCollection(type) {
        hideViews();
        informationView.hidden = false;
        const routeKey = type === "faq" ? "faqs" : "blog";
        const routeParams = new URLSearchParams(
          currentRouteHash.includes("?")
            ? currentRouteHash.slice(currentRouteHash.indexOf("?") + 1)
            : "",
        );
        const requestedPage = Number(routeParams.get("page") || 1);
        const page =
          Number.isSafeInteger(requestedPage) && requestedPage > 0
            ? requestedPage
            : 1;
        const category = routeParams.get("category") || "";
        const query = routeParams.get("q") || "";
        const tag = routeParams.get("tag") || "";
        const collectionHash = (
          targetPage,
          targetCategory = category,
          targetQuery = query,
          targetTag = tag,
        ) => {
          const params = new URLSearchParams();
          if (targetCategory) params.set("category", targetCategory);
          if (targetQuery) params.set("q", targetQuery);
          if (targetTag) params.set("tag", targetTag);
          if (targetPage > 1) params.set("page", String(targetPage));
          const suffix = params.toString();
          return `#${routeKey}${suffix ? `?${suffix}` : ""}`;
        };
        const title =
          type === "faq"
            ? "Frequently asked questions"
            : "Career resources and the esllp blog";
        setPageMetadata(
          `${title} — esllp`,
          "Published content from esllp.",
          collectionHash(page).replace(/^#/, "/"),
          Boolean(query || tag),
        );
        informationView.innerHTML = '<div class="info-page"><div class="wrap"><p role="status">Loading…</p></div></div>';
        document.body.classList.add("info-mode");
        setMainNavigationCurrent("");
        const requestId = ++contentRouteRequest;
        try {
          const params = new URLSearchParams({
            type,
            page: String(page),
            limit: "10",
          });
          if (category) params.set("category", category);
          if (query) params.set("q", query);
          if (tag) params.set("tag", tag);
          const response = await fetch(`/api/content?${params}`, {
            credentials: "same-origin",
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) throw new Error("Unable to load this content.");
          const result = await response.json();
          if (requestId !== contentRouteRequest) return;
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Number.isSafeInteger(result.limit) ||
            !Array.isArray(result.categories)
          ) {
            throw new Error("The content service returned an unexpected response.");
          }
          const entries = result.items;
          const items = type === "faq"
            ? entries.map((entry) => `<article class="info-card"><h2>${escapeHtml(entry.title)}</h2>${renderContentText(entry.body)}</article>`).join("")
            : entries.map((entry) => `<article class="info-card"><h2><a href="/pages/${encodeURIComponent(entry.slug)}">${escapeHtml(entry.title)}</a></h2>${entry.authorName ? `<p>By ${escapeHtml(entry.authorName)}</p>` : ""}${entry.category ? `<p>${escapeHtml(entry.category)}</p>` : ""}${entry.publishedAt ? `<p>${escapeHtml(new Date(entry.publishedAt).toLocaleDateString())}</p>` : ""}${entry.summary ? `<p>${escapeHtml(entry.summary)}</p>` : ""}${entry.tags?.length ? `<p>${entry.tags.map((value) => `<a href="${escapeHtml(collectionHash(1, category, query, value))}">${escapeHtml(value)}</a>`).join(" · ")}</p>` : ""}<a class="text-link" href="/pages/${encodeURIComponent(entry.slug)}">Read more →</a></article>`).join("");
          const categories =
            type === "blog" && result.categories.length
              ? `<nav class="content-categories" aria-label="Career resource categories"><a href="#blog">All resources</a>${result.categories.map((value) => `<a href="${escapeHtml(collectionHash(1, value))}"${value === category ? ' aria-current="page"' : ""}>${escapeHtml(value)}</a>`).join("")}</nav>`
              : "";
          const searchForm =
            type === "blog"
              ? `<form id="resource-search-form" role="search"><label>Search resources<input name="query" type="search" maxlength="120" value="${escapeHtml(query)}" placeholder="Title or career topic"></label><label>Category<select name="category"><option value="">All categories</option>${result.categories.map((value) => `<option value="${escapeHtml(value)}"${value === category ? " selected" : ""}>${escapeHtml(value)}</option>`).join("")}</select></label><button class="button button-dark" type="submit">Search</button></form>`
              : "";
          const pageCount = Math.max(1, Math.ceil(result.total / result.limit));
          const pagination =
            pageCount > 1
              ? `<nav class="pagination" aria-label="Content pages">${page > 1 ? `<a href="${escapeHtml(collectionHash(page - 1))}" rel="prev">Previous</a>` : ""}<span>Page ${page} of ${pageCount}</span>${page < pageCount ? `<a href="${escapeHtml(collectionHash(page + 1))}" rel="next">Next</a>` : ""}</nav>`
              : "";
          informationView.innerHTML = `<div class="info-page"><div class="wrap"><header class="info-page-header"><div class="section-kicker">esllp</div><h1>${title}</h1></header>${searchForm}${categories}${items ? `<div class="info-card-grid">${items}</div>` : `<p>No published ${type === "faq" ? "answers" : "resources"} yet.</p>`}${pagination}</div></div>`;
          document
            .querySelector("#resource-search-form")
            ?.addEventListener("submit", (event) => {
              event.preventDefault();
              const formData = new FormData(event.currentTarget);
              const selectedCategory = String(formData.get("category") || "");
              const searchQuery = String(formData.get("query") || "").trim();
              navigate(collectionHash(1, selectedCategory, searchQuery, ""));
            });
        } catch (error) {
          if (requestId !== contentRouteRequest || error.name === "AbortError") return;
          informationView.innerHTML = `<div class="info-page"><div class="wrap"><header class="info-page-header"><h1>${title}</h1><p>${escapeHtml(error.message || "Unable to load this content.")}</p></header><button class="button button-dark" id="content-list-retry" type="button">Retry</button></div></div>`;
          document
            .querySelector("#content-list-retry")
            .addEventListener("click", () => void renderContentCollection(type));
        }
      }

      async function loadAnnouncementBanner() {
        if (window.location.protocol === "file:") return;
        const response = await fetch("/api/content?type=banner", {
          credentials: "same-origin",
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error("Unable to load the announcement.");
        const entries = await response.json();
        if (!Array.isArray(entries)) throw new Error("The announcement API returned an unexpected response.");
        const entry = entries.find((item) =>
          !item.bannerPlacement ||
          item.bannerPlacement === "home_hero" ||
          item.bannerPlacement === "home_inline",
        );
        if (!entry) return;
        const announcement = document.querySelector(".announcement");
        const image = entry.imageUrl
          ? `<img src="${escapeHtml(entry.imageUrl)}" alt="${escapeHtml(entry.imageAlt || "")}">`
          : "";
        const ctaUrl = entry.ctaUrl || `/pages/${encodeURIComponent(entry.slug)}`;
        const ctaLabel = entry.ctaLabel || "Learn more →";
        announcement.innerHTML = `${image}<strong>${escapeHtml(entry.title)}</strong>${entry.summary ? ` ${escapeHtml(entry.summary)}` : ""} <a href="${escapeHtml(ctaUrl)}">${escapeHtml(ctaLabel)}</a>`;
      }

      authCard.addEventListener("focusout", (event) => {
        if (
          event.target?.id === "auth-company-name" ||
          event.target?.id === "auth-company-website"
        ) {
          void checkEmployerCompanyMatches();
        }
      });

      authCard.addEventListener("submit", async (event) => {
        if (event.target.id === "superadmin-mfa-setup-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const response = await fetch("/api/auth/mfa/setup/confirm", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                setupToken: authState.mfaSetupToken,
                code: String(new FormData(form).get("code") || ""),
              }),
            });
            const result = await readAuthResponse(response);
            authState.accessToken = result.accessToken;
            authState.user = result.user;
            authState.mfaSetupToken = null;
            showSuperadminRecoveryCodes(result.recoveryCodes || []);
          } catch (error) {
            setAuthNotice(displayAuthError(error), "error");
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches("form[data-action]")) {
          event.preventDefault();
          const form = event.target;
          const action =
            form.dataset.action === "phone-verification"
              ? event.submitter?.value === "resend"
                ? "phone-verification-resend"
                : "phone-verification-verify"
              : form.dataset.action;
          if (
            action !== "phone-verification-resend" &&
            !form.reportValidity()
          )
            return;
          const actionParams = new URLSearchParams(
            currentRouteHash.split("?")[1] || "",
          );
          const formData = new FormData(form);
          if (
            action === "phone-verification-resend" &&
            !String(formData.get("email") || "").trim()
          ) {
            setAuthNotice(
              "Enter your account email above before requesting another SMS code.",
              "error",
            );
            return;
          }
          const requiresCaptcha = action !== "verify-email";
          if (requiresCaptcha && !captchaConfigurationReady()) return;
          const captchaToken = requiresCaptcha
            ? captchaTokenForForm(form)
            : undefined;
          if (
            requiresCaptcha &&
            state.platformConfiguration.captchaSiteKey &&
            !captchaToken
          ) {
            setAuthNotice("Complete the CAPTCHA challenge.", "error");
            return;
          }
          const button =
            event.submitter || form.querySelector('[type="submit"]');
          button.disabled = true;
          const originalText = button.textContent;
          button.textContent = "Please wait…";
          setAuthNotice("");
          if (action === "email-otp-request" || action === "email-otp-verify") {
            const email = String(formData.get("email") || "").trim();
            try {
              const isVerify = action === "email-otp-verify";
              const response = await fetch(
                `/api/auth/email-otp/${isVerify ? "verify" : "request"}`,
                {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    email,
                    captchaToken,
                    ...(isVerify
                      ? { code: String(formData.get("code") || "") }
                      : {}),
                  }),
                },
              );
              const payload = await readAuthResponse(response);
              if (isVerify) {
                await completeCandidateSignIn(payload);
              } else {
                authState.notice = payload.message;
                authState.noticeType = "";
                navigate(
                  `#email-otp?step=verify&email=${encodeURIComponent(email)}`,
                );
              }
            } catch (error) {
              setAuthNotice(displayAuthError(error), "error");
              button.disabled = false;
              button.textContent = originalText;
            }
            return;
          }
          if (action === "registration-phone-change") {
            const email = String(formData.get("email") || "").trim();
            try {
              const response = await fetch(
                "/api/auth/phone-verification/change",
                {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    email,
                    password: String(formData.get("password") || ""),
                    phoneNumber: String(formData.get("phoneNumber") || "").trim(),
                    captchaToken,
                  }),
                },
              );
              const result = await readAuthResponse(response);
              authState.notice = result.message;
              authState.noticeType = "";
              const verificationParams = new URLSearchParams({
                email,
                emailVerified: "1",
                phoneCodeSent: "1",
                phoneRequired:
                  actionParams.get("phoneRequired") === "0" ? "0" : "1",
              });
              navigate(`#registration-verification?${verificationParams.toString()}`);
            } catch (error) {
              setAuthNotice(displayAuthError(error), "error");
              resetCaptchaForForm(form);
              button.disabled = false;
              button.textContent = originalText;
            }
            return;
          }
          if (
            action === "phone-verification-verify" ||
            action === "phone-verification-resend"
          ) {
            const verify = action === "phone-verification-verify";
            const email = String(formData.get("email") || "").trim();
            if (!email) {
              setAuthNotice(
                "Enter your account email above before requesting another SMS code.",
                "error",
              );
              return;
            }
            try {
              const response = await fetch(
                `/api/auth/phone-verification/${verify ? "verify" : "request"}`,
                {
                  method: "POST",
                  credentials: "same-origin",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    email,
                    captchaToken,
                    ...(verify
                      ? { code: String(formData.get("code") || "") }
                      : {}),
                  }),
                },
              );
              const result = await readAuthResponse(response);
              if (verify) {
                authState.notice = result.message;
                authState.noticeType = "";
                const verificationParams = new URLSearchParams({ email });
                verificationParams.set(
                  "phoneRequired",
                  actionParams.get("phoneRequired") === "0" ? "0" : "1",
                );
                if (result.emailVerified) {
                  verificationParams.set("emailVerified", "1");
                }
                if (result.phoneVerified) {
                  verificationParams.set("phoneVerified", "1");
                }
                if (typeof result.phoneVerificationRequired === "boolean") {
                  verificationParams.set(
                    "phoneRequired",
                    result.phoneVerificationRequired ? "1" : "0",
                  );
                }
                if (typeof result.phoneCodeSent === "boolean") {
                  verificationParams.set(
                    "phoneCodeSent",
                    result.phoneCodeSent ? "1" : "0",
                  );
                }
                navigate(
                  `#registration-verification?${verificationParams.toString()}`,
                );
              } else {
                setAuthNotice(result.message);
                resetCaptchaForForm(form);
                button.disabled = false;
                button.textContent = originalText;
              }
            } catch (error) {
              setAuthNotice(displayAuthError(error), "error");
              resetCaptchaForForm(form);
              button.disabled = false;
              button.textContent = originalText;
            }
            return;
          }
          const endpoints = {
            "forgot-password": "forgot-password",
            "reset-password": "reset-password",
            "verify-email": "verify-email",
            "resend-verification": "resend-verification",
          };
          try {
            const response = await fetch(`/api/auth/${endpoints[action]}`, {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...Object.fromEntries(
                  [...formData.entries()].filter(
                    ([name]) => name !== "g-recaptcha-response",
                  ),
                ),
                captchaToken,
              }),
            });
            const result = await readAuthResponse(response);
            if (action === "verify-email" || action === "reset-password") {
              authState.notice = result.message;
              authState.noticeType = "";
              if (action === "verify-email" && actionParams.get("email")) {
                const verificationParams = new URLSearchParams({
                  email: actionParams.get("email"),
                });
                if (result.emailVerified) {
                  verificationParams.set("emailVerified", "1");
                }
                if (result.phoneVerified) {
                  verificationParams.set("phoneVerified", "1");
                }
                if (typeof result.phoneVerificationRequired === "boolean") {
                  verificationParams.set(
                    "phoneRequired",
                    result.phoneVerificationRequired ? "1" : "0",
                  );
                }
                navigate(
                  `#registration-verification?${verificationParams.toString()}`,
                );
              } else {
                navigate("#sign-in");
              }
            } else if (
              action === "resend-verification" &&
              actionParams.get("returnToRegistration") === "1"
            ) {
              authState.notice =
                "Request received. If the account needs verification, a fresh link is on its way. Check your inbox and spam folder.";
              authState.noticeType = "";
              const verificationParams = new URLSearchParams({
                email: actionParams.get("email") || "",
              });
              if (actionParams.get("emailVerified") === "1") {
                verificationParams.set("emailVerified", "1");
              }
              if (actionParams.get("phoneVerified") === "1") {
                verificationParams.set("phoneVerified", "1");
              }
              if (actionParams.has("phoneRequired")) {
                verificationParams.set(
                  "phoneRequired",
                  actionParams.get("phoneRequired"),
                );
              }
              navigate(
                `#registration-verification?${verificationParams.toString()}`,
              );
            } else if (action === "resend-verification") {
              const email = String(formData.get("email") || "").trim();
              const resendHref = `#resend-verification?email=${encodeURIComponent(email)}`;
              authCard.innerHTML = `<h2>Check your inbox</h2>
                <p class="auth-card-copy">Request received. If an account needs verification, a fresh link is on its way to <strong>${escapeHtml(email)}</strong>. Check your inbox and spam folder, then open the newest message. Requesting another link invalidates earlier links.</p>
                <p class="auth-notice" role="status">If the message doesn’t arrive shortly, you can request another link.</p>
                <p class="auth-switch"><a href="${resendHref}">Resend to this email</a> · <a href="#resend-verification">Use a different email</a></p>
                <p class="auth-switch"><a href="#sign-in">Return to sign in</a></p>`;
            } else {
              setAuthNotice(result.message);
              resetCaptchaForForm(form);
              button.disabled = false;
              button.textContent = originalText;
            }
          } catch (error) {
            setAuthNotice(displayAuthError(error), "error");
            resetCaptchaForForm(form);
            button.disabled = false;
            button.textContent = originalText;
          }
          return;
        }
        if (event.target.id !== "auth-form") return;
        event.preventDefault();
        await sessionReady;
        const form = event.target;
        if (!form.reportValidity()) return;
        const formData = new FormData(form);
        if (!captchaConfigurationReady()) return;
        const captchaToken = captchaTokenForForm(form);
        if (state.platformConfiguration.captchaSiteKey && !captchaToken) {
          setAuthNotice("Complete the CAPTCHA challenge.", "error");
          return;
        }
        const isSignup = ["sign-up", "employer-sign-up"].includes(
          authRouteName(),
        );
        const accountType = isSignup ? form.dataset.accountType : "";
        const password = String(formData.get("password") || "");
        const displayName = String(formData.get("displayName") || "").trim();
        if (isSignup && (displayName.length < 2 || displayName.length > 120)) {
          setAuthNotice("Name must be between 2 and 120 characters.", "error");
          return;
        }
        if (isSignup && new TextEncoder().encode(password).length > 72) {
          setAuthNotice(
            "Password must be no longer than 72 UTF-8 bytes.",
            "error",
          );
          return;
        }
        const submitButton = form.querySelector('[type="submit"]');
        submitButton.disabled = true;
        submitButton.textContent = isSignup
          ? accountType === "employer"
            ? "Submitting…"
            : "Creating account…"
          : "Signing in…";
        setAuthNotice("");
        try {
          const registrationDetails =
            accountType === "employer"
              ? {
                  ...(formData.get("invitationToken")
                    ? {
                        invitationToken: String(
                          formData.get("invitationToken"),
                        ),
                      }
                    : {
                        companyName: String(
                          formData.get("companyName") || "",
                        ).trim(),
                        companyWebsite:
                          String(formData.get("companyWebsite") || "").trim() ||
                          undefined,
                      }),
                }
              : {};
          const authEndpoint = isSignup
            ? accountType === "employer"
              ? "register/employer"
              : "register"
            : "login";
          const response = await fetch(`/api/auth/${authEndpoint}`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: String(formData.get("email") || "").trim(),
              password,
              captchaToken,
              ...(formData.get("mfaCode")
                ? { mfaCode: String(formData.get("mfaCode")) }
                : {}),
              ...(isSignup
                ? {
                    displayName,
                    phoneNumber: String(
                      formData.get("phoneNumber") || "",
                    ).trim(),
                    ...registrationDetails,
                  }
                : {}),
            }),
          });
          const payload = await readAuthResponse(response);
          if (isSignup) {
            authState.notice =
              payload.message ||
              "Account created. Verify your email before signing in. Mobile verification is optional.";
            authState.noticeType = "";
            navigate(
              `#registration-verification?email=${encodeURIComponent(payload.email)}&phoneRequired=${accountType === "employer" ? "1" : "0"}`,
            );
            return;
          }
          if (payload.verificationRequired) {
            authState.notice = payload.message;
            authState.noticeType = "";
            const verificationParams = new URLSearchParams({
              email: payload.email,
            });
            if (payload.emailVerified) {
              verificationParams.set("emailVerified", "1");
            }
            if (payload.phoneVerified) {
              verificationParams.set("phoneVerified", "1");
            }
            if (typeof payload.phoneVerificationRequired === "boolean") {
              verificationParams.set(
                "phoneRequired",
                payload.phoneVerificationRequired ? "1" : "0",
              );
            }
            navigate(
              `#registration-verification?${verificationParams.toString()}`,
            );
            return;
          }
          if (payload.mfaRequired) {
            if (!form.elements.mfaCode) {
              submitButton.insertAdjacentHTML(
                "beforebegin",
                `<label class="auth-field">Authenticator code or recovery code<input name="mfaCode" type="text" inputmode="text" autocomplete="one-time-code" maxlength="32" required><small>For routine sign-in, use the current 6-digit code from your authenticator app. Recovery codes are single-use backups.</small></label>`,
              );
            }
            form.elements.mfaCode.focus();
            resetCaptchaForForm(form);
            setAuthNotice(
              "Enter your current 6-digit authenticator code or an unused recovery code. Complete the CAPTCHA again, then verify.",
            );
            submitButton.disabled = false;
            submitButton.textContent = "Verify code";
            return;
          }
          if (payload.mfaSetupRequired && payload.setupToken) {
            resetCaptchaForForm(form);
            await showSuperadminMfaEnrollment(payload.setupToken);
            return;
          }
          if (!validAuthPayload(payload)) {
            throw new Error(
              "The account service returned an unexpected response.",
            );
          }
          authState.accessToken = payload.accessToken;
          authState.user = payload.user;
          state.employerOrganizations = [];
          authState.notice = "";
          authState.noticeType = "";
          updateAuthNavigation();
          if (payload.user.mustChangePassword) {
            showForcedPasswordChange();
            return;
          }
          const inviteToken = new URLSearchParams(
            currentRouteHash.split("?")[1] || "",
          ).get("invite");
          if (payload.user.role === "employer")
            await loadPublicPlatformConfiguration();
          if (inviteToken && isPendingEmployer()) {
            authState.notice =
              "Your employer account is awaiting administrator approval.";
          } else if (inviteToken) {
            if (payload.user.role !== "employer") {
              authState.notice =
                "You signed in, but company invitations require an employer account.";
              authState.noticeType = "error";
            } else {
              try {
                const invitationResponse = await authenticatedFetch(
                  "/api/employer/team/accept",
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ token: inviteToken }),
                  },
                );
                const accepted = await readAuthResponse(invitationResponse);
                state.employerOrganizations = [];
                state.employerOrganizationId = accepted.organizationId;
                localStorage.setItem(
                  "esllp-employer-organization-id",
                  String(accepted.organizationId),
                );
                authState.notice = `You joined ${accepted.organizationName}.`;
              } catch (error) {
                authState.notice = `You signed in, but the company invitation was not accepted: ${displayAuthError(error)}`;
                authState.noticeType = "error";
              }
            }
          }
          if (payload.user.role === "candidate") {
            try {
              await syncLocalSavedJobs();
            } catch (error) {
              showToast(
                `Saved jobs could not be synced: ${displayAuthError(error)}`,
              );
            }
          }
          if (inviteToken && authState.notice) showToast(authState.notice);
          redirectAuthenticatedUser();
        } catch (error) {
          const errorMessage = displayAuthError(error);
          setAuthNotice(
            form.elements.mfaCode
              ? `${errorMessage} The CAPTCHA has been reset; complete it again before retrying.`
              : errorMessage,
            "error",
          );
          resetCaptchaForForm(form);
          submitButton.disabled = false;
          submitButton.innerHTML = `${isSignup ? (accountType === "employer" ? "Submit for approval" : "Create candidate account") : form.elements.mfaCode ? "Verify code" : "Log in"} <span aria-hidden="true">→</span>`;
        }
      });

      forcedPasswordDialog.addEventListener("cancel", (event) =>
        event.preventDefault(),
      );
      document
        .querySelector("#forced-password-change-form")
        .addEventListener("submit", async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const status = document.querySelector(
            "#forced-password-change-status",
          );
          status.textContent = "";
          if (data.get("newPassword") !== data.get("confirmPassword")) {
            status.textContent =
              "The new password and confirmation do not match.";
            return;
          }
          const submit = form.querySelector('[type="submit"]');
          submit.disabled = true;
          try {
            const response = await authenticatedFetch(
              "/api/auth/change-password",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  currentPassword: data.get("currentPassword"),
                  newPassword: data.get("newPassword"),
                }),
              },
            );
            const result = await readAuthResponse(response);
            authState.accessToken = null;
            authState.user = null;
            state.employerOrganizations = [];
            forcedPasswordDialog.close();
            form.reset();
            updateAuthNavigation();
            authState.notice =
              result.message ||
              "Password changed. Sign in again with your new password.";
            authState.noticeType = "";
            navigate("#sign-in");
          } catch (error) {
            status.textContent = displayAuthError(error);
          } finally {
            submit.disabled = false;
          }
        });

      document.addEventListener("click", async (event) => {
        const visibilityButton = event.target.closest("[data-password-toggle]");
        if (visibilityButton) {
          const input = visibilityButton
            .closest(".auth-password")
            .querySelector("input");
          const isVisible = input.type === "text";
          input.type = isVisible ? "password" : "text";
          const label = isVisible ? "Show password" : "Hide password";
          visibilityButton.setAttribute("aria-label", label);
          visibilityButton.setAttribute("title", label);
          visibilityButton.setAttribute("aria-pressed", String(!isVisible));
          return;
        }
        const approvalStatusButton = event.target.closest(
          "[data-refresh-employer-approval]",
        );
        if (approvalStatusButton) {
          approvalStatusButton.disabled = true;
          approvalStatusButton.textContent = "Checking…";
          try {
            const response = await authenticatedFetch("/api/auth/me");
            const user = await readAuthResponse(response);
            if (
              !user ||
              user.id !== authState.user?.id ||
              user.role !== "employer" ||
              !["pending", "approved", "rejected"].includes(
                user.employerApprovalStatus,
              )
            ) {
              throw new Error(
                "The account service returned an unexpected approval status.",
              );
            }
            authState.user = user;
            updateAuthNavigation();
            if (isPendingEmployer()) {
              showToast(
                "Your employer account is still awaiting administrator approval.",
              );
            } else if (user.employerApprovalStatus === "approved") {
              showToast(
                "Your employer account is approved. Workspace actions are now available.",
              );
              route();
            } else {
              showToast(
                "Your employer account is no longer available. Contact esllp support.",
              );
            }
          } catch (error) {
            showToast(
              `Approval status could not be checked: ${displayAuthError(error)}`,
            );
          } finally {
            if (approvalStatusButton.isConnected) {
              approvalStatusButton.disabled = false;
              approvalStatusButton.textContent = "Check approval status";
            }
          }
          return;
        }
        const logoutButton = event.target.closest("[data-auth-logout]");
        if (!logoutButton) return;
        logoutButton.disabled = true;
        logoutButton.textContent = "Logging out…";
        try {
          const response = await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
          });
          await readAuthResponse(response);
          authState.accessToken = null;
          authState.user = null;
          clearSavedSearchEditState();
          state.employerOrganizations = [];
          state.employerOrganizationId = null;
          state.serverSavedJobs.clear();
          updateSavedJobButtons();
          authState.notice = "You have been logged out.";
          authState.noticeType = "";
          updateAuthNavigation();
          if (profileView.hidden) {
            renderAuth();
          } else {
            navigate("#sign-in");
          }
        } catch (error) {
          if (profileView.hidden) {
            setAuthNotice(displayAuthError(error), "error");
          } else {
            const notice = profileContent.querySelector("#workspace-notice");
            if (notice) notice.textContent = displayAuthError(error);
            logoutButton.disabled = false;
            logoutButton.textContent = "Log out";
          }
        }
      });

      async function authenticatedFetch(url, options = {}) {
        if (!authState.accessToken) {
          throw new Error("Your session has expired. Please log in again.");
        }
        const requestOptions = {
          ...options,
          headers: {
            ...options.headers,
            Authorization: `Bearer ${authState.accessToken}`,
          },
          credentials: "same-origin",
        };
        let response = await fetch(url, requestOptions);
        if (response.status !== 401) return response;

        const refreshResponse = await fetch("/api/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
        });
        if (!refreshResponse.ok) {
          authState.accessToken = null;
          authState.user = null;
          clearSavedSearchEditState();
          updateAuthNavigation();
          throw new Error("Your session has expired. Please log in again.");
        }
        const refreshed = await readAuthResponse(refreshResponse);
        if (!validAuthPayload(refreshed)) {
          throw new Error(
            "The account service returned an unexpected response.",
          );
        }
        authState.accessToken = refreshed.accessToken;
        authState.user = refreshed.user;
        updateAuthNavigation();
        requestOptions.headers.Authorization = `Bearer ${authState.accessToken}`;
        response = await fetch(url, requestOptions);
        return response;
      }

      async function openPrivateFile(endpoint, button) {
        const popup = window.open("about:blank", "_blank");
        if (!popup) {
          showToast("Allow pop-ups to open this private file.", "error");
          return;
        }
        if (button) button.disabled = true;
        try {
          const response = endpoint.startsWith("/api/employer/")
            ? await employerRequest(endpoint, { cache: "no-store" })
            : await authenticatedFetch(endpoint, { cache: "no-store" });
          const payload = await readAuthResponse(response);
          const url = new URL(payload.url);
          if (url.protocol !== "https:" && url.hostname !== "localhost") {
            throw new Error("The file service returned an unsafe temporary link.");
          }
          popup.location.replace(url.toString());
        } catch (error) {
          popup.close();
          showToast(`Unable to open private file: ${displayAuthError(error)}`, "error");
        } finally {
          if (button) button.disabled = false;
        }
      }

      function authenticatedUpload(url, formData, onProgress) {
        return new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("POST", url);
          xhr.withCredentials = true;
          xhr.timeout = 120000;
          xhr.setRequestHeader(
            "Authorization",
            `Bearer ${authState.accessToken}`,
          );
          xhr.upload.addEventListener("progress", (event) => {
            if (event.lengthComputable) {
              const percentage = Math.round(
                (event.loaded / event.total) * 100,
              );
              onProgress(percentage);
            }
          });
          xhr.addEventListener("error", () => {
            reject(
              new Error(
                "The resume upload could not reach the server. Check your connection and retry.",
              ),
            );
          });
          xhr.addEventListener("abort", () => {
            reject(new Error("The resume upload was interrupted. You can retry."));
          });
          xhr.addEventListener("timeout", () => {
            reject(new Error("The resume upload timed out. You can retry."));
          });
          xhr.addEventListener("load", async () => {
            if (xhr.status === 401) {
              try {
                resolve(
                  await authenticatedFetch(url, {
                    method: "POST",
                    body: formData,
                  }),
                );
              } catch (error) {
                reject(error);
              }
              return;
            }
            resolve({
              status: xhr.status,
              ok: xhr.status >= 200 && xhr.status < 300,
              async json() {
                return JSON.parse(xhr.responseText);
              },
            });
          });
          xhr.send(formData);
        });
      }

      function renderProfileGate(
        title,
        message,
        actionHref = "#sign-in",
        actionText = "Log in",
      ) {
        profileContent.innerHTML = `<div class="profile-card-form profile-gate"><h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(message)}</p><a class="button button-dark" href="${actionHref}">${escapeHtml(actionText)}</a></div>`;
      }

      function renderCandidateProfilePreview(profile) {
        const skills = Array.isArray(profile.skills)
          ? profile.skills.filter((skill) => typeof skill === "string")
          : [];
        const experience = Array.isArray(profile.experience)
          ? profile.experience
              .map(
                (item) =>
                  `<article><h3>${escapeHtml(item.title || "")} · ${escapeHtml(item.company || "")}</h3><p>${escapeHtml(item.location || "")} · ${escapeHtml(item.startDate || "")} – ${escapeHtml(item.current ? "Present" : item.endDate || "")}</p>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}</article>`,
              )
              .join("")
          : "";
        const education = Array.isArray(profile.education)
          ? profile.education
              .map(
                (item) =>
                  `<article><h3>${escapeHtml(item.qualification || "")} · ${escapeHtml(item.institution || "")}</h3><p>${escapeHtml(item.fieldOfStudy || "")}</p></article>`,
              )
              .join("")
          : "";
        const links = Object.entries(profile.links || {})
          .filter(
            ([label, value]) =>
              ["linkedin", "portfolio", "github"].includes(label) &&
              typeof value === "string" &&
              /^https?:\/\//i.test(value),
          )
          .map(
            ([label, value]) =>
              `<li>${escapeHtml(label)}: ${escapeHtml(value)}</li>`,
          )
          .join("");
        return `<div class="profile-card-form"><h2>${escapeHtml(profile.displayName || "Your name")}</h2>${profile.headline ? `<p>${escapeHtml(profile.headline)}</p>` : ""}${profile.location ? `<p>${escapeHtml(profile.location)}</p>` : ""}${profile.summary ? `<section><h3>About</h3><p>${escapeHtml(profile.summary)}</p></section>` : ""}${skills.length ? `<section><h3>Skills</h3><p>${skills.map(escapeHtml).join(" · ")}</p></section>` : ""}${experience ? `<section><h3>Experience</h3>${experience}</section>` : ""}${education ? `<section><h3>Education</h3>${education}</section>` : ""}${links ? `<section><h3>Links</h3><ul>${links}</ul></section>` : ""}</div>`;
      }

      function renderResumeSuggestions(profile) {
        const suggestions = profile.resumeSuggestions || {};
        const skills = Array.isArray(suggestions.skills) ? suggestions.skills : [];
        const experience = Array.isArray(suggestions.experience)
          ? suggestions.experience
          : [];
        const education = Array.isArray(suggestions.education)
          ? suggestions.education
          : [];
        const reviewNotes = Array.isArray(suggestions.reviewNotes)
          ? suggestions.reviewNotes
          : [];
        const improvements = profile.hasResume &&
          Array.isArray(profile.resumeImprovementSuggestions)
          ? profile.resumeImprovementSuggestions
          : [];
        if (
          !skills.length &&
          !experience.length &&
          !education.length &&
          !reviewNotes.length &&
          !improvements.length
        )
          return "";
        return `<details class="resume-suggestion-card"><summary>Review structured resume suggestions</summary>
          <p>Local text-pattern suggestions only; scanned/image PDFs are not OCR-processed, and no resume text is sent to an external AI service. Check each extracted source line for accuracy. Nothing is changed until you review and save it.</p>
          ${reviewNotes.length ? `<ul>${reviewNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>` : ""}
          ${improvements.length ? `<h3>Ideas to strengthen your profile</h3><ul>${improvements.map((suggestion) => `<li>${escapeHtml(suggestion.message)}</li>`).join("")}</ul>` : ""}
          ${skills.length ? `<h3>Skills</h3><ul>${skills.map((skill) => `<li>${escapeHtml(skill)} <button class="button button-light" type="button" data-resume-skill="${escapeHtml(skill)}"${profile.skills.some((value) => value.toLocaleLowerCase() === skill.toLocaleLowerCase()) ? " disabled" : ""}>${profile.skills.some((value) => value.toLocaleLowerCase() === skill.toLocaleLowerCase()) ? "Already in profile" : "Add to profile form"}</button></li>`).join("")}</ul>` : ""}
          ${experience.length ? `<h3>Work experience</h3><ul>${experience.map((entry) => `<li>${escapeHtml(entry.title)} at ${escapeHtml(entry.company)}${entry.period ? ` · ${escapeHtml(entry.period)}` : ""}<br><small>Evidence to verify: ${escapeHtml(entry.sourceText)}</small> <button class="button button-light" type="button" data-resume-experience-title="${escapeHtml(entry.title)}" data-resume-experience-company="${escapeHtml(entry.company)}" data-resume-experience-start="${escapeHtml(entry.startDate)}" data-resume-experience-end="${escapeHtml(entry.endDate)}" data-resume-experience-current="${entry.current ? "true" : "false"}">Add to profile form</button></li>`).join("")}</ul>` : ""}
          ${education.length ? `<h3>Education</h3><ul>${education.map((entry) => `<li>${escapeHtml(entry.qualification)} · ${escapeHtml(entry.institution)}${entry.period ? ` · ${escapeHtml(entry.period)}` : ""}<br><small>Evidence to verify: ${escapeHtml(entry.sourceText)}</small> <button class="button button-light" type="button" data-resume-education-qualification="${escapeHtml(entry.qualification)}" data-resume-education-institution="${escapeHtml(entry.institution)}" data-resume-education-start="${escapeHtml(entry.startDate)}" data-resume-education-end="${escapeHtml(entry.endDate)}">Add to profile form</button></li>`).join("")}</ul>` : ""}
        </details>`;
      }

      function renderProfileForm(profile, deletionRequest = null) {
        const missingProfileSections = profileMissingSections(profile);
        const activeDeletionRequest =
          deletionRequest &&
          ["open", "reviewing", "scheduled"].includes(deletionRequest.status);
        const deletionScheduledFor =
          deletionRequest?.status === "scheduled" &&
          deletionRequest.scheduledFor
            ? new Date(deletionRequest.scheduledFor).toLocaleString()
            : null;
        const deletionTimeZone =
          Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
        profileContent.innerHTML = `<div class="profile-card-form">
        <div class="view-eyebrow">Candidate account</div>
        <h1 id="profile-title">Your profile</h1>
        <p class="profile-intro">Build a polished profile with your experience, education, career goals, and private documents.</p>
        <p class="auth-notice${authState.noticeType === "error" ? " error" : ""}" id="profile-notice" role="status">${escapeHtml(authState.notice)}</p>
        <div class="profile-progress" aria-label="Profile completeness">
          <div class="profile-progress-label"><strong>Profile strength</strong><strong>${profileCompleteness(profile)}%</strong></div>
          <div class="progress"><span style="width:${profileCompleteness(profile)}%"></span></div>
          <small>${missingProfileSections.length ? `Next to complete: ${missingProfileSections.slice(0, 3).map(escapeHtml).join(", ")}${missingProfileSections.length > 3 ? ` and ${missingProfileSections.length - 3} more` : ""}.` : "Your core profile sections are complete."} Profile photos, certifications, and salary preferences are optional.</small>
        </div>
        <button class="button button-light" type="button" data-preview-profile aria-haspopup="dialog" aria-controls="candidate-profile-preview">Preview saved profile</button>
        <dialog class="photo-crop-dialog" id="candidate-profile-preview" aria-labelledby="candidate-profile-preview-title">
          <form method="dialog"><button class="button button-light" type="submit">Close preview</button></form>
          <h2 id="candidate-profile-preview-title">Profile preview</h2>
          <p>Preview of your saved professional details. Contact information and resume files are not included. This preview does not change your profile visibility settings.</p>
          ${renderCandidateProfilePreview(profile)}
        </dialog>
        <section class="candidate-profile-tools">
          <div class="profile-photo-card">
            <div class="profile-section-heading"><div><h2>Profile photo</h2><p>Choose a clear image. You can reposition and zoom before saving.</p></div></div>
            <div class="profile-photo-row">
              <div class="profile-photo-preview" aria-label="Profile photo preview">${
                profile.photoUrl
                  ? `<img src="${escapeHtml(profile.photoUrl)}" alt="Your profile photo">`
                  : escapeHtml(
                      profile.displayName
                        .trim()
                        .split(/\\s+/)
                        .slice(0, 2)
                        .map((part) => part[0] || "")
                        .join("")
                        .toUpperCase(),
                    )
              }</div>
              <div><div class="profile-photo-actions">
                <button class="button button-light" type="button" data-open-photo>Upload and crop</button>
                ${profile.hasPhoto ? '<button class="button button-light" type="button" data-remove-photo>Remove photo</button>' : ""}
                <input id="profile-photo-input" type="file" accept="image/jpeg,image/png,image/webp" hidden>
              </div><small>JPEG, PNG, or WebP; up to 6 MB. Stored privately.</small></div>
              ${profile.hasPhoto && profile.photoScanStatus !== "clean" ? `<small role="status">${profile.photoScanStatus === "failed" ? "We couldn't complete the photo security scan. Upload the photo again or contact support; it remains hidden." : profile.photoScanStatus === "infected" ? "This photo was rejected by the security scan. Upload a different image." : "Your stored photo is temporarily hidden while its security scan completes."}</small>` : ""}
            </div>
          </div>
          <div class="profile-resource-card">
            <div class="profile-section-heading"><div><h2>Resume</h2><p>Upload a PDF or DOCX. We extract selectable text and keep private versions; only clean versions can be opened or restored.</p></div></div>
            <div class="profile-resource-line">
              ${
                profile.hasResume && profile.resumeScanStatus === "clean"
                  ? `<a href="#" data-open-private-file="/api/candidate/profile/resume/url">${escapeHtml(profile.resumeFileName || "Open current resume")} · private link</a>`
                  : profile.hasResume
                    ? `<span class="workspace-notice" role="status">${profile.resumeScanStatus === "infected" ? "This file was rejected by the security scan. Upload a clean replacement to use a resume again." : profile.resumeScanStatus === "failed" ? "We couldn't complete the security scan. Upload this resume again or contact support; the file remains unavailable." : "Your resume is temporarily unavailable while its security scan completes."}</span>`
                    : '<span class="workspace-notice">No resume uploaded.</span>'
              }
              <div class="profile-photo-actions">
                <button class="button button-light" type="button" data-open-resume>${profile.hasResume ? "Upload a new version" : "Upload resume"}</button>
                ${profile.hasResume ? '<button class="button button-light" type="button" data-remove-resume>Remove from profile</button>' : ""}
                <input id="profile-resume-input" type="file" accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx" hidden>
              </div>
            </div>
            <small>Text-based PDF or DOCX, up to 8 MB. Scanned/image PDFs are not OCR-processed; add those details manually. Files stay private; choose separately whether to include a resume in each application. Temporary links expire after five minutes. Removing a resume unlinks it from your profile but preserves version history; files already attached to applications remain with those applications.</small>
            ${renderResumeSuggestions(profile)}
            <div id="resume-upload-feedback" hidden>
              <label for="resume-upload-progress">Resume upload</label>
              <progress id="resume-upload-progress" max="100" value="0"></progress>
              <span id="resume-upload-status" role="status" aria-live="polite"></span>
              <button class="button button-light" id="resume-upload-retry" type="button" hidden>Retry upload</button>
            </div>
            ${profile.parsedResumeText ? `<details><summary>View extracted resume text</summary><pre class="resume-text-preview">${escapeHtml(profile.parsedResumeText)}</pre></details>` : ""}
            ${profile.resumeVersions?.length ? `<div class="profile-collection"><strong>Resume versions</strong>${profile.resumeVersions.map((version) => `<article class="profile-entry"><div class="profile-entry-top"><span>${escapeHtml(version.fileName)}${version.active ? " · Current" : ""}</span>${version.active || version.scanStatus !== "clean" ? "" : `<button class="button button-light" type="button" data-restore-resume="${version.id}">Make current</button>`}</div><small>${escapeHtml(new Date(version.createdAt).toLocaleString())} · ${escapeHtml(version.mimeType === "application/pdf" ? "PDF" : "DOCX")}</small><p>${version.scanStatus === "clean" ? `<a href="#" data-open-private-file="/api/candidate/profile/resume-versions/${version.id}/url">Open private file</a>` : `<span role="status">${version.scanStatus === "infected" ? "Rejected by security scan" : version.scanStatus === "failed" ? "Scan failed; upload a clean copy to use this version" : "Security scan pending"}</span>`}</p></article>`).join("")}${profile.resumeVersions.some((version) => !version.active) ? '<button class="button button-light" type="button" data-delete-resume-history>Delete older resume versions</button>' : ""}</div>` : ""}
          </div>
        </section>
        <section class="profile-resource-card">
          <div class="profile-section-heading"><div><h2>Public profile link</h2><p>Choose your unique username and decide whether your candidate profile can be viewed publicly.</p></div></div>
          <form class="profile-fields" id="username-form" novalidate>
            <label class="profile-field">Username
              <input name="username" type="text" pattern="[A-Za-z0-9][A-Za-z0-9-]{2,29}" minlength="3" maxlength="30" autocomplete="username" required value="${escapeHtml(profile.username || "")}">
              <small>3–30 letters, numbers, or hyphens; starts with a letter or number.</small>
            </label>
            <p class="profile-field">Your link: <a data-profile-url href="/u/${encodeURIComponent(profile.username || "")}" target="_blank" rel="noopener noreferrer">${escapeHtml(location.origin)}/u/${escapeHtml(profile.username || "")}</a></p>
            <div class="profile-form-actions full"><button class="button button-light" type="submit">Update username</button></div>
          </form>
          <p class="workspace-notice">Your public link is off until you enable it below. Resume files, contact details, and application information are never shown on the public profile.</p>
        </section>
        <section class="profile-resource-card">
          <div class="profile-section-heading"><div><h2>${profile.phoneVerified ? "Verified mobile number" : "Mobile number verification (optional)"}</h2><p>Verify your number by SMS to share it as a trusted contact and enable WhatsApp reminders.</p></div></div>
          <p>${profile.phoneNumber ? `${escapeHtml(profile.phoneNumber)} · ${profile.phoneVerified ? "Verified" : "Not verified"}` : "No mobile number added."}</p>
          <form class="profile-fields" id="phone-change-request" novalidate>
            <label class="profile-field">Mobile number to verify or update
              <input name="phoneNumber" type="tel" inputmode="tel" autocomplete="tel" pattern="\\+[1-9][0-9]{7,14}" placeholder="+919876543210" maxlength="16" value="${escapeHtml(profile.pendingPhoneNumber || profile.phoneNumber || "")}" required>
              <small>Leave your current number unchanged to verify it, or enter a new number to update it.</small>
            </label>
            <div class="profile-form-actions full"><button class="button button-light" type="submit">Send verification code</button></div>
          </form>
          <form class="profile-fields" id="phone-change-verify" hidden novalidate>
            <label class="profile-field">Code sent to ${escapeHtml(profile.pendingPhoneNumber || "")}
              <input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required>
            </label>
            <div class="profile-form-actions full"><button class="button button-light" type="submit">${profile.phoneVerified ? "Verify and update mobile" : "Verify mobile number"}</button></div>
          </form>
        </section>
        <form id="profile-form" novalidate>
          <div class="profile-fields">
            <label class="profile-field" for="profile-name">Full name
              <input id="profile-name" name="displayName" type="text" autocomplete="name" minlength="2" maxlength="120" required value="${escapeHtml(profile.displayName)}">
            </label>
            <label class="profile-field" for="profile-email">Email address
              <input id="profile-email" type="email" readonly value="${escapeHtml(profile.email)}">
            </label>
            <label class="profile-field full" for="profile-headline">Professional headline
              <input id="profile-headline" name="headline" type="text" maxlength="160" placeholder="e.g. Product designer focused on accessible experiences" value="${escapeHtml(profile.headline)}">
            </label>
            <label class="profile-field" for="profile-location">Current city or region
              <input id="profile-location" name="location" type="text" maxlength="120" list="profile-location-suggestions" autocomplete="address-level2" placeholder="e.g. Bengaluru" value="${escapeHtml(profile.location)}">
            </label>
            <label class="profile-field" for="profile-preferred-locations">Preferred job locations
            <input id="profile-preferred-locations" name="preferredLocations" type="text" maxlength="1250" list="profile-location-suggestions" placeholder="e.g. Bengaluru, Hyderabad, Remote" value="${escapeHtml((profile.preferredLocations || []).join(", "))}">
            <small>Separate up to 10 cities or regions with commas. Choose “Remote” for remote-only roles; matches use whole location names.</small>
            </label>
            <label class="profile-field" for="profile-phone">Additional profile phone (optional)
              <input id="profile-phone" name="phone" type="tel" maxlength="32" autocomplete="tel" value="${escapeHtml(profile.phone)}">
              <small>Recruiter contact uses your verified account mobile number.</small>
            </label>
            <label class="profile-field full" for="profile-summary">About you
              <textarea id="profile-summary" name="summary" maxlength="5000" placeholder="Share a short professional summary">${escapeHtml(profile.summary)}</textarea>
              <small>Maximum 5,000 characters. Employers only see a profile snapshot when you enable profile sharing and select it for an application.</small>
            </label>
            <label class="profile-field full" for="profile-skills">Skills
              <input id="profile-skills" name="skills" type="text" maxlength="1530" placeholder="e.g. Product design, Figma, user research" value="${escapeHtml(profile.skills.join(", "))}">
              <small>Separate up to 30 skills with commas.</small>
            </label>
          </div>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Work experience</h2><p>Add up to 20 roles, starting with your most recent.</p></div><button class="button button-light" type="button" data-add-experience>Add experience</button></div>
            <div class="profile-collection" id="profile-experience-list">${profile.experience.map((entry, index) => renderExperienceEntry(entry, index)).join("") || '<p class="workspace-notice">No work experience added yet.</p>'}</div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Education</h2><p>Add up to 20 qualifications or training programs.</p></div><button class="button button-light" type="button" data-add-education>Add education</button></div>
            <div class="profile-collection" id="profile-education-list">${profile.education.map((entry, index) => renderEducationEntry(entry, index)).join("") || '<p class="workspace-notice">No education added yet.</p>'}</div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Certifications</h2><p>Add up to 20 professional certifications.</p></div><button class="button button-light" type="button" data-add-certification>Add certification</button></div>
            <div class="profile-collection" id="profile-certification-list">${profile.certifications.map((entry, index) => renderCertificationEntry(entry, index)).join("") || '<p class="workspace-notice">No certifications added yet.</p>'}</div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Career preferences</h2><p>Tell us what kinds of opportunities you are interested in.</p></div></div>
            <div class="profile-fields">
              <label class="profile-field full" for="profile-target-roles">Target role titles
                <input id="profile-target-roles" name="desiredJobTitles" type="text" maxlength="1250" placeholder="e.g. Product designer, UX researcher" value="${escapeHtml(profile.desiredJobTitles.join(", "))}">
                <small>Separate up to 10 role titles with commas.</small>
              </label>
              <fieldset class="profile-field full"><legend>Employment type</legend><div class="profile-checkboxes">
                  ${state.jobTaxonomies.employmentTypes.map((value) => profileCheckbox("employmentTypes", value, value.replaceAll("-", " "), profile.employmentTypes)).join("")}
                </div></fieldset>
                <fieldset class="profile-field full"><legend>Work arrangement</legend><div class="profile-checkboxes">
                  ${state.jobTaxonomies.workplaceTypes.map((value) => profileCheckbox("workplaceTypes", value, value.replaceAll("-", " "), profile.workplaceTypes)).join("")}
                </div></fieldset>
              <label class="profile-field" for="profile-salary-min">Minimum desired salary
                <input id="profile-salary-min" name="salaryMinimum" type="number" min="0" max="1000000000" step="0.01" value="${escapeHtml(profile.salaryPreferences?.minimum ?? "")}">
              </label>
              <label class="profile-field" for="profile-salary-max">Maximum desired salary (optional)
                <input id="profile-salary-max" name="salaryMaximum" type="number" min="0" max="1000000000" step="0.01" value="${escapeHtml(profile.salaryPreferences?.maximum ?? "")}">
              </label>
              <label class="profile-field" for="profile-salary-currency">Salary currency and period
                <span class="profile-salary-inputs"><select id="profile-salary-currency" name="salaryCurrency">${["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SGD"].map((currency) => `<option value="${currency}"${(profile.salaryPreferences?.currency || "INR") === currency ? " selected" : ""}>${currency}</option>`).join("")}</select><select name="salaryPeriod" aria-label="Salary period">${["year", "month", "hour"].map((period) => `<option value="${period}"${(profile.salaryPreferences?.period || "year") === period ? " selected" : ""}>per ${period}</option>`).join("")}</select></span>
                <small>Leave both amounts blank to remove salary filtering from recommendations. Enter a maximum not lower than the minimum.</small>
              </label>
            </div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Resume builder</h2><p>Preview updates as you edit. Save the profile to keep changes. Download a standalone HTML copy or print to save as PDF.</p></div><span class="profile-entry-actions"><button class="button button-light" type="button" data-download-resume>Download resume</button><button class="button button-light" type="button" data-print-resume>Print / save as PDF</button></span></div>
            <div class="profile-fields">
              <label class="profile-field" for="resume-builder-title">Resume title<input id="resume-builder-title" name="resumeBuilderTitle" maxlength="160" value="${escapeHtml(profile.resumeBuilder?.title || profile.displayName)}"></label>
              <label class="profile-field full" for="resume-builder-summary">Resume summary<textarea id="resume-builder-summary" name="resumeBuilderSummary" maxlength="5000">${escapeHtml(profile.resumeBuilder?.summary ?? profile.summary)}</textarea></label>
              <fieldset class="profile-field full"><legend>Contact details to include</legend><div class="profile-checkboxes">
                <label class="profile-checkbox"><input type="checkbox" name="resumeIncludeEmail"${profile.resumeBuilder?.includeEmail === true ? " checked" : ""}>Include my account email</label>
                <label class="profile-checkbox"><input type="checkbox" name="resumeIncludePhone"${profile.resumeBuilder?.includePhone === true ? " checked" : ""}>Include my profile phone number</label>
              </div></fieldset>
              <small>Contact details are excluded unless you choose to include them.</small>
              <fieldset class="profile-field full"><legend>Sections to include and order</legend><ol class="resume-section-list" data-resume-section-list>${renderResumeSectionControls(profile.resumeBuilder?.sectionOrder)}</ol><small>Use the move buttons to change the section order in your printed resume.</small></fieldset>
            </div>
            <div class="resume-builder-preview" data-resume-builder-preview aria-live="polite"></div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Professional links</h2><p>Add a portfolio or professional profile to your details.</p></div></div>
            <div class="profile-fields">
              <label class="profile-field" for="profile-linkedin">LinkedIn
                <input id="profile-linkedin" name="linkedin" type="url" maxlength="500" placeholder="https://www.linkedin.com/in/..." value="${escapeHtml(profile.links.linkedin)}">
              </label>
              <label class="profile-field" for="profile-portfolio">Portfolio or website
                <input id="profile-portfolio" name="portfolio" type="url" maxlength="500" placeholder="https://..." value="${escapeHtml(profile.links.portfolio)}">
              </label>
              <label class="profile-field full" for="profile-github">GitHub
                <input id="profile-github" name="github" type="url" maxlength="500" placeholder="https://github.com/..." value="${escapeHtml(profile.links.github)}">
              </label>
            </div>
          </section>
          <section class="profile-section-card">
            <div class="profile-section-heading"><div><h2>Privacy and notifications</h2><p>Control what may be included with applications and which account emails you receive.</p></div></div>
            <div class="profile-checkboxes">
              <label class="profile-checkbox"><input name="shareProfileOnApplication" type="checkbox"${profile.shareProfileOnApplication ? " checked" : ""}>Allow profile sharing on applications (requires Applications or Recruiters visibility; choose each application separately)</label>
              <label class="profile-checkbox"><input name="allowRecruiterContact" type="checkbox"${profile.allowRecruiterContact ? " checked" : ""}>Allow recruiters to contact me using my email and phone</label>
              <label class="profile-checkbox"><input name="allowRecruiterResumeAccess" type="checkbox"${profile.allowRecruiterResumeAccess ? " checked" : ""}>Allow approved recruiters to unlock my resume using their monthly credits</label>
              <label class="profile-checkbox"><input name="applicationEmailUpdates" type="checkbox"${profile.applicationEmailUpdates ? " checked" : ""}>Email me application status and interview updates</label>
              <label class="profile-checkbox"><input name="whatsappInterviewReminders" type="checkbox"${profile.whatsappInterviewReminders ? " checked" : ""}${profile.phoneVerified ? "" : " disabled"}>Send interview reminders to my verified phone on WhatsApp${profile.phoneVerified ? "" : " (verify a mobile number first)"}</label>
              <label class="profile-checkbox"><input name="jobAlertEmails" type="checkbox"${profile.jobAlertEmails ? " checked" : ""}>Allow job-alert emails, including saved-search alerts</label>
              <label class="profile-checkbox"><input name="publicProfileEnabled" type="checkbox"${profile.publicProfileEnabled ? " checked" : ""}>Allow anyone with my username link to view my selected profile details</label>
            </div>
            <fieldset class="profile-field"><legend>Profile visibility</legend><div class="profile-checkboxes">
              ${[
                ["private", "Private"],
                ["applications", "Only applications you choose to share"],
                ["recruiters", "Discoverable by approved recruiters"],
              ]
                .map(
                  ([value, label]) =>
                    `<label class="profile-checkbox"><input type="radio" name="profileVisibility" value="${value}"${(profile.profileVisibility || "private") === value ? " checked" : ""}>${label}</label>`,
                )
                .join("")}
            </div></fieldset>
            <small>These controls have separate effects: profile visibility controls recruiter discovery; recruiter contact controls email and verified phone disclosure; resume access controls recruiter resume unlocks; application sharing only makes profile sharing available as a separate choice on an application, and requires Applications or Recruiters visibility. The public username profile is a separate opt-in and shows only your name, headline, location, summary, skills, experience, education, and public links. Changing these settings affects future discovery and sharing; it does not retract information already included in submitted applications.</small>
          </section>
          <div class="profile-form-actions"><p>Changes save to your account when the server confirms.</p>
            <button class="button button-dark" type="submit">Save profile <span aria-hidden="true">→</span></button></div>
        </form>
        <div class="workspace-notice" role="note">Privacy: your profile is private unless you enable sharing and choose to share it with an application. Employers only see applications for jobs assigned to their account. Resume sharing is a separate choice each time you apply.</div>
        <section class="profile-resource-card">
          <div class="profile-section-heading"><div><h2>Account security</h2><p>Change your password. Refresh sessions are revoked; access tokens expire within 15 minutes.</p></div></div>
          <form id="change-password-form" class="profile-fields" novalidate>
            <label class="profile-field" for="current-password">Current password<input id="current-password" name="currentPassword" type="password" autocomplete="current-password" required maxlength="72"></label>
            <label class="profile-field" for="new-password">New password<input id="new-password" name="newPassword" type="password" autocomplete="new-password" minlength="8" required maxlength="72"></label>
            <div class="profile-form-actions full"><p>Use at least 8 characters. You will need to sign in again after changing it.</p><button class="button button-dark" type="submit">Change password</button></div>
          </form>
        </section>
        <section class="profile-resource-card">
          <div class="profile-section-heading"><div><h2>Your data and account</h2><p>Download your profile, application history, preferences, and private resume/application files, or request account deletion review.</p></div></div>
          <button class="button button-light" type="button" data-download-account-export>Download my data</button>
          <p data-account-export-status role="status" aria-live="polite"></p>
          <p class="workspace-notice" role="note">Your export includes profile and application data, support conversations, reports you submitted, recommendation feedback, and private files encoded in JSON. Exports are limited to 1,000 records per section and 32 MB of private files before encoding; contact support for a split export if you exceed a limit. A deletion request is reviewed by an administrator and, if approved, scheduled after the retention period; selected hiring and payment records are retained in anonymized form. You can cancel before processing.</p>
          <p id="deletion-request-state" role="status" aria-live="polite">${deletionRequest ? `Your deletion request is ${escapeHtml(deletionRequest.status)}.${deletionScheduledFor ? ` Scheduled for ${escapeHtml(deletionScheduledFor)} (${escapeHtml(deletionTimeZone)}).` : ""}${deletionRequest.reviewNote ? ` ${escapeHtml(deletionRequest.reviewNote)}` : ""}` : "No deletion request has been submitted."}</p>
          ${activeDeletionRequest ? `<button class="button button-light" type="button" data-cancel-deletion-request>Cancel deletion request</button>` : `<form class="profile-fields" data-account-deletion-request>
            <label class="profile-field">Optional details<textarea name="details" maxlength="2000" rows="3"></textarea></label>
            <label class="profile-checkbox"><input type="checkbox" name="confirm" required>I understand this submits a request for review and does not instantly delete my data.</label>
            <button class="button button-dark" type="submit">Request account deletion review</button>
          </form>`}
        </section>
        <dialog class="photo-crop-dialog" id="profile-photo-dialog" aria-labelledby="photo-crop-title">
          <h2 id="photo-crop-title">Crop your photo</h2>
          <p>Drag the image to reposition it and use the slider to zoom. The circular crop is what will be saved.</p>
          <canvas class="photo-crop-canvas" id="photo-crop-canvas" width="320" height="320" role="img" aria-label="Profile photo crop preview"></canvas>
          <label class="profile-field" for="photo-crop-zoom">Zoom
            <input id="photo-crop-zoom" type="range" min="1" max="3" step="0.01" value="1">
          </label>
          <div class="photo-crop-actions"><button class="button button-light" type="button" data-cancel-photo>Cancel</button><button class="button button-dark" type="button" data-save-photo>Save photo</button></div>
        </dialog>
      </div>`;
        updateResumeSectionControls();
        updateExperienceOrderControls();
        updateResumeBuilderPreview();
      }

      function profileCheckbox(name, value, label, selectedValues) {
        const selected = selectedValues.includes(value) ? " checked" : "";
        return `<label class="profile-checkbox"><input type="checkbox" name="${name}" value="${value}"${selected}>${label}</label>`;
      }

      const resumeSections = [
        "summary",
        "experience",
        "education",
        "certifications",
        "skills",
        "links",
      ];

      function renderResumeSectionControls(savedOrder) {
        const selected = Array.isArray(savedOrder)
          ? savedOrder.filter((section) => resumeSections.includes(section))
          : resumeSections;
        const ordered = [
          ...new Set([
            ...selected,
            ...resumeSections.filter((section) => !selected.includes(section)),
          ]),
        ];
        return ordered
          .map(
            (section, index) => `<li class="resume-section-item" data-resume-section-item="${section}">
              <label class="profile-checkbox"><input type="checkbox" name="resumeSections" value="${section}" data-resume-section${selected.includes(section) ? " checked" : ""}>${section[0].toUpperCase()}${section.slice(1)}</label>
              <span class="resume-section-move">
                <button class="button button-light" type="button" data-move-resume-section="up" aria-label="Move ${section} up"${index === 0 ? " disabled" : ""}>↑</button>
                <button class="button button-light" type="button" data-move-resume-section="down" aria-label="Move ${section} down"${index === ordered.length - 1 ? " disabled" : ""}>↓</button>
              </span>
            </li>`,
          )
          .join("");
      }

      function updateResumeSectionControls() {
        const list = profileContent.querySelector("[data-resume-section-list]");
        if (!list) return;
        const items = [...list.children];
        items.forEach((item, index) => {
          item.querySelector('[data-move-resume-section="up"]').disabled =
            index === 0;
          item.querySelector('[data-move-resume-section="down"]').disabled =
            index === items.length - 1;
        });
      }

      function updateExperienceOrderControls() {
        const entries = [
          ...profileContent.querySelectorAll("[data-experience-entry]"),
        ];
        entries.forEach((entry, index) => {
          entry.querySelector('[data-move-experience="up"]').disabled =
            index === 0;
          entry.querySelector('[data-move-experience="down"]').disabled =
            index === entries.length - 1;
        });
      }

      function careerEntryError(experience, education) {
        for (const [label, entries] of [
          ["Experience", experience],
          ["Education", education],
        ]) {
          for (const entry of entries) {
            const hasValues = Object.values(entry).some(
              (value) => typeof value === "string" && value.trim(),
            );
            if (!hasValues) continue;
            if (
              !/^\d{4}-(0[1-9]|1[0-2])$/.test(entry.startDate || "") ||
              (entry.endDate &&
                !/^\d{4}-(0[1-9]|1[0-2])$/.test(entry.endDate))
            ) {
              return `${label} dates must include a valid year and month.`;
            }
            if (entry.endDate && entry.endDate < entry.startDate) {
              return `${label} end date cannot be earlier than its start date.`;
            }
          }
        }
        return "";
      }

      function renderExperienceEntry(entry, index) {
        return `<article class="profile-entry" data-experience-entry="${index}">
        <div class="profile-entry-top"><span>Role ${index + 1}</span><span class="profile-entry-actions"><button class="button button-light" type="button" data-move-experience="up" aria-label="Move experience ${index + 1} up"${index === 0 ? " disabled" : ""}>↑</button><button class="button button-light" type="button" data-move-experience="down" aria-label="Move experience ${index + 1} down">↓</button><button class="button button-light" type="button" data-remove-experience="${index}" aria-label="Remove experience ${index + 1}">Remove</button></span></div>
        <div class="profile-fields">
          <label class="profile-field" for="exp-${index}-title">Job title<input id="exp-${index}-title" data-exp-field="title" type="text" maxlength="120" required value="${escapeHtml(entry.title)}"></label>
          <label class="profile-field" for="exp-${index}-company">Company<input id="exp-${index}-company" data-exp-field="company" type="text" maxlength="120" required value="${escapeHtml(entry.company)}"></label>
          <label class="profile-field" for="exp-${index}-location">Location<input id="exp-${index}-location" data-exp-field="location" type="text" maxlength="120" value="${escapeHtml(entry.location)}"></label>
          <label class="profile-field" for="exp-${index}-start">Start date<input id="exp-${index}-start" data-exp-field="startDate" type="month" required value="${escapeHtml(entry.startDate)}"></label>
          <label class="profile-field" for="exp-${index}-end">End date<input id="exp-${index}-end" data-exp-field="endDate" type="month"${entry.current ? " disabled" : ""} value="${escapeHtml(entry.endDate)}"></label>
          <label class="profile-checkbox"><input data-exp-field="current" type="checkbox"${entry.current ? " checked" : ""}>I currently work here</label>
          <label class="profile-field full" for="exp-${index}-description">What you did<textarea id="exp-${index}-description" data-exp-field="description" maxlength="2000">${escapeHtml(entry.description)}</textarea></label>
        </div>
      </article>`;
      }

      function renderEducationEntry(entry, index) {
        return `<article class="profile-entry" data-education-entry="${index}">
        <div class="profile-entry-top"><span>Education ${index + 1}</span><button class="button button-light" type="button" data-remove-education="${index}" aria-label="Remove education ${index + 1}">Remove</button></div>
        <div class="profile-fields">
          <label class="profile-field full" for="edu-${index}-institution">Institution<input id="edu-${index}-institution" data-edu-field="institution" type="text" maxlength="160" required value="${escapeHtml(entry.institution)}"></label>
          <label class="profile-field" for="edu-${index}-qualification">Qualification<input id="edu-${index}-qualification" data-edu-field="qualification" type="text" maxlength="120" required value="${escapeHtml(entry.qualification)}"></label>
          <label class="profile-field" for="edu-${index}-field">Field of study<input id="edu-${index}-field" data-edu-field="fieldOfStudy" type="text" maxlength="120" value="${escapeHtml(entry.fieldOfStudy)}"></label>
          <label class="profile-field" for="edu-${index}-start">Start date<input id="edu-${index}-start" data-edu-field="startDate" type="month" required value="${escapeHtml(entry.startDate)}"></label>
          <label class="profile-field" for="edu-${index}-end">End date<input id="edu-${index}-end" data-edu-field="endDate" type="month" value="${escapeHtml(entry.endDate)}"></label>
          <label class="profile-field full" for="edu-${index}-description">Details<textarea id="edu-${index}-description" data-edu-field="description" maxlength="1000">${escapeHtml(entry.description)}</textarea></label>
        </div>
      </article>`;
      }

      function renderCertificationEntry(entry, index) {
        return `<article class="profile-entry" data-certification-entry="${index}">
        <div class="profile-entry-top"><span>Certification ${index + 1}</span><button class="button button-light" type="button" data-remove-certification aria-label="Remove certification ${index + 1}">Remove</button></div>
        <div class="profile-fields">
          <label class="profile-field" for="cert-${index}-name">Certification<input id="cert-${index}-name" data-cert-field="name" type="text" maxlength="160" required value="${escapeHtml(entry.name)}"></label>
          <label class="profile-field" for="cert-${index}-issuer">Issuing organization<input id="cert-${index}-issuer" data-cert-field="issuer" type="text" maxlength="160" value="${escapeHtml(entry.issuer)}"></label>
          <label class="profile-field" for="cert-${index}-date">Issue date<input id="cert-${index}-date" data-cert-field="issueDate" type="month" value="${escapeHtml(entry.issueDate)}"></label>
          <label class="profile-field" for="cert-${index}-url">Credential URL<input id="cert-${index}-url" data-cert-field="credentialUrl" type="url" maxlength="500" value="${escapeHtml(entry.credentialUrl)}"></label>
        </div>
      </article>`;
      }

      const photoCropState = {
        image: null,
        zoom: 1,
        x: 0.5,
        y: 0.5,
        drag: null,
      };

      function cropSourceRect(image) {
        const size = Math.min(image.width, image.height) / photoCropState.zoom;
        const maxX = Math.max(0, image.width - size);
        const maxY = Math.max(0, image.height - size);
        return {
          x: maxX * photoCropState.x,
          y: maxY * photoCropState.y,
          size,
          maxX,
          maxY,
        };
      }

      function drawPhotoCrop() {
        const canvas = profileContent.querySelector("#photo-crop-canvas");
        if (!canvas || !photoCropState.image) return;
        const context = canvas.getContext("2d");
        if (!context) return;
        const { image } = photoCropState;
        const crop = cropSourceRect(image);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.save();
        context.beginPath();
        context.arc(
          canvas.width / 2,
          canvas.height / 2,
          canvas.width / 2,
          0,
          Math.PI * 2,
        );
        context.clip();
        context.drawImage(
          image,
          crop.x,
          crop.y,
          crop.size,
          crop.size,
          0,
          0,
          canvas.width,
          canvas.height,
        );
        context.restore();
      }

      function setProfileNotice(message, isError = false) {
        const notice = profileContent.querySelector("#profile-notice");
        if (!notice) return;
        notice.textContent = message;
        notice.classList.toggle("error", isError);
      }

      function profileInputError(message) {
        setProfileNotice(message, true);
        profileContent
          .querySelector("#profile-notice")
          ?.scrollIntoView({ block: "center" });
      }

      async function startPhotoCrop(file) {
        if (file.size > 6 * 1024 * 1024) {
          profileInputError("Choose an image no larger than 6 MB.");
          return;
        }
        try {
          const image = await createImageBitmap(file, {
            imageOrientation: "from-image",
          });
          photoCropState.image = image;
          photoCropState.zoom = 1;
          photoCropState.x = 0.5;
          photoCropState.y = 0.5;
          const dialog = profileContent.querySelector("#profile-photo-dialog");
          dialog.querySelector("#photo-crop-zoom").value = "1";
          drawPhotoCrop();
          dialog.showModal();
        } catch {
          profileInputError(
            "We could not read that image. Choose a valid JPEG, PNG, or WebP file.",
          );
        }
      }

      function disposePhotoCrop() {
        photoCropState.image?.close();
        photoCropState.image = null;
        photoCropState.drag = null;
      }

      function captureCandidateProfileDraft() {
        const form = profileContent.querySelector("#profile-form");
        if (!form) return null;
        const controls = [
          ...form.querySelectorAll("input[name], select[name], textarea[name]"),
        ]
          .filter((control) => control.name !== "resumeSections")
          .map((control) => ({
          name: control.name,
          type: control.type,
          value: control.value,
          checked: control.checked,
          }));
        const readEntries = (selector, fields) =>
          [...form.querySelectorAll(selector)].map((entry) =>
            Object.fromEntries(
              Object.entries(fields).map(([field, selector]) => [
                field,
                entry.querySelector(selector)?.type === "checkbox"
                  ? entry.querySelector(selector).checked
                  : entry.querySelector(selector)?.value || "",
              ]),
            ),
          );
        return {
          controls,
          experience: readEntries("[data-experience-entry]", {
            title: '[data-exp-field="title"]',
            company: '[data-exp-field="company"]',
            location: '[data-exp-field="location"]',
            startDate: '[data-exp-field="startDate"]',
            endDate: '[data-exp-field="endDate"]',
            current: '[data-exp-field="current"]',
            description: '[data-exp-field="description"]',
          }),
          education: readEntries("[data-education-entry]", {
            institution: '[data-edu-field="institution"]',
            qualification: '[data-edu-field="qualification"]',
            fieldOfStudy: '[data-edu-field="fieldOfStudy"]',
            startDate: '[data-edu-field="startDate"]',
            endDate: '[data-edu-field="endDate"]',
            description: '[data-edu-field="description"]',
          }),
          certifications: readEntries("[data-certification-entry]", {
            name: '[data-cert-field="name"]',
            issuer: '[data-cert-field="issuer"]',
            issueDate: '[data-cert-field="issueDate"]',
            credentialUrl: '[data-cert-field="credentialUrl"]',
          }),
          resumeSectionOrder: [
            ...form.querySelector("[data-resume-section-list]").children,
          ].map((item) => item.dataset.resumeSectionItem),
          selectedResumeSections: [
            ...form.querySelectorAll('[name="resumeSections"]:checked'),
          ].map((control) => control.value),
        };
      }

      function restoreCandidateProfileDraft(draft) {
        const form = profileContent.querySelector("#profile-form");
        if (!draft || !form) return;
        const controls = [
          ...form.querySelectorAll("input[name], select[name], textarea[name]"),
        ].filter((control) => control.name !== "resumeSections");
        controls.forEach((control, index) => {
          const saved = draft.controls[index];
          if (!saved || saved.name !== control.name) return;
          if (control.type === "checkbox" || control.type === "radio")
            control.checked = saved.checked;
          else control.value = saved.value;
        });
        const resumeSectionList = form.querySelector(
          "[data-resume-section-list]",
        );
        for (const section of draft.resumeSectionOrder) {
          const item = [...resumeSectionList.children].find(
            (entry) => entry.dataset.resumeSectionItem === section,
          );
          if (item) resumeSectionList.appendChild(item);
        }
        for (const checkbox of resumeSectionList.querySelectorAll(
          '[name="resumeSections"]',
        )) {
          checkbox.checked = draft.selectedResumeSections.includes(
            checkbox.value,
          );
        }
        updateResumeSectionControls();
        const replaceEntries = (id, entries, renderEntry, emptyMessage) => {
          const list = form.querySelector(id);
          list.innerHTML = entries.length
            ? entries.map((entry, index) => renderEntry(entry, index)).join("")
            : `<p class="workspace-notice">${emptyMessage}</p>`;
        };
        replaceEntries(
          "#profile-experience-list",
          draft.experience,
          renderExperienceEntry,
          "No work experience added yet.",
        );
        replaceEntries(
          "#profile-education-list",
          draft.education,
          renderEducationEntry,
          "No education added yet.",
        );
        replaceEntries(
          "#profile-certification-list",
          draft.certifications,
          renderCertificationEntry,
          "No certifications added yet.",
        );
        updateExperienceOrderControls();
        updateResumeBuilderPreview();
      }

      async function saveCroppedPhoto(button) {
        if (!photoCropState.image) return;
        const profileDraft = captureCandidateProfileDraft();
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const context = canvas.getContext("2d");
        if (!context) {
          profileInputError("Photo cropping is not supported by this browser.");
          return;
        }
        const crop = cropSourceRect(photoCropState.image);
        context.drawImage(
          photoCropState.image,
          crop.x,
          crop.y,
          crop.size,
          crop.size,
          0,
          0,
          512,
          512,
        );
        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/webp", 0.9),
        );
        if (!blob) {
          profileInputError(
            "The cropped image could not be prepared. Please try another image.",
          );
          return;
        }
        button.disabled = true;
        button.textContent = "Uploading…";
        try {
          const formData = new FormData();
          formData.append("file", blob, "profile.webp");
          const response = await authenticatedFetch(
            "/api/candidate/profile/photo",
            {
              method: "POST",
              body: formData,
            },
          );
          const profile = await readAuthResponse(response);
          authState.notice = "Your profile photo was saved.";
          authState.noticeType = "";
          disposePhotoCrop();
          renderProfileForm(profile);
          restoreCandidateProfileDraft(profileDraft);
          if (profile.storageCleanupWarning)
            showToast(profile.storageCleanupWarning);
        } catch (error) {
          profileInputError(displayAuthError(error));
          button.disabled = false;
          button.textContent = "Save photo";
        }
      }

      async function uploadCandidateResume(file) {
        if (file.size > 8 * 1024 * 1024) {
          profileInputError("Choose a PDF or DOCX no larger than 8 MB.");
          return;
        }
        const isPdf =
          file.type === "application/pdf" ||
          file.name.toLowerCase().endsWith(".pdf");
        const isDocx =
          file.type ===
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
          file.name.toLowerCase().endsWith(".docx");
        if (!isPdf && !isDocx) {
          profileInputError("Resume uploads must be PDF or DOCX files.");
          return;
        }
        const uploadButton = profileContent.querySelector("[data-open-resume]");
        const originalButtonText = uploadButton.textContent;
        const feedback = profileContent.querySelector(
          "#resume-upload-feedback",
        );
        const progress = profileContent.querySelector(
          "#resume-upload-progress",
        );
        const status = profileContent.querySelector("#resume-upload-status");
        const retryButton = profileContent.querySelector(
          "#resume-upload-retry",
        );
        const profileDraft = captureCandidateProfileDraft();
        feedback.hidden = false;
        progress.value = 0;
        status.textContent = "Starting upload…";
        retryButton.hidden = true;
        uploadButton.disabled = true;
        uploadButton.textContent = "Uploading…";
        try {
          const formData = new FormData();
          formData.append("file", file);
          const response = await authenticatedUpload(
            "/api/candidate/profile/resume",
            formData,
            (percentage) => {
              progress.value = percentage;
              status.textContent =
                percentage >= 100
                  ? "Upload received; scanning and saving your resume…"
                  : `Uploading resume: ${percentage}%`;
            },
          );
          const profile = await readAuthResponse(response);
          authState.notice = profile.resumeUploadReused
            ? "This resume was already in your history, so we made that version current."
            : "Your resume was uploaded securely.";
          authState.noticeType = "";
          renderProfileForm(profile);
          restoreCandidateProfileDraft(profileDraft);
          if (profile.storageCleanupWarning)
            showToast(profile.storageCleanupWarning);
        } catch (error) {
          profileInputError(displayAuthError(error));
          uploadButton.disabled = false;
          uploadButton.textContent = originalButtonText;
          status.textContent = "Upload failed. You can retry without reselecting the file.";
          retryButton.hidden = false;
          retryButton.onclick = () => {
            retryButton.hidden = true;
            void uploadCandidateResume(file);
          };
        }
      }

      async function removeCandidateFile(kind, button) {
        const profileDraft = captureCandidateProfileDraft();
        button.disabled = true;
        const originalText = button.textContent;
        button.textContent = "Removing…";
        try {
          const response = await authenticatedFetch(
            `/api/candidate/profile/${kind}`,
            { method: "DELETE" },
          );
          const profile = await readAuthResponse(response);
          authState.notice =
            kind === "photo"
              ? "Your profile photo was removed."
              : "Your resume was removed from your profile. Older versions are still in your history.";
          authState.noticeType = "";
          renderProfileForm(profile);
          restoreCandidateProfileDraft(profileDraft);
          if (profile.storageCleanupWarning)
            showToast(profile.storageCleanupWarning);
        } catch (error) {
          profileInputError(displayAuthError(error));
          button.disabled = false;
          button.textContent = originalText;
        }
      }

      profileContent.addEventListener("click", async (event) => {
        const target = event.target;
        const privateFileLink = target.closest("[data-open-private-file]");
        if (privateFileLink) {
          event.preventDefault();
          await openPrivateFile(
            privateFileLink.dataset.openPrivateFile,
            privateFileLink,
          );
          return;
        }
        if (target.closest("[data-preview-profile]")) {
          profileContent
            .querySelector("#candidate-profile-preview")
            .showModal();
          return;
        }
        const suggestedSkillButton = target.closest("[data-resume-skill]");
        if (suggestedSkillButton) {
          const input = profileContent.querySelector("#profile-skills");
          const skills = input.value
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);
          const skill = suggestedSkillButton.dataset.resumeSkill;
          if (skills.some((value) => value.toLocaleLowerCase() === skill.toLocaleLowerCase())) {
            suggestedSkillButton.disabled = true;
            suggestedSkillButton.textContent = "Already in profile";
            return;
          }
          if (skills.length >= 30) {
            profileInputError("You can add up to 30 skills.");
            return;
          }
          input.value = [...skills, skill].join(", ");
          suggestedSkillButton.disabled = true;
          suggestedSkillButton.textContent = "Added to form";
          return;
        }
        const suggestedExperienceButton = target.closest(
          "[data-resume-experience-title]",
        );
        if (suggestedExperienceButton) {
          const addButton = profileContent.querySelector("[data-add-experience]");
          const beforeCount = profileContent.querySelectorAll(
            "[data-experience-entry]",
          ).length;
          addButton.click();
          const entries = profileContent.querySelectorAll(
            "[data-experience-entry]",
          );
          if (entries.length === beforeCount) return;
          const entry = entries[entries.length - 1];
          entry.querySelector('[data-exp-field="title"]').value =
            suggestedExperienceButton.dataset.resumeExperienceTitle;
          entry.querySelector('[data-exp-field="company"]').value =
            suggestedExperienceButton.dataset.resumeExperienceCompany;
          entry.querySelector('[data-exp-field="startDate"]').value =
            suggestedExperienceButton.dataset.resumeExperienceStart;
          const current =
            suggestedExperienceButton.dataset.resumeExperienceCurrent === "true";
          const endDate = entry.querySelector('[data-exp-field="endDate"]');
          endDate.value = suggestedExperienceButton.dataset.resumeExperienceEnd;
          endDate.disabled = current;
          entry.querySelector('[data-exp-field="current"]').checked = current;
          suggestedExperienceButton.disabled = true;
          suggestedExperienceButton.textContent = "Added to form";
          return;
        }
        const suggestedEducationButton = target.closest(
          "[data-resume-education-qualification]",
        );
        if (suggestedEducationButton) {
          const addButton = profileContent.querySelector("[data-add-education]");
          const beforeCount = profileContent.querySelectorAll(
            "[data-education-entry]",
          ).length;
          addButton.click();
          const entries = profileContent.querySelectorAll(
            "[data-education-entry]",
          );
          if (entries.length === beforeCount) return;
          const entry = entries[entries.length - 1];
          entry.querySelector('[data-edu-field="qualification"]').value =
            suggestedEducationButton.dataset.resumeEducationQualification;
          entry.querySelector('[data-edu-field="institution"]').value =
            suggestedEducationButton.dataset.resumeEducationInstitution;
          entry.querySelector('[data-edu-field="startDate"]').value =
            suggestedEducationButton.dataset.resumeEducationStart;
          entry.querySelector('[data-edu-field="endDate"]').value =
            suggestedEducationButton.dataset.resumeEducationEnd;
          suggestedEducationButton.disabled = true;
          suggestedEducationButton.textContent = "Added to form";
          return;
        }
        const restoreResumeButton = target.closest("[data-restore-resume]");
        if (restoreResumeButton) {
          const profileDraft = captureCandidateProfileDraft();
          restoreResumeButton.disabled = true;
          try {
            const response = await authenticatedFetch(
              `/api/candidate/profile/resume-versions/${encodeURIComponent(restoreResumeButton.dataset.restoreResume)}/restore`,
              { method: "POST" },
            );
            const profile = await readAuthResponse(response);
            authState.notice = "The selected resume version is now current.";
            authState.noticeType = "";
            renderProfileForm(profile);
            restoreCandidateProfileDraft(profileDraft);
          } catch (error) {
            profileInputError(displayAuthError(error));
            restoreResumeButton.disabled = false;
          }
          return;
        }
        const deleteResumeHistoryButton = target.closest(
          "[data-delete-resume-history]",
        );
        if (deleteResumeHistoryButton) {
          if (
            !window.confirm(
              "Permanently delete older resume versions? Your current resume and files already attached to applications will be kept.",
            )
          ) {
            return;
          }
          const profileDraft = captureCandidateProfileDraft();
          deleteResumeHistoryButton.disabled = true;
          try {
            const response = await authenticatedFetch(
              "/api/candidate/profile/resume-versions",
              { method: "DELETE" },
            );
            const profile = await readAuthResponse(response);
            authState.notice =
              "Older resume versions were deleted. Files attached to applications remain available with those applications.";
            authState.noticeType = "";
            renderProfileForm(profile);
            restoreCandidateProfileDraft(profileDraft);
          } catch (error) {
            profileInputError(displayAuthError(error));
            deleteResumeHistoryButton.disabled = false;
          }
          return;
        }
        const printResumeButton = target.closest("[data-print-resume]");
        if (printResumeButton) {
          printCandidateResume();
          return;
        }
        const downloadResumeButton = target.closest("[data-download-resume]");
        if (downloadResumeButton) {
          downloadCandidateResume();
          return;
        }
        const moveResumeSectionButton = target.closest(
          "[data-move-resume-section]",
        );
        if (moveResumeSectionButton) {
          const item = moveResumeSectionButton.closest(
            "[data-resume-section-item]",
          );
          const sibling =
            moveResumeSectionButton.dataset.moveResumeSection === "up"
              ? item.previousElementSibling
              : item.nextElementSibling;
          if (sibling) {
            const list = item.parentElement;
            list.insertBefore(
              item,
              moveResumeSectionButton.dataset.moveResumeSection === "up"
                ? sibling
                : sibling.nextElementSibling,
            );
            updateResumeSectionControls();
            updateResumeBuilderPreview();
          }
          return;
        }
        if (target.closest("[data-open-photo]")) {
          profileContent.querySelector("#profile-photo-input").click();
        }
        if (target.closest("[data-open-resume]")) {
          profileContent.querySelector("#profile-resume-input").click();
        }
        const moveExperienceButton = target.closest("[data-move-experience]");
        if (moveExperienceButton) {
          const entry = moveExperienceButton.closest("[data-experience-entry]");
          const sibling =
            moveExperienceButton.dataset.moveExperience === "up"
              ? entry.previousElementSibling
              : entry.nextElementSibling;
          if (sibling) {
            const list = entry.parentElement;
            list.insertBefore(
              entry,
              moveExperienceButton.dataset.moveExperience === "up"
                ? sibling
                : sibling.nextElementSibling,
            );
            renumberProfileEntries("experience");
            updateExperienceOrderControls();
          }
          return;
        }
        if (target.closest("[data-cancel-photo]")) {
          profileContent.querySelector("#profile-photo-dialog").close();
          disposePhotoCrop();
        }
        const savePhotoButton = target.closest("[data-save-photo]");
        if (savePhotoButton) await saveCroppedPhoto(savePhotoButton);
        const removePhotoButton = target.closest("[data-remove-photo]");
        if (removePhotoButton)
          await removeCandidateFile("photo", removePhotoButton);
        const removeResumeButton = target.closest("[data-remove-resume]");
        if (removeResumeButton)
          await removeCandidateFile("resume", removeResumeButton);

        const addExperienceButton = target.closest("[data-add-experience]");
        if (addExperienceButton) {
          const list = profileContent.querySelector("#profile-experience-list");
          const entries = list.querySelectorAll("[data-experience-entry]");
          if (entries.length >= 20)
            return profileInputError("You can add up to 20 work experiences.");
          list.querySelector(".workspace-notice")?.remove();
          list.insertAdjacentHTML(
            "beforeend",
            renderExperienceEntry(
              {
                title: "",
                company: "",
                location: "",
                startDate: "",
                endDate: "",
                current: false,
                description: "",
              },
              entries.length,
            ),
          );
          updateExperienceOrderControls();
        }
        const removeExperienceButton = target.closest(
          "[data-remove-experience]",
        );
        if (removeExperienceButton) {
          removeExperienceButton.closest("[data-experience-entry]").remove();
          renumberProfileEntries("experience");
          updateExperienceOrderControls();
        }
        const addEducationButton = target.closest("[data-add-education]");
        if (addEducationButton) {
          const list = profileContent.querySelector("#profile-education-list");
          const entries = list.querySelectorAll("[data-education-entry]");
          if (entries.length >= 20)
            return profileInputError("You can add up to 20 education entries.");
          list.querySelector(".workspace-notice")?.remove();
          list.insertAdjacentHTML(
            "beforeend",
            renderEducationEntry(
              {
                institution: "",
                qualification: "",
                fieldOfStudy: "",
                startDate: "",
                endDate: "",
                description: "",
              },
              entries.length,
            ),
          );
        }
        const removeEducationButton = target.closest("[data-remove-education]");
        if (removeEducationButton) {
          removeEducationButton.closest("[data-education-entry]").remove();
          renumberProfileEntries("education");
        }
        const addCertificationButton = target.closest(
          "[data-add-certification]",
        );
        if (addCertificationButton) {
          const list = profileContent.querySelector(
            "#profile-certification-list",
          );
          const entries = list.querySelectorAll("[data-certification-entry]");
          if (entries.length >= 20)
            return profileInputError("You can add up to 20 certifications.");
          list.querySelector(".workspace-notice")?.remove();
          list.insertAdjacentHTML(
            "beforeend",
            renderCertificationEntry(
              { name: "", issuer: "", issueDate: "", credentialUrl: "" },
              entries.length,
            ),
          );
        }
        const removeCertificationButton = target.closest(
          "[data-remove-certification]",
        );
        if (removeCertificationButton) {
          removeCertificationButton
            .closest("[data-certification-entry]")
            .remove();
          renumberProfileEntries("certification");
        }
      });

      function collectCandidateResume() {
        const form = profileContent.querySelector("#profile-form");
        if (!form) return null;
        const readValue = (selector) =>
          form.querySelector(selector)?.value?.trim() || "";
        const sections = [
          ...form.querySelectorAll(
            '[name="resumeSections"]:checked',
          ),
        ].map((input) => input.value);
        const experience = [
          ...form.querySelectorAll("[data-experience-entry]"),
        ].map((entry) => ({
          title: entry.querySelector('[data-exp-field="title"]').value,
          company: entry.querySelector('[data-exp-field="company"]').value,
          location: entry.querySelector('[data-exp-field="location"]').value,
          start: entry.querySelector('[data-exp-field="startDate"]').value,
          end: entry.querySelector('[data-exp-field="endDate"]').value,
          current: entry.querySelector('[data-exp-field="current"]').checked,
          description: entry.querySelector('[data-exp-field="description"]')
            .value.trim(),
        }));
        const education = [
          ...form.querySelectorAll("[data-education-entry]"),
        ].map((entry) => ({
          institution: entry.querySelector('[data-edu-field="institution"]')
            .value,
          qualification: entry.querySelector('[data-edu-field="qualification"]')
            .value,
          field: entry.querySelector('[data-edu-field="fieldOfStudy"]').value,
          start: entry.querySelector('[data-edu-field="startDate"]').value,
          end: entry.querySelector('[data-edu-field="endDate"]').value,
          description: entry.querySelector('[data-edu-field="description"]')
            .value,
        }));
        const certifications = [
          ...form.querySelectorAll("[data-certification-entry]"),
        ].map((entry) => ({
          name: entry.querySelector('[data-cert-field="name"]').value,
          issuer: entry.querySelector('[data-cert-field="issuer"]').value,
          date: entry.querySelector('[data-cert-field="issueDate"]').value,
          credentialUrl: entry.querySelector('[data-cert-field="credentialUrl"]')
            .value,
        }));
        const links = [
          ["LinkedIn", readValue('[name="linkedin"]')],
          ["Portfolio", readValue('[name="portfolio"]')],
          ["GitHub", readValue('[name="github"]')],
        ].filter(([, value]) => value);
        return {
          title: readValue('[name="resumeBuilderTitle"]'),
          headline: readValue('[name="headline"]'),
          location: readValue('[name="location"]'),
          email: readValue("#profile-email"),
          phone: readValue('[name="phone"]'),
          includeEmail: form.querySelector('[name="resumeIncludeEmail"]').checked,
          includePhone: form.querySelector('[name="resumeIncludePhone"]').checked,
          summary: readValue('[name="resumeBuilderSummary"]'),
          sections,
          experience,
          education,
          certifications,
          skills: readValue('[name="skills"]')
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
          links,
        };
      }

      function formatResumeMonth(value) {
        if (!value) return "";
        const [year, month] = value.split("-");
        return new Date(Number(year), Number(month) - 1).toLocaleDateString(
          undefined,
          { month: "short", year: "numeric" },
        );
      }

      function safeResumeUrl(value) {
        try {
          const url = new URL(value);
          return url.protocol === "https:" || url.protocol === "http:"
            ? url.toString()
            : "";
        } catch {
          return "";
        }
      }

      function renderCandidateResume(data) {
        if (!data) return "";
        const content = data.sections
          .map((section) => {
            if (section === "summary")
              return `<section><h2>Profile</h2><p>${escapeHtml(data.summary || "No summary added.")}</p></section>`;
            if (section === "skills")
              return `<section><h2>Skills</h2><p>${data.skills.length ? data.skills.map(escapeHtml).join(" · ") : "No skills added."}</p></section>`;
            if (section === "experience")
              return `<section><h2>Experience</h2>${data.experience.length ? data.experience.map((item) => `<article><h3>${escapeHtml(item.title)} · ${escapeHtml(item.company)}</h3><p>${escapeHtml(item.location)} · ${escapeHtml(formatResumeMonth(item.start))} – ${escapeHtml(item.current ? "Present" : item.end ? formatResumeMonth(item.end) : "End date not provided")}</p>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}</article>`).join("") : "<p>No work experience added.</p>"}</section>`;
            if (section === "education")
              return `<section><h2>Education</h2>${data.education.length ? data.education.map((item) => `<article><h3>${escapeHtml(item.qualification)} · ${escapeHtml(item.institution)}</h3><p>${escapeHtml(item.field)} · ${escapeHtml(formatResumeMonth(item.start))}${item.end ? ` – ${escapeHtml(formatResumeMonth(item.end))}` : ""}</p>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ""}</article>`).join("") : "<p>No education added.</p>"}</section>`;
            if (section === "certifications")
              return `<section><h2>Certifications</h2>${data.certifications.length ? data.certifications.map((item) => {
                const url = safeResumeUrl(item.credentialUrl);
                return `<article><h3>${escapeHtml(item.name)}</h3><p>${escapeHtml(item.issuer)}${item.date ? ` · ${escapeHtml(formatResumeMonth(item.date))}` : ""}</p>${url ? `<p><a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(url)}</a></p>` : ""}</article>`;
              }).join("") : "<p>No certifications added.</p>"}</section>`;
            return `<section><h2>Professional links</h2>${data.links.length ? `<ul>${data.links.map(([label, value]) => {
              const url = safeResumeUrl(value);
              return url ? `<li><a href="${escapeHtml(url)}" rel="noopener noreferrer">${escapeHtml(label)}</a></li>` : "";
            }).join("")}</ul>` : "<p>No links added.</p>"}</section>`;
          })
          .join("");
        const contactDetails = [
          data.includeEmail ? data.email : "",
          data.includePhone ? data.phone : "",
        ].filter(Boolean);
        return `<article class="resume-print-sheet"><header><h1>${escapeHtml(data.title || "Resume")}</h1><p>${escapeHtml(data.headline)}${data.location ? ` · ${escapeHtml(data.location)}` : ""}</p>${contactDetails.length ? `<p>${contactDetails.map(escapeHtml).join(" · ")}</p>` : ""}</header>${content || "<p>Select at least one section to include.</p>"}</article>`;
      }

      function updateResumeBuilderPreview() {
        const preview = profileContent.querySelector(
          "[data-resume-builder-preview]",
        );
        if (preview)
          preview.innerHTML = renderCandidateResume(collectCandidateResume());
      }

      function downloadCandidateResume() {
        const data = collectCandidateResume();
        if (!data) return;
        try {
          const title = data.title || "Resume";
          const filename =
            `${title.replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "resume"}.html`;
          const documentMarkup = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>body{max-width:800px;margin:40px auto;padding:0 28px;color:#17231d;font:15px/1.55 Arial,sans-serif}.resume-print-sheet h1{font-size:30px}.resume-print-sheet h2{border-bottom:1px solid #ccd5ce;padding-bottom:5px;text-transform:uppercase;font-size:15px}.resume-print-sheet h3{margin-bottom:2px;font-size:16px}.resume-print-sheet p{margin-top:4px;white-space:pre-wrap}@media print{body{margin:0 auto}}</style></head><body>${renderCandidateResume(data)}</body></html>`;
          const blob = new Blob([documentMarkup], {
            type: "text/html;charset=utf-8",
          });
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.href = url;
          link.download = filename;
          link.hidden = true;
          document.body.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          showToast("Standalone resume downloaded.", "success");
        } catch {
          profileInputError(
            "The resume could not be downloaded. Try printing it or save your profile and retry.",
          );
        }
      }

      function printCandidateResume() {
        const data = collectCandidateResume();
        if (!data) return;
        const printWindow = window.open("", "_blank");
        if (!printWindow) {
          profileInputError("Allow pop-ups to preview and print your resume.");
          return;
        }
        printWindow.opener = null;
        printWindow.document.write(
          `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(data.title || "Resume")}</title><style>body{max-width:800px;margin:40px auto;padding:0 28px;color:#17231d;font:15px/1.55 Arial,sans-serif}.resume-print-sheet h1{font-size:30px}.resume-print-sheet h2{border-bottom:1px solid #ccd5ce;padding-bottom:5px;text-transform:uppercase;font-size:15px}.resume-print-sheet h3{margin-bottom:2px;font-size:16px}.resume-print-sheet p{margin-top:4px;white-space:pre-wrap}@media print{body{margin:0 auto}}</style></head><body>${renderCandidateResume(data)}<script>window.addEventListener("load",()=>window.print())<\/script></body></html>`,
        );
        printWindow.document.close();
      }

      function renumberProfileEntries(kind) {
        const experience = kind === "experience";
        const education = kind === "education";
        const selector = experience
          ? "[data-experience-entry]"
          : education
            ? "[data-education-entry]"
            : "[data-certification-entry]";
        const list = profileContent.querySelector(
          experience
            ? "#profile-experience-list"
            : education
              ? "#profile-education-list"
              : "#profile-certification-list",
        );
        const entries = [...list.querySelectorAll(selector)];
        entries.forEach((entry, index) => {
          entry.outerHTML = experience
            ? renderExperienceEntry(
                {
                  title: entry.querySelector('[data-exp-field="title"]').value,
                  company: entry.querySelector('[data-exp-field="company"]')
                    .value,
                  location: entry.querySelector('[data-exp-field="location"]')
                    .value,
                  startDate: entry.querySelector('[data-exp-field="startDate"]')
                    .value,
                  endDate: entry.querySelector('[data-exp-field="endDate"]')
                    .value,
                  current: entry.querySelector('[data-exp-field="current"]')
                    .checked,
                  description: entry.querySelector(
                    '[data-exp-field="description"]',
                  ).value,
                },
                index,
              )
            : education
              ? renderEducationEntry(
                {
                  institution: entry.querySelector(
                    '[data-edu-field="institution"]',
                  ).value,
                  qualification: entry.querySelector(
                    '[data-edu-field="qualification"]',
                  ).value,
                  fieldOfStudy: entry.querySelector(
                    '[data-edu-field="fieldOfStudy"]',
                  ).value,
                  startDate: entry.querySelector('[data-edu-field="startDate"]')
                    .value,
                  endDate: entry.querySelector('[data-edu-field="endDate"]')
                    .value,
                  description: entry.querySelector(
                    '[data-edu-field="description"]',
                  ).value,
                },
                index,
              )
              : renderCertificationEntry(
                  {
                    name: entry.querySelector('[data-cert-field="name"]').value,
                    issuer: entry.querySelector('[data-cert-field="issuer"]')
                      .value,
                    issueDate: entry.querySelector('[data-cert-field="issueDate"]')
                      .value,
                    credentialUrl: entry.querySelector(
                      '[data-cert-field="credentialUrl"]',
                    ).value,
                  },
                  index,
                );
        });
        if (!entries.length) {
          const label =
            kind === "experience"
              ? "work experience"
              : kind === "education"
                ? "education"
                : "certifications";
          list.innerHTML = `<p class="workspace-notice">No ${label} added yet.</p>`;
        }
      }

      profileContent.addEventListener("change", async (event) => {
        const applicantView = event.target.closest("[data-applicant-view]");
        if (applicantView) {
          if (!applicantView.value) return;
          try {
            const views = await readAuthResponse(
              await employerRequest("/api/employer/candidate-searches"),
            );
            const view = views.find(
              (item) => String(item.id) === applicantView.value,
            );
            if (view?.filters) await loadEmployerApplicants(1, view.filters);
          } catch (error) {
            showToast(
              `Saved applicant view could not be loaded: ${displayAuthError(error)}`,
            );
          }
          return;
        }
        if (event.target.closest("#profile-form"))
          updateResumeBuilderPreview();
        if (
          event.target.id === "profile-photo-input" &&
          event.target.files?.[0]
        ) {
          await startPhotoCrop(event.target.files[0]);
          event.target.value = "";
        }
        if (
          event.target.id === "profile-resume-input" &&
          event.target.files?.[0]
        ) {
          await uploadCandidateResume(event.target.files[0]);
          event.target.value = "";
        }
        if (event.target.matches('[data-exp-field="current"]')) {
          const endDate = event.target
            .closest("[data-experience-entry]")
            .querySelector('[data-exp-field="endDate"]');
          endDate.disabled = event.target.checked;
          if (event.target.checked) endDate.value = "";
        }
      });

      profileContent.addEventListener("input", (event) => {
        if (event.target.closest("#profile-form"))
          updateResumeBuilderPreview();
      });

      document
        .querySelector("#workspace-org-switcher")
        .addEventListener("change", (event) => {
          state.employerOrganizationId = Number(event.target.value);
          state.employerJobsPage = 1;
          state.employerApplicantsPage = 1;
          state.employerApplicantFilters = {};
          localStorage.setItem(
            "esllp-employer-organization-id",
            String(state.employerOrganizationId),
          );
          route();
        });

      profileContent.addEventListener("change", async (event) => {
        if (!event.target.matches(".team-member-role")) return;
        const select = event.target;
        const role = select.value;
        if (
          role === "removed" &&
          !window.confirm("Remove this member’s company access?")
        ) {
          await loadEmployerTeam();
          return;
        }
        select.disabled = true;
        try {
          const result = await readAuthResponse(
            await employerRequest(
              `/api/employer/team/${encodeURIComponent(select.dataset.teamMember)}`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ role }),
              },
            ),
          );
          await loadEmployerTeam();
          showToast(
            role === "removed" ? "Team access removed." : "Team role updated.",
          );
        } catch (error) {
          showToast(`Team access was not changed: ${displayAuthError(error)}`);
          select.disabled = false;
        }
      });

      profileContent.addEventListener("reset", (event) => {
        if (event.target.id === "employer-applicant-filter") {
          window.setTimeout(() => {
            loadEmployerApplicants(1, {});
          }, 0);
          return;
        }
        if (event.target.id !== "employer-job-form") return;
        window.setTimeout(() => {
          event.target.elements.jobId.value = "";
          event.target.querySelector("#employer-job-form-title").textContent =
            "Create a job draft";
          event.target.querySelector('[type="submit"]').textContent =
            "Save draft";
        }, 0);
      });

      profileContent.addEventListener("input", (event) => {
        if (event.target.id === "photo-crop-zoom") {
          photoCropState.zoom = Number(event.target.value);
          drawPhotoCrop();
        }
      });

      profileContent.addEventListener("pointerdown", (event) => {
        if (event.target.id !== "photo-crop-canvas" || !photoCropState.image)
          return;
        const canvas = event.target;
        const crop = cropSourceRect(photoCropState.image);
        photoCropState.drag = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          cropX: photoCropState.x,
          cropY: photoCropState.y,
          maxX: crop.maxX,
          maxY: crop.maxY,
          size: crop.size,
          width: canvas.clientWidth,
          height: canvas.clientHeight,
        };
        canvas.setPointerCapture(event.pointerId);
      });

      profileContent.addEventListener("pointermove", (event) => {
        const drag = photoCropState.drag;
        if (!drag || drag.pointerId !== event.pointerId) return;
        photoCropState.x = drag.maxX
          ? Math.max(
              0,
              Math.min(
                1,
                drag.cropX -
                  ((event.clientX - drag.x) * drag.size) /
                    drag.width /
                    drag.maxX,
              ),
            )
          : 0.5;
        photoCropState.y = drag.maxY
          ? Math.max(
              0,
              Math.min(
                1,
                drag.cropY -
                  ((event.clientY - drag.y) * drag.size) /
                    drag.height /
                    drag.maxY,
              ),
            )
          : 0.5;
        drawPhotoCrop();
      });

      profileContent.addEventListener("pointerup", (event) => {
        if (photoCropState.drag?.pointerId === event.pointerId)
          photoCropState.drag = null;
      });

      profileContent.addEventListener("cancel", () => disposePhotoCrop(), true);

      async function ensureEmployerOrganizations() {
        if (authState.user?.role !== "employer") return [];
        if (!state.employerOrganizations.length) {
          const response = await authenticatedFetch(
            "/api/employer/organizations",
          );
          const organizations = await readAuthResponse(response);
          if (
            !Array.isArray(organizations) ||
            organizations.some(
              (item) =>
                !Number.isSafeInteger(item.id) ||
                typeof item.name !== "string" ||
                !["owner", "admin", "recruiter", "hiring_manager", "billing"].includes(item.role),
            )
          ) {
            throw new Error(
              "The company workspaces service returned an unexpected response.",
            );
          }
          state.employerOrganizations = organizations;
        }
        if (!state.employerOrganizations.length) {
          throw new Error(
            "No company workspace is linked to this employer account.",
          );
        }
        if (
          !state.employerOrganizations.some(
            (item) => item.id === state.employerOrganizationId,
          )
        ) {
          state.employerOrganizationId = state.employerOrganizations[0].id;
          localStorage.setItem(
            "esllp-employer-organization-id",
            String(state.employerOrganizationId),
          );
        }
        return state.employerOrganizations;
      }

      function currentEmployerMemberRole() {
        return state.employerOrganizations.find(
          (organization) => organization.id === state.employerOrganizationId,
        )?.role;
      }

      function employerCanManageCompany() {
        return ["owner", "admin"].includes(currentEmployerMemberRole());
      }

      function employerCanManageJobs() {
        return ["owner", "admin", "recruiter"].includes(currentEmployerMemberRole());
      }

      function employerCanManageApplications() {
        return ["owner", "admin", "recruiter", "hiring_manager"].includes(currentEmployerMemberRole());
      }

      async function employerRequest(url, options = {}) {
        await ensureEmployerOrganizations();
        return authenticatedFetch(url, {
          ...options,
          headers: {
            ...options.headers,
            "X-Organization-Id": String(state.employerOrganizationId),
          },
        });
      }

      function setEmployerOrganizationSwitcher() {
        const select = document.querySelector("#workspace-org-switcher");
        const isEmployer = authState.user?.role === "employer";
        select.hidden = !isEmployer || state.employerOrganizations.length < 2;
        if (isEmployer) {
          select.innerHTML = state.employerOrganizations
            .map(
              (organization) =>
                `<option value="${organization.id}"${organization.id === state.employerOrganizationId ? " selected" : ""}>${escapeHtml(organization.name)}</option>`,
            )
            .join("");
        }
      }

      function isPendingEmployer() {
        return (
          authState.user?.role === "employer" &&
          authState.user.employerApprovalStatus === "pending" &&
          state.platformConfiguration.employerApprovalRequired
        );
      }

      async function loadPublicPlatformConfiguration() {
        const response = await fetch("/api/auth/config", { cache: "no-store" });
        const configuration = await readAuthResponse(response);
        state.platformConfiguration = {
          candidateRegistrationEnabled:
            configuration.candidateRegistrationEnabled !== false,
          employerRegistrationEnabled:
            configuration.employerRegistrationEnabled !== false,
          employerApprovalRequired:
            configuration.employerApprovalRequired !== false,
          captchaSiteKey: configuration.captchaSiteKey || null,
          captchaRequired: configuration.captchaRequired === true,
        };
        return state.platformConfiguration;
      }

      function pendingEmployerNotice(message) {
        return `<div class="workspace-notice" role="status"><strong>Pending admin approval.</strong> ${escapeHtml(message)} <button class="button" type="button" data-refresh-employer-approval>Check approval status</button></div>`;
      }

      function workspaceItems(role) {
        if (role === "employer") {
          const items = [
            {
              key: "overview",
              label: "Overview",
              icon: "⌂",
              href: "#dashboard",
            },
            {
              key: "company",
              label: "Company profile",
              icon: "▦",
              href: "#dashboard/company",
            },
            {
              key: "jobs",
              label: "Manage jobs",
              icon: "▤",
              href: "#dashboard/jobs",
            },
            {
              key: "applicants",
              label: "Applicants",
              icon: "♙",
              href: "#dashboard/applicants",
            },
            {
              key: "candidates",
              label: "Discover candidates",
              icon: "⌕",
              href: "#dashboard/candidates",
            },
            {
              key: "interviews",
              label: "Interviews",
              icon: "◷",
              href: "#dashboard/interviews",
            },
            {
              key: "hiring-reports",
              label: "Hiring reports",
              icon: "▥",
              href: "#dashboard/hiring-reports",
            },
            {
              key: "team",
              label: "Team & access",
              icon: "♧",
              href: "#dashboard/team",
            },
            {
              key: "notifications",
              label: "Notifications",
              icon: "♢",
              href: "#dashboard/notifications",
            },
            {
              key: "reports",
              label: "My reports",
              icon: "⚑",
              href: "#dashboard/reports",
            },
            {
              key: "billing",
              label: "Plan & billing",
              icon: "◇",
              href: "#dashboard/billing",
            },
          ];
          const membershipRole = currentEmployerMemberRole();
          const roleItems = items.filter((item) => {
            if (
              ["applicants", "candidates", "hiring-reports"].includes(item.key) &&
              !employerCanManageApplications()
            )
              return false;
            if (item.key === "team" && !["owner", "admin"].includes(membershipRole))
              return false;
            if (item.key === "interviews" && membershipRole === "billing")
              return false;
            return true;
          });
          const visibleItems = roleItems.map((item) =>
            item.key === "jobs" && !employerCanManageJobs()
              ? { ...item, label: "Job listings" }
              : item,
          );
          return isPendingEmployer()
            ? visibleItems.filter((item) =>
                ["overview", "company", "jobs"].includes(item.key),
              )
            : visibleItems;
        }
        return [
          { key: "overview", label: "Overview", icon: "⌂", href: "#dashboard" },
          {
            key: "onboarding",
            label: "Guided setup",
            icon: "✓",
            href: "#dashboard/onboarding",
          },
          {
            key: "profile",
            label: "My profile",
            icon: "◉",
            href: "#dashboard/profile",
          },
          {
            key: "jobs",
            label: "Find jobs",
            icon: "⌕",
            href: "#dashboard/jobs",
          },
          {
            key: "saved",
            label: "Saved jobs",
            icon: "♡",
            href: "#dashboard/saved",
          },
          {
            key: "saved-searches",
            label: "Saved searches",
            icon: "⌕",
            href: "#dashboard/saved-searches",
          },
          {
            key: "applications",
            label: "Applications",
            icon: "▣",
            href: "#dashboard/applications",
          },
          {
            key: "interviews",
            label: "Interviews",
            icon: "◷",
            href: "#dashboard/interviews",
          },
          {
            key: "recommendations",
            label: "Recommended jobs",
            icon: "✦",
            href: "#dashboard/recommendations",
          },
          {
            key: "notifications",
            label: "Notifications",
            icon: "♢",
            href: "#dashboard/notifications",
          },
          {
            key: "reports",
            label: "My reports",
            icon: "⚑",
            href: "#dashboard/reports",
          },
        ];
      }

      function renderWorkspaceFrame(page) {
        const user = authState.user;
        if (!user) return;
        const isEmployer = user.role === "employer";
        const pendingEmployer = isPendingEmployer();
        const pageTitle =
          {
            overview: "Overview",
            onboarding: "Guided setup",
            profile: "My profile",
            jobs: isPendingEmployer()
              ? "Job listings"
              : isEmployer
                ? "Manage jobs"
                : "Find jobs",
            saved: "Saved jobs",
            "saved-searches": "Saved searches",
            applications: "Applications",
            company: "Company profile",
            applicants: "Applicants",
            interviews: "Interviews",
            "hiring-reports": "Hiring reports",
            team: "Team & access",
            notifications: "Notifications",
            reports: "My reports",
            billing: "Plan & billing",
            job: "Job details",
          }[page] || "Overview";
        const membershipRole = isEmployer ? currentEmployerMemberRole() : null;
        document.querySelector("#workspace-role-label").textContent =
          pendingEmployer
            ? "Employer workspace · pending approval"
            : isEmployer
              ? `Employer workspace · ${String(membershipRole || "member").replaceAll("_", " ")}`
              : "Candidate workspace";
        document.querySelector("#workspace-current-title").textContent =
          pageTitle;
        document.querySelector("#workspace-user-name").textContent =
          user.displayName;
        document.querySelector("#workspace-user-role").textContent = user.role;
        document.querySelector("#workspace-user-avatar").textContent =
          user.displayName
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0] || "")
            .join("")
            .toUpperCase();
        setEmployerOrganizationSwitcher();
        const activeKey = page === "job" ? "jobs" : page;
        workspaceNav.innerHTML = workspaceItems(user.role)
          .map(
            (item) =>
              `<a href="${item.href}" class="${item.key === activeKey ? "active" : ""}" aria-label="${escapeHtml(item.label)}" title="${item.disabled ? "This workflow will be enabled when its server features are implemented" : escapeHtml(item.label)}"${item.key === activeKey ? ' aria-current="page"' : ""}${item.disabled ? ' aria-disabled="true"' : ""}>
          <span class="nav-icon" aria-hidden="true">${item.icon}</span><span class="nav-text">${escapeHtml(item.label)}</span>${item.disabled ? '<span class="nav-text" aria-hidden="true"> · soon</span>' : ""}
        </a>`,
          )
          .join("");
        workspaceNav
          .querySelector(".active")
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }

      function workspaceHeading(kicker, title, description) {
        return `<div class="workspace-heading"><div><div class="workspace-kicker">${escapeHtml(kicker)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div></div>`;
      }

      function profileCompleteness(profile) {
        const checks = profileSectionChecks(profile);
        return Math.round(
          ((checks.length - checks.filter(([complete]) => !complete).length) /
            checks.length) *
            100,
        );
      }

      function profileSectionChecks(profile) {
        return [
          [Boolean(profile.displayName?.trim()), "Name"],
          [Boolean(profile.headline?.trim()), "Professional headline"],
          [Boolean(profile.location?.trim()), "Current location"],
          [Boolean(profile.summary?.trim()), "Professional summary"],
          [profile.skills.length > 0, "Skills"],
          [profile.experience.length > 0, "Work experience"],
          [profile.education.length > 0, "Education"],
          [profile.desiredJobTitles.length > 0, "Target roles"],
          [
            profile.employmentTypes.length > 0 ||
              profile.workplaceTypes.length > 0,
            "Work preferences",
          ],
          [profile.preferredLocations?.length > 0, "Preferred locations"],
          [
            profile.hasResume && profile.resumeScanStatus === "clean",
            "A clean resume",
          ],
        ];
      }

      function profileMissingSections(profile) {
        return profileSectionChecks(profile)
          .filter(([complete]) => !complete)
          .map(([, label]) => label);
      }

      async function loadEmployerOverview() {
        const pendingEmployer = isPendingEmployer();
        const canViewHiringPipeline = employerCanManageApplications();
        const canManageJobs = employerCanManageJobs();
        profileContent.innerHTML =
          '<section class="workspace-welcome"><h2>Welcome to your hiring workspace</h2><p>Loading company activity and hiring metrics…</p></section><div class="workspace-stat-grid"><article class="workspace-stat"><span class="workspace-stat-label">Active jobs</span><strong class="workspace-stat-value">—</strong></article><article class="workspace-stat"><span class="workspace-stat-label">Applicants</span><strong class="workspace-stat-value">—</strong></article><article class="workspace-stat"><span class="workspace-stat-label">Plan</span><strong class="workspace-stat-value">—</strong></article></div>';
        try {
          const response = await employerRequest("/api/employer/dashboard");
          const dashboard = await readAuthResponse(response);
          const metrics = dashboard.metrics;
          const pipeline = metrics.pipeline || {};
          profileContent.innerHTML = `${pendingEmployer ? pendingEmployerNotice("This dashboard is read-only until an administrator approves your employer account. You can review your company profile and job listings, but cannot make changes.") : ""}
          ${workspaceHeading(dashboard.organization.name, `Welcome, ${authState.user.displayName}`, pendingEmployer ? "Read-only preview of your employer workspace while your account awaits administrator approval." : "Your team’s hiring activity, applicant pipeline, and plan usage at a glance.")}
          <section class="workspace-panel"><h2>Your account link</h2><form class="profile-fields" id="username-form" novalidate><label class="profile-field">Username<input name="username" type="text" pattern="[A-Za-z0-9][A-Za-z0-9-]{2,29}" minlength="3" maxlength="30" autocomplete="username" required value="${escapeHtml(authState.user.username || "")}"></label><p class="profile-field">Company page link: <a href="/u/${encodeURIComponent(authState.user.username || "")}" target="_blank" rel="noopener noreferrer">${escapeHtml(location.origin)}/u/${escapeHtml(authState.user.username || "")}</a></p><div class="profile-form-actions full"><button class="button button-light" type="submit">Update link</button></div></form><small>Employer account links redirect to your public company page.</small></section>
          <section class="workspace-welcome"><h2>${pendingEmployer ? "Your employer workspace is awaiting approval." : "Build a great team, one thoughtful hire at a time."}</h2><p>${pendingEmployer ? "Once approved, you’ll be able to update your company, publish roles, review applications, and coordinate hiring." : "Publish roles, review candidate applications, coordinate interviews, and keep your hiring team aligned from one workspace."}</p>${pendingEmployer ? "" : `<a class="button button-lime" href="#dashboard/jobs">${canManageJobs ? "Manage open roles" : "Review job listings"} →</a>`}</section>
          <div class="workspace-stat-grid">
            <article class="workspace-stat"><span class="workspace-stat-label">Active jobs</span><strong class="workspace-stat-value">${metrics.activeJobs}</strong><span class="workspace-stat-note">${pendingEmployer ? "Job publishing unlocks after approval." : `${dashboard.limits.jobsRemaining} plan slot(s) remaining · limit ${dashboard.limits.activeJobs} · ${dashboard.metrics.paidPostingJobs} paid add-on(s)`}</span></article>
            ${canViewHiringPipeline ? `
            <article class="workspace-stat"><span class="workspace-stat-label">Total applicants</span><strong class="workspace-stat-value">${metrics.totalApplicants}</strong><span class="workspace-stat-note">${pipeline.submitted || 0} awaiting review</span></article>
            ` : ""}
            <article class="workspace-stat"><span class="workspace-stat-label">Plan & team seats</span><strong class="workspace-stat-value">${escapeHtml(dashboard.organization.planKey)}</strong><span class="workspace-stat-note">${dashboard.organization.subscriptionStatus.replace(/_/g, " ")} · ${dashboard.limits.seats} seat(s)</span></article>
          </div>
          ${canViewHiringPipeline ? `
          <div class="workspace-stat-grid">
            <article class="workspace-stat"><span class="workspace-stat-label">In review</span><strong class="workspace-stat-value">${pipeline.in_review || 0}</strong><span class="workspace-stat-note">Candidates in your review queue.</span></article>
            <article class="workspace-stat"><span class="workspace-stat-label">Interviews</span><strong class="workspace-stat-value">${pipeline.interview || 0}</strong><span class="workspace-stat-note">Candidates in the interview stage.</span></article>
            <article class="workspace-stat"><span class="workspace-stat-label">Offers</span><strong class="workspace-stat-value">${pipeline.offer || 0}</strong><span class="workspace-stat-note">Offers currently in progress.</span></article>
          </div>
          ` : ""}
          ${
            pendingEmployer || !canViewHiringPipeline
              ? ""
              : `<section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Recent applications</h2><p>Latest candidates across your company’s roles.</p></div><a class="text-link" href="#dashboard/applicants">View applicants →</a></div>
            ${dashboard.recentApplications.length ? `<div class="workspace-action-list">${dashboard.recentApplications.map((item) => `<a class="workspace-action" href="#dashboard/applicants"><span>${escapeHtml(item.job.title)}</span><span><span class="employer-pill">${escapeHtml(applicationStatusLabel(item.status))}</span> · ${escapeHtml(new Date(item.createdAt).toLocaleDateString())}</span></a>`).join("")}</div>` : '<p class="workspace-notice">No applications yet. Publish a role to start building your pipeline.</p>'}
          </section>`
          }`;
        } catch (error) {
          profileContent.innerHTML = `${workspaceHeading("Employer workspace", "Your hiring workspace", "Manage hiring activity across your company.")}<div class="workspace-notice error" role="alert">${escapeHtml(displayAuthError(error))}</div>`;
        }
      }

      async function loadEmployerCompany() {
        const pendingEmployer = isPendingEmployer();
        const canManageCompany = !pendingEmployer && employerCanManageCompany();
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading company profile…</div>';
        try {
          const response = await employerRequest("/api/employer/company");
          const company = await readAuthResponse(response);
          if (!canManageCompany) {
            profileContent.innerHTML = `${pendingEmployer ? pendingEmployerNotice("This company profile is visible for review but cannot be edited until your employer account is approved.") : '<div class="workspace-notice">Your company role can view this profile but cannot edit company settings.</div>'}
            ${workspaceHeading("Read-only preview", "Company profile", "Review your organization’s current details.")}
            <section class="workspace-panel">${company.logoUrl ? `<img src="${escapeHtml(company.logoUrl)}" alt="${escapeHtml(company.name)} logo" referrerpolicy="no-referrer" loading="lazy" style="max-width:180px;max-height:90px;object-fit:contain">` : ""}<div class="workspace-action-list">
              <div class="workspace-action"><span>Company name</span><strong>${escapeHtml(company.name)}</strong></div>
              <div class="workspace-action"><span>Website</span><strong>${escapeHtml(company.website || "Not provided")}</strong></div>
              <div class="workspace-action"><span>Company verification</span><strong>${escapeHtml(company.verificationStatus || "unsubmitted")}</strong></div>
              <div class="workspace-action"><span>Industry</span><strong>${escapeHtml(company.industry || "Not provided")}</strong></div>
              <div class="workspace-action"><span>Company size</span><strong>${escapeHtml(company.companySize || "Not provided")}</strong></div>
              <div class="workspace-action"><span>About</span><strong>${escapeHtml(company.description || "Not provided")}</strong></div>
            </div></section>`;
            return;
          }
          profileContent.innerHTML = `${workspaceHeading("Company settings", "Company profile", "Keep your organization identity consistent across job listings and candidate communications.")}
          <section class="workspace-panel"><form id="employer-company-form" class="employer-form">
            <label>Company name<input name="name" value="${escapeHtml(company.name)}" minlength="2" maxlength="160" required></label>
            <label>Website<input name="website" type="url" value="${escapeHtml(company.website || "")}" maxlength="500" placeholder="https://example.com"></label>
            <label>Industry<select name="industry"><option value="">Select an industry</option>${state.jobTaxonomies.industries.map((industry) => `<option value="${escapeHtml(industry)}"${company.industry === industry ? " selected" : ""}>${escapeHtml(industry)}</option>`).join("")}${company.industry && !state.jobTaxonomies.industries.includes(company.industry) ? `<option value="${escapeHtml(company.industry)}" selected>${escapeHtml(company.industry)} · inactive</option>` : ""}</select></label>
            <label>Company size<select name="companySize"><option value="">Select size</option>${["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"].map((size) => `<option value="${size}"${company.companySize === size ? " selected" : ""}>${size} employees</option>`).join("")}</select></label>
            <label class="full">About your company<textarea name="description" maxlength="5000" placeholder="What does your company do?">${escapeHtml(company.description || "")}</textarea></label>
            <div class="employer-form-actions full"><button class="button button-dark" type="submit">Save company profile</button><span id="company-form-status" role="status"></span></div>
          </form></section>`;
          profileContent.insertAdjacentHTML("beforeend", `<section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Company logo</h2><p>Upload a JPEG, PNG, or WebP image up to 4 MB. It is normalized before display on public company pages.</p></div></div>
            ${company.logoUrl ? `<img src="${escapeHtml(company.logoUrl)}" alt="${escapeHtml(company.name)} logo preview" referrerpolicy="no-referrer" loading="lazy" style="max-width:180px;max-height:90px;object-fit:contain">` : '<p class="workspace-muted">No logo uploaded.</p>'}
            <form id="employer-company-logo-form" class="employer-form"><label>Choose a logo<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required></label><div class="employer-form-actions full"><button class="button button-dark" type="submit">Upload logo</button>${company.logoUrl ? '<button class="button button-light" type="button" data-remove-company-logo>Remove logo</button>' : ""}<span role="status"></span></div></form>
          </section>`);
          profileContent.insertAdjacentHTML("beforeend", `${workspaceHeading("Trust & identity", "Company verification", "Submit public registration details for an administrator to review. Account approval is separate from company verification.")}
          <section class="workspace-panel"><p>Verification status: <strong>${escapeHtml(company.verificationStatus || "unsubmitted")}</strong>${company.verificationNote ? `<br>${escapeHtml(company.verificationNote)}` : ""}</p>
            ${company.verificationStatus === "pending" ? '<p class="workspace-notice">Your request is waiting for administrator review. You can add up to five supporting documents while it is pending.</p>' : company.verificationStatus === "verified" ? '<p class="workspace-notice">This company has been verified. Submitting corrected registration details will temporarily remove the badge while the updated information is reviewed.</p>' : ""}
            ${company.verificationStatus !== "pending" ? `<form id="employer-company-verification-form" class="employer-form">
              <label>Legal entity name<input name="legalName" value="${escapeHtml(company.verificationLegalName || company.name)}" minlength="2" maxlength="180" required></label>
              <label>Registration number<input name="registrationNumber" value="${escapeHtml(company.verificationRegistrationNumber || "")}" minlength="2" maxlength="100" required></label>
              <label>Country or jurisdiction<input name="jurisdiction" value="${escapeHtml(company.verificationJurisdiction || "")}" minlength="2" maxlength="100" required></label>
              <label class="full">Public HTTPS registry or evidence URL<input name="evidenceUrl" type="url" value="${escapeHtml(company.verificationEvidenceUrl || "")}" maxlength="500" placeholder="https://registry.example/company/123" required></label>
              <label class="full">Additional context (optional)<textarea name="details" maxlength="2000" placeholder="Add context that helps the reviewer confirm the registration. Do not include passwords or sensitive personal data.">${escapeHtml(company.verificationDetails || "")}</textarea></label>
              <div class="employer-form-actions full"><button class="button button-dark" type="submit">${company.verificationStatus === "verified" ? "Submit corrected details for review" : "Request company verification"}</button><span role="status"></span></div>
            </form>` : ""}
            ${company.verificationHistory?.length ? `<div class="workspace-action-list"><h3>Verification history</h3>${company.verificationHistory.map((item) => `<div class="workspace-action-list"><div class="workspace-action"><span>${escapeHtml(item.status)} · ${escapeHtml(new Date(item.createdAt).toLocaleDateString())}</span><span>${item.reviewNote ? escapeHtml(item.reviewNote) : "No reviewer note"}</span></div>${item.documents?.map((document) => `<div class="workspace-action"><span>Evidence: ${escapeHtml(document.originalName)} · ${escapeHtml(document.status)}</span><button class="button button-light" type="button" data-remove-company-verification-document="${document.id}" data-request-status="${escapeHtml(item.status)}">${item.status === "pending" ? "Remove" : "Delete retained evidence"}</button></div>`).join("") || ""}</div>`).join("")}</div>` : ""}
            ${company.verificationStatus === "pending" ? `<div class="workspace-action-list"><h3>Supporting documents</h3><p>Up to five documents can be attached to this pending request. You can remove files from the history above.</p><form id="employer-company-verification-document-form" class="employer-form"><label>Add a PDF or DOCX<input name="file" type="file" accept="application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx" required></label><div class="employer-form-actions full"><button class="button button-dark" type="submit">Upload supporting document</button><span role="status"></span></div></form></div>` : ""}
          </section>`);
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error" role="alert">${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-employer-interviews>Try again</button></div>`;
          profileContent
            .querySelector("[data-retry-employer-interviews]")
            ?.addEventListener("click", () => loadEmployerInterviews(page));
        }
      }

      async function loadEmployerJobs(page = state.employerJobsPage) {
        state.employerJobsPage = page;
        const pendingEmployer = isPendingEmployer();
        const canManageJobs = !pendingEmployer && employerCanManageJobs();
        const canMatchCandidates =
          !pendingEmployer && employerCanManageApplications();
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading your job listings…</div>';
        try {
          const response = await employerRequest(
            `/api/employer/jobs?page=${page}&limit=25`,
          );
          const result = await readAuthResponse(response);
          const limits = result.limits;
          profileContent.innerHTML = `${pendingEmployer ? pendingEmployerNotice("Job listings are read-only until an administrator approves your employer account.") : ""}
          ${!pendingEmployer && !canManageJobs ? '<div class="workspace-notice">Your company role can review job listings but cannot create or change them.</div>' : ""}
          ${workspaceHeading(pendingEmployer ? "Read-only preview" : "Hiring", pendingEmployer ? "Your job listings" : "Manage jobs", pendingEmployer ? "Review the listings currently associated with your company." : "Create drafts, publish open roles, and manage every vacancy owned by your company.")}
          <div class="workspace-notice">Plan capacity: ${limits.activeJobs} plan-funded active job slot(s), plus separately purchased posting add-ons; ${limits.seats} team seat(s). Drafts do not use a published job slot.</div>
          ${
            !canManageJobs
              ? ""
              : `
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2 id="employer-job-form-title">Create a job draft</h2><p>New listings stay private until you publish them.</p></div></div>
            <form id="employer-job-form" class="employer-form">
              <input type="hidden" name="jobId">
              <label>Job title<input name="title" minlength="2" maxlength="160" required></label>
              <label>Location<input name="location" list="employer-location-suggestions" minlength="2" maxlength="120" required placeholder="City, region or Remote"></label>
              <datalist id="employer-location-suggestions">${state.jobTaxonomies.locations.map((location) => `<option value="${escapeHtml(location)}"></option>`).join("")}</datalist>
              <label>Job category<select name="category"><option value="">Select a category</option>${state.jobTaxonomies.categories.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}</select></label>
              <label>Industry<select name="industry"><option value="">Select an industry</option>${state.jobTaxonomies.industries.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value)}</option>`).join("")}</select></label>
              <label>Workplace<select name="workplaceType">${state.jobTaxonomies.workplaceTypes.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value.replaceAll("-", " "))}</option>`).join("")}</select></label>
              <label>Employment type<select name="employmentType">${state.jobTaxonomies.employmentTypes.map((value) => `<option value="${escapeHtml(value)}">${escapeHtml(value.replaceAll("-", " "))}</option>`).join("")}</select></label>
              <label>Minimum salary<input name="salaryMin" type="number" min="0" max="2000000000"></label>
              <label>Maximum salary<input name="salaryMax" type="number" min="0" max="2000000000"></label>
              <label>Salary currency<select name="salaryCurrency">${[
                ["INR", "Indian rupee"],
                ["USD", "US dollar"],
                ["GBP", "British pound"],
                ["EUR", "Euro"],
                ["AED", "UAE dirham"],
                ["CAD", "Canadian dollar"],
                ["AUD", "Australian dollar"],
                ["SGD", "Singapore dollar"],
              ]
                .map(
                  ([code, label]) =>
                    `<option value="${code}">${code} · ${label}</option>`,
                )
                .join("")}</select></label>
              <label>Pay period<select name="salaryPeriod">${[
                ["year", "Per year"],
                ["month", "Per month"],
                ["week", "Per week"],
                ["day", "Per day"],
                ["hour", "Per hour"],
              ]
                .map(
                  ([value, label]) =>
                    `<option value="${value}">${label}</option>`,
                )
                .join("")}</select></label>
              <label>Number of openings<input name="numberOfOpenings" type="number" min="1" max="2000000000" step="1" value="1" required></label>
              <label>Application deadline <span>(optional; without one, the job stays active until closed)</span><input name="applicationDeadline" type="date"></label>
              <label>Experience<input name="experience" maxlength="80" placeholder="3+ years"></label>
              <label class="full">Required skills <span>(up to 30; separate with commas)</span><input name="skills" maxlength="2000" placeholder="JavaScript, SQL"></label>
              <label class="full">Preferred skills <span>(optional; up to 30; candidates are not excluded for these)</span><input name="preferredSkills" maxlength="2000" placeholder="Cloud platforms, data visualization"></label>
              <label class="full">Job description <span>(at least 100 characters required to publish; drafts may be incomplete)</span><textarea name="description" maxlength="20000" placeholder="Responsibilities, requirements and benefits…"></textarea></label>
              <label class="full">Application questions <span>(up to 10, one per line: plain text, [yes/no] question, [choice:Option A|Option B] question, or [eligibility] yes/no question. Prefix optional questions with [optional]. Eligibility questions require an answer; “No” is flagged for review, not auto-rejected.)</span><textarea name="applicationQuestions" maxlength="3000" placeholder="Why are you interested in this role?&#10;[optional] [yes/no] Can you work on-site?&#10;[eligibility] Are you legally authorized to work here?&#10;[choice:Full-time|Part-time|Contract] Which schedule do you prefer?"></textarea></label>
              <div class="full"><button class="button button-light" id="employer-local-job-assistance" type="button">Review description &amp; draft interview questions</button><div id="employer-job-assistance-result" class="workspace-notice" role="status" aria-live="polite" hidden></div><small>This local rules-based helper sends no job or candidate data to an external AI service. Review all suggestions before use.</small></div>
              <label class="full">Required application documents <span>(optional; one label per line, up to 5. Prefix optional documents with [optional]. Candidates can upload PDF or DOCX files.)</span><textarea name="requiredDocuments" maxlength="1000" placeholder="Resume or CV&#10;[optional] Portfolio"></textarea></label>
              <div class="employer-form-actions full"><button class="button button-dark" type="submit">Save draft</button><button class="button" type="reset" data-reset-employer-job>Clear</button><span id="employer-job-form-status" role="status"></span></div>
            </form>
          </section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Import jobs from CSV</h2><p>Upload up to 50 jobs at once. Imports create private drafts; review and publish them individually.</p></div></div>
            <p><a class="button" download="job-import-template.csv" href="data:text/csv;charset=utf-8,title%2Clocation%2Ccategory%2Cindustry%2CworkplaceType%2CemploymentType%2CsalaryMin%2CsalaryMax%2CsalaryCurrency%2CsalaryPeriod%2CapplicationDeadline%2CnumberOfOpenings%2Cexperience%2Cskills%2Cdescription%0A">Download CSV template</a> Skills use a pipe (|) separator.</p>
            <form id="employer-job-import-form" class="employer-form">
              <label class="full">CSV file (maximum 1 MB)<input id="employer-job-csv-file" name="csvFile" type="file" accept=".csv,text/csv" required></label>
              <div id="employer-job-import-preview" class="full" role="status" aria-live="polite"></div>
              <div class="employer-form-actions full"><button class="button button-dark" type="submit" disabled>Import as drafts</button><span id="employer-job-import-status" role="status"></span></div>
            </form>
          </section>`
          }
          ${canMatchCandidates ? `<section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Discoverable candidate matches</h2><p>Ranks only candidate profiles set to recruiter-visible, using listed skills and role preferences. It does not search private resume text or make hiring decisions.</p></div></div><form id="employer-job-match-form" class="employer-form"><label>Published job<select name="jobId" required>${result.items.filter((job) => job.isActive).map((job) => `<option value="${job.id}">${escapeHtml(job.title)}</option>`).join("")}</select></label><button class="button button-dark" type="submit"${result.items.some((job) => job.isActive) ? "" : " disabled"}>Find profile matches</button></form><div id="employer-job-match-results" role="status" aria-live="polite"></div></section>` : ""}
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Your listings</h2><p>${result.total} job(s) owned by this company.</p></div></div>
            ${result.items.some((job) => job.requiresPostingPurchase) ? '<div class="workspace-notice">Approved listings are on hold because your plan has no open-job capacity. Visit Plan &amp; billing to purchase a one-time posting or change your plan.</div>' : ""}
            ${result.items.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Role</th><th>Location</th><th>Salary</th><th>Openings</th><th>Deadline</th><th>Applicants</th><th>Status</th><th>Created</th>${canManageJobs ? "<th>Actions</th>" : ""}</tr></thead><tbody>${result.items.map((job) => `<tr><td>${escapeHtml(job.title)}</td><td>${escapeHtml(job.location)}</td><td>${job.salaryMin == null && job.salaryMax == null ? "Not provided" : `${escapeHtml(job.salaryCurrency)} ${job.salaryMin ?? ""}${job.salaryMin != null && job.salaryMax != null ? "–" : ""}${job.salaryMax ?? ""} / ${escapeHtml(job.salaryPeriod)}`}</td><td>${job.numberOfOpenings ?? 1}</td><td>${escapeHtml(job.applicationDeadline || "—")}</td><td>${job.applicationCount}</td><td><span class="employer-pill">${job.expired ? "expired" : job.isActive ? "published" : job.requiresPostingPurchase ? "approved · billing required" : escapeHtml(job.moderationStatus || "draft")}</span>${job.moderationNote ? `<small>${escapeHtml(job.moderationNote)}</small>` : ""}${job.expired ? `<small>${job.isActive ? "Update the deadline to renew this still-active listing." : "To renew, update the deadline, save, then submit again."}</small>` : ""}</td><td>${escapeHtml(new Date(job.createdAt).toLocaleDateString())}</td>${canManageJobs ? `<td><button class="button" type="button" data-edit-employer-job="${job.id}">${job.expired ? "Edit to renew" : "Edit"}</button> ${job.isActive ? `<button class="button" type="button" data-close-employer-job="${job.id}">Close</button>` : job.requiresPostingPurchase ? '<a class="button button-dark" href="#dashboard/billing">Go to billing</a>' : `<button class="button button-dark" type="button" data-publish-employer-job="${job.id}">${job.moderationStatus === "approved" ? "Publish" : job.expired ? "Renew & submit" : "Submit for review"}</button>`}</td>` : ""}</tr>`).join("")}</tbody></table></div>${result.total > result.limit ? `<div class="employer-form-actions"><span>Page ${result.page} of ${Math.ceil(result.total / result.limit)} · ${result.total} jobs</span><button class="button" type="button" data-employer-jobs-page="${result.page - 1}"${result.page <= 1 ? " disabled" : ""}>← Previous</button><button class="button" type="button" data-employer-jobs-page="${result.page + 1}"${result.page * result.limit >= result.total ? " disabled" : ""}>Next →</button></div>` : ""}` : `<div class="empty-state"><h2>No job listings yet</h2><p>${pendingEmployer ? "Job creation will be available after administrator approval." : canManageJobs ? "Create your first draft above. You stay in control of when it goes live." : "No job listings are available to review yet."}</p></div>`}
          </section>`;
          if (canManageJobs) {
            const jobHistoryPanel = document.createElement("section");
            jobHistoryPanel.className = "workspace-panel";
            jobHistoryPanel.id = "employer-job-history";
            jobHistoryPanel.hidden = true;
            profileContent.append(jobHistoryPanel);
            profileContent
              .querySelectorAll("[data-edit-employer-job]")
              .forEach((editButton) => {
                const historyButton = document.createElement("button");
                historyButton.className = "button";
                historyButton.type = "button";
                historyButton.textContent = "History";
                historyButton.dataset.employerJobHistory =
                  editButton.dataset.editEmployerJob;
                editButton.before(historyButton);
              });
            const form = profileContent.querySelector("#employer-job-form");
            form.dataset.jobs = JSON.stringify(result.items);
            const assistanceButton = form.querySelector(
              "#employer-local-job-assistance",
            );
            const assistanceResult = form.querySelector(
              "#employer-job-assistance-result",
            );
            let latestAssistance = null;
            assistanceButton.addEventListener("click", async () => {
              assistanceButton.disabled = true;
              const draftSignature = assistanceInputSignature();
              latestAssistance = null;
              assistanceResult.classList.remove("error");
              assistanceResult.hidden = false;
              assistanceResult.textContent = "Reviewing the draft locally…";
              try {
                const readNumber = (name) => {
                  const raw = form.querySelector(`[name="${name}"]`).value;
                  return raw === "" ? undefined : Number(raw);
                };
                const response = await employerRequest(
                  "/api/employer/jobs/assistance",
                  {
                    method: "POST",
                    body: JSON.stringify({
                      title: form.querySelector('[name="title"]').value,
                      description: form.querySelector('[name="description"]').value,
                      skills: form
                        .querySelector('[name="skills"]')
                        .value.split(",")
                        .map((value) => value.trim())
                        .filter(Boolean),
                      preferredSkills: form
                        .querySelector('[name="preferredSkills"]')
                        .value.split(",")
                        .map((value) => value.trim())
                        .filter(Boolean),
                      salaryMin: readNumber("salaryMin"),
                      salaryMax: readNumber("salaryMax"),
                    }),
                  },
                );
                const assistance = await readAuthResponse(response);
                if (assistanceInputSignature() !== draftSignature) {
                  assistanceResult.textContent =
                    "The job draft changed while the review was running. Review it again before inserting suggestions.";
                  return;
                }
                latestAssistance = assistance;
                assistanceResult.classList.remove("error");
                const questionDrafts = latestAssistance.interviewQuestions;
                const questionText = questionDrafts
                  .map(({ question }) => question)
                  .join("\n");
                assistanceResult.innerHTML = `<p>${escapeHtml(latestAssistance.notice)}</p><h3>Description checklist</h3>${latestAssistance.suggestions.length ? `<ul>${latestAssistance.suggestions.map((suggestion) => `<li>${escapeHtml(suggestion.message)}</li>`).join("")}</ul>` : "<p>No checklist gaps detected. Review the content for accuracy and clarity.</p>"}<div class="employer-form-actions"><button class="button button-light" type="button" data-local-assistance-insert="outline">Append outline to description</button></div><section><h3>Interview question drafts</h3><p>Questions are grouped by job criteria and include a consistent review rubric. Edit before use; they are not application screening questions.</p><ul>${questionDrafts.map(({ criterion, question, rubric }) => `<li><strong>${escapeHtml(criterion)}:</strong> ${escapeHtml(question)}<br><small>${escapeHtml(rubric)}</small></li>`).join("")}</ul><label class="profile-field full">Editable question list<textarea name="interviewQuestionDrafts" maxlength="3000" rows="6">${escapeHtml(questionText)}</textarea></label><button class="button button-light" type="button" data-select-interview-questions>Select questions to copy</button><span data-interview-question-status role="status" aria-live="polite"></span></section>`;
              } catch (error) {
                assistanceResult.textContent = `Local assistance failed: ${displayAuthError(error)}`;
                assistanceResult.classList.add("error");
              } finally {
                assistanceButton.disabled = false;
              }
            });
            function assistanceInputSignature() {
              return JSON.stringify({
                title: form.querySelector('[name="title"]').value,
                description: form.querySelector('[name="description"]').value,
                skills: form
                  .querySelector('[name="skills"]')
                  .value.split(",")
                  .map((value) => value.trim())
                  .filter(Boolean),
                preferredSkills: form
                  .querySelector('[name="preferredSkills"]')
                  .value.split(",")
                  .map((value) => value.trim())
                  .filter(Boolean),
                salaryMin: form.querySelector('[name="salaryMin"]').value,
                salaryMax: form.querySelector('[name="salaryMax"]').value,
              });
            }
            form.addEventListener("input", (event) => {
              if (
                !(event.target instanceof Element) ||
                !event.target.matches(
                  '[name="title"], [name="description"], [name="skills"], [name="preferredSkills"], [name="salaryMin"], [name="salaryMax"]',
                )
              )
                return;
              latestAssistance = null;
              assistanceResult.classList.remove("error");
              if (!assistanceResult.hidden) {
                assistanceResult.textContent =
                  "Job details changed. Review this draft again before inserting suggestions.";
              }
            });
            form.addEventListener("reset", () => {
              latestAssistance = null;
              assistanceResult.textContent = "";
              assistanceResult.hidden = true;
              assistanceResult.classList.remove("error");
            });
            assistanceResult.addEventListener("click", (event) => {
              if (!(event.target instanceof Element)) return;
              const selectQuestions = event.target.closest(
                "[data-select-interview-questions]",
              );
              if (selectQuestions) {
                const questions = assistanceResult.querySelector(
                  '[name="interviewQuestionDrafts"]',
                );
                const status = assistanceResult.querySelector(
                  "[data-interview-question-status]",
                );
                questions.select();
                status.textContent =
                  "Questions selected. Copy them into an interview guide, not applicant screening questions.";
                return;
              }
              const action = event.target.closest("[data-local-assistance-insert]");
              if (!action || !latestAssistance) return;
              const value = latestAssistance.descriptionOutline;
              const field = form.querySelector('[name="description"]');
              const combined = [field.value.trim(), value]
                .filter(Boolean)
                .join("\n\n");
              if (combined.length > field.maxLength) {
                assistanceResult.insertAdjacentHTML(
                  "beforeend",
                  '<p class="workspace-notice error" role="alert">There is not enough remaining space in this field. Shorten it before adding the draft.</p>',
                );
                return;
              }
              field.value = combined;
              field.dispatchEvent(new Event("input", { bubbles: true }));
              field.focus();
            });
          }
          if (canMatchCandidates) {
            const matchForm = profileContent.querySelector(
              "#employer-job-match-form",
            );
            const matchResults = profileContent.querySelector(
              "#employer-job-match-results",
            );
            let matchRequest = 0;
            const matchPageSize = 20;
            async function loadCandidateMatches(page) {
              const requestId = ++matchRequest;
              const submit = matchForm.querySelector('[type="submit"]');
              const jobId = matchForm.elements.jobId.value;
              if (!jobId) {
                matchResults.textContent = "Select a current published job first.";
                return;
              }
              submit.disabled = true;
              matchResults.textContent = "Finding shared-profile matches…";
              try {
                const response = await employerRequest(
                  `/api/employer/jobs/${encodeURIComponent(jobId)}/candidate-matches?page=${page}&limit=${matchPageSize}`,
                );
                const matches = await readAuthResponse(response);
                if (requestId !== matchRequest) return;
                const matchTotal = Number(matches.total) || 0;
                const currentPage = Number(matches.page) || page;
                const totalPages = Math.ceil(matchTotal / matchPageSize);
                matchResults.innerHTML = `<p>${escapeHtml(matches.notice)}</p>${matches.items.length ? `<div class="workspace-action-list">${matches.items.map((candidate) => {
                  const skillGap = candidate.skillGap || {};
                  const requiredMissing = Array.isArray(skillGap.missingSkills)
                    ? skillGap.missingSkills
                    : [];
                  const preferredMissing = Array.isArray(skillGap.missingPreferredSkills)
                    ? skillGap.missingPreferredSkills
                    : [];
                  const review = candidate.humanReview;
                  const reviewDate = review?.updatedAt
                    ? new Date(review.updatedAt).toLocaleDateString()
                    : "";
                  return `<article class="workspace-action"><div><strong>${escapeHtml(candidate.displayName)}</strong>${candidate.headline ? `<br><small>${escapeHtml(candidate.headline)}</small>` : ""}<br><small>${escapeHtml(candidate.location || "Location not provided")}</small><p>${escapeHtml((candidate.relevanceFactors || []).join(" · "))}</p>${skillGap.requiredSkills?.length ? `<small>Required skills matched: ${(skillGap.matchedSkills || []).length}/${skillGap.requiredSkills.length}${requiredMissing.length ? ` · Not listed on profile: ${requiredMissing.slice(0, 3).join(", ")}` : ""}</small>` : "<small>No required skills are listed on this job.</small>"}${skillGap.preferredSkills?.length ? `<br><small>Preferred skills matched: ${(skillGap.matchedPreferredSkills || []).length}/${skillGap.preferredSkills.length}${preferredMissing.length ? ` · Not listed on profile: ${preferredMissing.slice(0, 3).join(", ")}` : ""}</small>` : ""}<form class="candidate-match-review-form employer-form" data-review-job="${escapeHtml(jobId)}" data-review-candidate="${escapeHtml(candidate.candidateId)}" data-review-saved="${review ? "true" : "false"}"><strong>Human review</strong><small>Advisory record only; this does not change application status or automatically reject anyone.</small><label>Review outcome<select name="decision" required><option value="reviewed"${review?.decision === "reviewed" ? " selected" : ""}>Reviewed — continue normal evaluation</option><option value="follow_up"${review?.decision === "follow_up" ? " selected" : ""}>Follow up</option><option value="not_relevant"${review?.decision === "not_relevant" ? " selected" : ""}>Not relevant to this role</option></select></label><label>Job-related reason<textarea name="reason" minlength="2" maxlength="500" required>${escapeHtml(review?.reason || "")}</textarea></label><div class="employer-form-actions"><button class="button button-light" type="submit">${review ? "Update review" : "Save review"}</button><span role="status" aria-live="polite">${review ? `Saved${reviewDate ? ` ${escapeHtml(reviewDate)}` : ""}. You can edit this review.` : ""}</span></div></form></div></article>`;
                }).join("")}</div>` : '<p class="workspace-notice">No recruiter-visible profiles matched these listed factors. Candidates may not have shared their profiles or completed these fields.</p>'}${totalPages > 1 ? `<div class="employer-form-actions"><span>Page ${currentPage} of ${totalPages} · ${matchTotal} profile matches</span><button class="button" type="button" data-match-page="${currentPage - 1}"${currentPage <= 1 ? " disabled" : ""}>← Previous</button><button class="button" type="button" data-match-page="${currentPage + 1}"${currentPage >= totalPages ? " disabled" : ""}>Next →</button></div>` : matchTotal ? `<p>${matchTotal} profile match(es)</p>` : ""}`;
              } catch (error) {
                if (requestId !== matchRequest) return;
                matchResults.innerHTML = `<p class="workspace-notice error" role="alert">Candidate matches could not be loaded: ${escapeHtml(displayAuthError(error))}</p><p>Check your connection and try again.</p>`;
              } finally {
                if (requestId === matchRequest) submit.disabled = false;
              }
            }
            matchForm.addEventListener("submit", (event) => {
              event.preventDefault();
              event.stopPropagation();
              loadCandidateMatches(1);
            });
            matchResults.addEventListener("submit", async (event) => {
              const form = event.target;
              if (
                !(form instanceof HTMLFormElement) ||
                !form.matches(".candidate-match-review-form")
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              if (!form.reportValidity()) return;
              const button = form.querySelector('[type="submit"]');
              const status = form.querySelector('[role="status"]');
              button.disabled = true;
              status.classList.remove("error");
              status.textContent = "Saving human review…";
              form.querySelectorAll("select, textarea").forEach((field) => {
                field.disabled = true;
              });
              try {
                const response = await employerRequest(
                  `/api/employer/jobs/${encodeURIComponent(form.dataset.reviewJob)}/candidate-match-reviews`,
                  {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      candidateUserId: Number(form.dataset.reviewCandidate),
                      decision: form.elements.decision.value,
                      reason: form.elements.reason.value,
                    }),
                  },
                );
                const result = await readAuthResponse(response);
                if (!form.isConnected) return;
                status.textContent = result.message;
                form.dataset.reviewSaved = "true";
                button.textContent = "Update review";
              } catch (error) {
                if (!form.isConnected) return;
                status.textContent = `Human review could not be saved: ${displayAuthError(error)}`;
                status.classList.add("error");
              } finally {
                if (form.isConnected) {
                  button.disabled = false;
                  form.querySelectorAll("select, textarea").forEach((field) => {
                    field.disabled = false;
                  });
                }
              }
            });
            const markReviewEdited = (event) => {
              const target = event.target;
              if (!(target instanceof Element)) return;
              const form = target.closest(".candidate-match-review-form");
              if (!form) return;
              const status = form.querySelector('[role="status"]');
              status.classList.remove("error");
              if (form.dataset.reviewSaved === "true") {
                status.textContent =
                  "Unsaved changes. Save to update the human review.";
              } else {
                status.textContent = "";
              }
            };
            matchResults.addEventListener("input", markReviewEdited);
            matchResults.addEventListener("change", markReviewEdited);
            matchResults.addEventListener("click", (event) => {
              if (!(event.target instanceof Element)) return;
              const button = event.target.closest("[data-match-page]");
              if (button && !button.disabled)
                loadCandidateMatches(Number(button.dataset.matchPage));
            });
            matchForm.elements.jobId.addEventListener("change", () => {
              matchRequest += 1;
              matchForm.querySelector('[type="submit"]').disabled = false;
              matchResults.textContent = "";
            });
          }
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error" role="alert">${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-employer-interviews>Try again</button></div>`;
        }
      }

      async function loadEmployerTeam() {
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading company team…</div>';
        try {
          const [teamResponse, companyResponse, billingResponse] =
            await Promise.all([
              employerRequest("/api/employer/team"),
              employerRequest("/api/employer/company"),
              employerRequest("/api/employer/billing"),
            ]);
          const [team, company, billing] = await Promise.all([
            readAuthResponse(teamResponse),
            readAuthResponse(companyResponse),
            readAuthResponse(billingResponse),
          ]);
          const token = new URLSearchParams(
            currentRouteHash.split("?")[1] || "",
          ).get("invite");
          const role = company.role;
          profileContent.innerHTML = `${workspaceHeading("People", "Team & access", "Invite employer teammates and assign least-privilege company roles.")}
          ${token ? `<div class="workspace-notice">You have a company invitation. <button class="button button-dark" type="button" data-accept-team-invite="${escapeHtml(token)}">Accept invitation</button></div>` : ""}
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Invite a teammate</h2><p>New teammates can register from the invitation link; employer access begins after email verification and administrator approval. Invitations expire after 30 days. ${billing.current.planKey} includes ${billing.plans.find((plan) => plan.key === billing.current.planKey)?.seats || 1} seat(s).</p></div></div>
            ${["owner", "admin"].includes(role) ? `<form id="employer-team-invite-form" class="employer-form"><label>Work email<input name="email" type="email" maxlength="254" required></label><label>Company role<select name="role"><option value="recruiter">Recruiter — manage jobs and candidates</option><option value="hiring_manager">Hiring manager — review candidates</option><option value="billing">Billing — manage subscription</option><option value="admin">Admin — manage company and team</option></select></label><div class="employer-form-actions full"><button class="button button-dark" type="submit">Send invitation</button><span id="team-invite-status" role="status"></span></div></form>` : '<p class="workspace-notice">Only company owners and admins can invite or change team access.</p>'}
          </section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Members</h2><p>${team.filter((member) => member.status === "active").length} active · ${team.filter((member) => member.status === "invited").length} invited</p></div></div>
            ${team.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Access</th></tr></thead><tbody>${team.map((member) => `<tr><td>${escapeHtml(member.displayName || member.email)}<br><small>${escapeHtml(member.email)}</small></td><td>${escapeHtml(member.role.replace(/_/g, " "))}</td><td><span class="employer-pill">${escapeHtml(member.status)}</span></td><td>${role === "owner" || role === "admin" ? (member.role === "owner" ? "Owner" : member.status === "invited" || member.status === "expired" ? `<button class="button" type="button" data-resend-team-invite="${member.id}">Resend invitation</button> <button class="button button-light" type="button" data-revoke-team-invite="${member.id}">Revoke</button>` : member.status === "active" ? `<select class="team-member-role" data-team-member="${member.id}"><option value="recruiter"${member.role === "recruiter" ? " selected" : ""}>Recruiter</option><option value="hiring_manager"${member.role === "hiring_manager" ? " selected" : ""}>Hiring manager</option><option value="billing"${member.role === "billing" ? " selected" : ""}>Billing</option><option value="admin"${member.role === "admin" ? " selected" : ""}>Admin</option><option value="removed">Remove access</option></select>` : "Removed") : "View only"}${role === "owner" && member.status === "active" && member.role !== "owner" ? ` <button class="button" type="button" data-transfer-team-ownership="${member.id}">Transfer ownership</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : '<div class="empty-state"><p>No team members yet.</p></div>'}
          </section>`;
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error">${escapeHtml(displayAuthError(error))}</div>`;
        }
      }

      async function loadEmployerInterviews(page = 1) {
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading interviews…</div>';
        let interviews = [];
        try {
          const response = await employerRequest(
            `/api/employer/interviews?page=${page}&limit=25`,
          );
          const result = await readAuthResponse(response);
          interviews = Array.isArray(result.items) ? result.items : [];
          const members = await readAuthResponse(
            await employerRequest("/api/employer/team"),
          );
          const interviewers = members.filter(
            (member) =>
              member.status === "active" &&
              member.userId &&
              ["owner", "admin", "recruiter", "hiring_manager"].includes(
                member.role,
              ),
          );
          profileContent.innerHTML = `${workspaceHeading("Hiring calendar", "Interview history", "Times are shown in India Standard Time. Scheduled interviews can be rescheduled or cancelled; completed records remain available for feedback and reporting.")}
          <section class="workspace-panel">${interviews.length ? `<div class="workspace-action-list">${interviews.map((item) => {
            const isScheduled = item.status === "scheduled";
            const durationLabel = `${item.durationMinutes} minutes`;
            const controls = isScheduled
              ? `<details><summary>Reschedule / edit panel</summary><form class="employer-interview-reschedule-form employer-inline-form" data-interview-id="${item.id}"><label>Round name<input name="roundName" maxlength="80" value="${escapeHtml(item.roundName || "Interview")}" required></label><label>Round number<input name="roundNumber" type="number" min="1" max="20" value="${item.roundNumber || 1}" required></label><label>New time<input name="startsAt" type="datetime-local" required></label><label>Duration<select name="durationMinutes">${[15, 30, 45, 60, 90, 120, 180, 240, 480].map((duration) => `<option value="${duration}"${Number(item.durationMinutes) === duration ? " selected" : ""}>${duration} minutes</option>`).join("")}</select></label><label>Lead interviewer<select name="interviewerUserId">${interviewers.map((member) => `<option value="${member.userId}"${String(member.userId) === String(item.interviewerUserId) ? " selected" : ""}>${escapeHtml(member.displayName || member.email)}</option>`).join("")}</select></label><label>Panel participants<select name="participantUserIds" multiple size="4">${interviewers.map((member) => `<option value="${member.userId}"${item.participants?.some((participant) => String(participant.userId) === String(member.userId)) ? " selected" : ""}>${escapeHtml(member.displayName || member.email)}</option>`).join("")}</select></label><label>Meeting link<input name="meetingUrl" type="url" maxlength="1000" value="${escapeHtml(item.meetingUrl || "")}"></label><label>Location<input name="location" maxlength="500" value="${escapeHtml(item.location || "")}"></label><button class="button" type="submit">Save changes</button></form></details><button class="button button-dark" type="button" data-complete-interview="${item.id}"${new Date(item.startsAt).getTime() + item.durationMinutes * 60_000 > Date.now() ? " disabled" : ""}>Mark complete</button><button class="button" type="button" data-cancel-interview="${item.id}">Cancel</button>`
              : item.status === "completed"
                ? '<span class="employer-pill">Completed</span>'
                : `<span class="employer-pill">${escapeHtml(item.status.replaceAll("_", " "))}</span>`;
            return `<article class="workspace-action"><span><strong>${escapeHtml(item.candidateName)}</strong><br><small>${escapeHtml(item.jobTitle)} · ${escapeHtml(item.roundName || "Interview")} · Round ${item.roundNumber || 1} · ${escapeHtml(new Date(item.startsAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} IST · ${durationLabel}</small><br><small>Lead interviewer: ${escapeHtml(item.interviewerName || "Not assigned")} · Candidate: ${escapeHtml((item.candidateResponse || "pending").replace(/_/g, " "))}</small>${item.participants?.length ? `<br><small>Panel: ${item.participants.map((participant) => escapeHtml(participant.displayName)).join(", ")}</small>` : ""}${item.meetingUrl ? `<br><a class="text-link" href="${escapeHtml(item.meetingUrl)}" target="_blank" rel="noopener noreferrer">Meeting link</a>` : ""}${item.location ? `<br>${escapeHtml(item.location)}` : ""}</span><span>${controls}</span></article>`;
          }).join("")}</div>${result.total > result.limit ? `<div class="employer-form-actions"><button class="button" type="button" data-employer-interviews-page="${result.page - 1}"${result.page <= 1 ? " disabled" : ""}>← Previous</button><span>Page ${result.page} of ${Math.ceil(result.total / result.limit)}</span><button class="button" type="button" data-employer-interviews-page="${result.page + 1}"${result.page * result.limit >= result.total ? " disabled" : ""}>Next →</button></div>` : ""}` : '<div class="empty-state"><h2>No interviews</h2><p>Schedule an interview from an applicant’s profile to see it here.</p></div>'}</section>`;
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error">${escapeHtml(displayAuthError(error))}</div>`;
        }
        for (const button of profileContent.querySelectorAll(
          "[data-complete-interview]",
        )) {
          const interview = interviews.find(
            (item) =>
              String(item.id) === String(button.dataset.completeInterview),
          );
          if (
            interview &&
            new Date(interview.startsAt).getTime() +
              interview.durationMinutes * 60_000 >
              Date.now()
          ) {
            button.disabled = true;
            button.title =
              "An interview can be completed after its scheduled end.";
          }
        }
        const interviewsHeading = profileContent.querySelector("h1");
        if (interviewsHeading?.textContent === "Upcoming interviews")
          interviewsHeading.textContent = "Scheduled interviews";
        const emptyInterviewsHeading =
          profileContent.querySelector(".empty-state h2");
        if (emptyInterviewsHeading?.textContent === "No upcoming interviews")
          emptyInterviewsHeading.textContent = "No scheduled interviews";
      }

      async function loadEmployerHiringReports(filters = state.employerHiringFilters) {
          const today = new Date();
          const defaultTo = today.toISOString().slice(0, 10);
          const defaultFrom = new Date(today.getTime() - 29 * 86_400_000)
            .toISOString()
            .slice(0, 10);
          state.employerHiringFilters = {
            from: filters?.from || defaultFrom,
            to: filters?.to || defaultTo,
            jobId: filters?.jobId || "",
          };
          filters = state.employerHiringFilters;
          profileContent.innerHTML =
            '<div class="workspace-panel" role="status">Loading hiring reports…</div>';
          try {
            const params = new URLSearchParams({ from: filters.from, to: filters.to });
            if (filters.jobId) params.set("jobId", filters.jobId);
            const [reportResponse, jobsResponse] = await Promise.all([
              employerRequest(`/api/employer/reports/hiring?${params}`),
              employerRequest("/api/employer/jobs?limit=100"),
            ]);
            const [report, jobResult] = await Promise.all([
              readAuthResponse(reportResponse),
              readAuthResponse(jobsResponse),
            ]);
            state.employerHiringReport = report;
            profileContent.innerHTML = `${workspaceHeading("Recruiter reporting", "Hiring performance", "Review funnel progression, time-to-hire, interviewer responses and recruiter workload. All metrics use the selected application-created date range.")}<section class="workspace-panel"><form id="employer-hiring-report-filters" class="workspace-filter"><label>From<input type="date" name="from" value="${escapeHtml(filters.from)}" required></label><label>To<input type="date" name="to" value="${escapeHtml(filters.to)}" required></label><label>Job<select name="jobId"><option value="">All company jobs</option>${jobResult.items.map((job) => `<option value="${job.id}"${String(filters.jobId) === String(job.id) ? " selected" : ""}>${escapeHtml(job.title)}</option>`).join("")}</select></label><button class="button button-dark" type="submit">Update report</button><button class="button" type="button" data-download-hiring-report>Download CSV</button></form>            <p>${report.conversion.applicants} applicant(s) · generated ${escapeHtml(new Date(report.generatedAt).toLocaleString())}. Funnel and source metrics use application-created dates; time-to-hire is calculated only among applications with a recorded hire event.</p><div class="workspace-stats"><article class="workspace-stat"><span class="workspace-stat-label">Reached interview</span><strong class="workspace-stat-value">${report.conversion.interviewRate}%</strong><span class="workspace-stat-note">${report.conversion.reachedInterview} applicant(s)</span></article><article class="workspace-stat"><span class="workspace-stat-label">Hiring rate</span><strong class="workspace-stat-value">${report.conversion.hireRate}%</strong><span class="workspace-stat-note">${report.conversion.hired} recorded hire(s)</span></article><article class="workspace-stat"><span class="workspace-stat-label">Average time to hire</span><strong class="workspace-stat-value">${report.timeToHire.averageDays == null ? "—" : `${report.timeToHire.averageDays} days`}</strong><span class="workspace-stat-note">Median: ${report.timeToHire.medianDays == null ? "—" : `${report.timeToHire.medianDays} days`}</span></article></div></section><section class="workspace-panel"><h2>Funnel stages</h2>${report.funnel.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Stage</th><th>Applicants reaching stage</th><th>Share of applicants</th></tr></thead><tbody>${report.funnel.map((item) => `<tr><td>${escapeHtml(applicationStatusLabel(item.status))}</td><td>${item.count}</td><td>${item.percentOfApplicants}%</td></tr>`).join("")}</tbody></table></div>` : '<p>No application activity in this range.</p>'}</section><section class="workspace-panel"><h2>Recruiter workload</h2>${report.recruiterWorkload.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Recruiter</th><th>Assigned</th><th>Open</th><th>Hired</th></tr></thead><tbody>${report.recruiterWorkload.map((item) => `<tr><td>${escapeHtml(item.recruiter)}</td><td>${item.assignedCount}</td><td>${item.openCount}</td><td>${item.hiredCount}</td></tr>`).join("")}</tbody></table></div>` : '<p>No recruiter assignments in this range.</p>'}</section><section class="workspace-panel"><h2>Interview outcomes</h2>${report.interviewOutcomes.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Interview status</th><th>Candidate response</th><th>Count</th></tr></thead><tbody>${report.interviewOutcomes.map((item) => `<tr><td>${escapeHtml(item.status)}</td><td>${escapeHtml(item.candidateResponse.replace(/_/g, " "))}</td><td>${item.count}</td></tr>`).join("")}</tbody></table></div>` : '<p>No interviews in this range.</p>'}</section>`;
            const sourcePerformancePanel = report.sourcePerformance.length
              ? `<section class="workspace-panel"><h2>Applicant source performance</h2><p class="workspace-muted">Top 100 source, medium and campaign combinations. Missing tracking is grouped as unknown.</p><div class="table-wrap"><table class="employer-table"><thead><tr><th>Source</th><th>Medium</th><th>Campaign</th><th>Applicants</th><th>Interview rate</th><th>Hires</th><th>Hire rate</th><th>Average days to hire</th></tr></thead><tbody>${report.sourcePerformance.map((item) => `<tr><td>${escapeHtml(item.source)}</td><td>${escapeHtml(item.medium)}</td><td>${escapeHtml(item.campaign)}</td><td>${item.applicants}</td><td>${item.interviewRate}%</td><td>${item.hires}</td><td>${item.hireRate}%</td><td>${item.averageDaysToHire == null ? "—" : item.averageDaysToHire}</td></tr>`).join("")}</tbody></table></div></section>`
              : '<section class="workspace-panel"><h2>Applicant source performance</h2><p>No application activity in this range.</p></section>';
            profileContent.insertAdjacentHTML(
              "beforeend",
              sourcePerformancePanel,
            );
            if (report.sourceCoverage) {
              profileContent.insertAdjacentHTML(
                "beforeend",
                `<section class="workspace-panel"><h2>Attribution coverage</h2><p>${report.sourceCoverage.trackedApplicants} tracked applicant(s) · ${report.sourceCoverage.unknownApplicants} unknown-source applicant(s).</p></section>`,
              );
            }
            if (report.evaluatorFeedback) {
              profileContent.insertAdjacentHTML(
                "beforeend",
                `<section class="workspace-panel"><h2>Evaluator feedback</h2><p>${report.evaluatorFeedback.completedEvaluations} evaluation(s) across ${report.evaluatorFeedback.interviewsWithFeedback} interview(s).</p><p>Average scores: Skills ${report.evaluatorFeedback.averageSkills ?? "—"} · Experience ${report.evaluatorFeedback.averageExperience ?? "—"} · Communication ${report.evaluatorFeedback.averageCommunication ?? "—"} · Role fit ${report.evaluatorFeedback.averageRoleFit ?? "—"}</p><p>Recommendations: Strong yes ${report.evaluatorFeedback.recommendations.strongYes} · Yes ${report.evaluatorFeedback.recommendations.yes} · Maybe ${report.evaluatorFeedback.recommendations.maybe} · No ${report.evaluatorFeedback.recommendations.no}</p></section>`,
              );
            }
          } catch (error) {
            profileContent.innerHTML = `<div class="workspace-notice error" role="alert">Hiring report could not be loaded: ${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-hiring-report>Try again</button></div>`;
            profileContent
              .querySelector("[data-retry-hiring-report]")
              ?.addEventListener("click", () => loadEmployerHiringReports(filters));
          }
      }

      async function loadEmployerCandidates(
        query = state.employerCandidateQuery,
        page = state.employerCandidatePage,
      ) {
          state.employerCandidateQuery = query;
          state.employerCandidatePage = page;
          const params = new URLSearchParams({
            q: query,
            page: String(page),
            limit: "20",
          });
          profileContent.innerHTML = `${workspaceHeading("Employer workspace", "Discover candidates", "Search profiles candidates have explicitly made discoverable to approved recruiters.")}<section class="workspace-panel"><form id="employer-candidate-search" class="results-searchbar" role="search"><input name="query" type="search" maxlength="500" placeholder='Boolean search: Python AND ("data engineer" OR analyst)' aria-label="Boolean candidate search" value="${escapeHtml(query)}"><input name="name" type="text" maxlength="100" placeholder="Name this search to save it" aria-label="Saved search name"><label><input name="shareWithTeam" type="checkbox"> Share saved search with my company team</label><button class="button button-dark" type="submit" value="search">Search candidates</button><button class="button" type="submit" value="save">Save search</button><button class="button" type="submit" value="update" hidden>Update saved search</button><button class="button" type="button" data-cancel-candidate-search-edit hidden>Cancel edit</button></form><p class="workspace-muted">Use AND, OR, NOT and parentheses. Phrase matching uses double quotes. Adjacent terms are combined with AND. Resume text is searchable only when a candidate has enabled recruiter resume access.</p><div id="employer-saved-searches"><p class="workspace-muted">Loading saved searches…</p></div><div id="employer-candidate-results"><div class="workspace-notice">Loading discoverable profiles…</div></div></section>`;
          let savedSearchError = null;
          try {
            const [response, savedSearches] = await Promise.all([
              employerRequest(`/api/employer/candidates?${params}`),
              employerRequest("/api/employer/candidate-searches")
                .then(readAuthResponse)
                .catch((error) => {
                  savedSearchError = error;
                  return null;
                }),
            ]);
            const result = await readAuthResponse(response);
            const savedSearchContainer = profileContent.querySelector(
              "#employer-saved-searches",
            );
            savedSearchContainer.innerHTML = savedSearchError
              ? `<p class="workspace-notice error" role="alert">Saved searches are unavailable: ${escapeHtml(displayAuthError(savedSearchError))}</p>`
              : Array.isArray(savedSearches) && savedSearches.length
                ? `<div class="workspace-action-list">${savedSearches.filter((search) => search.viewType !== "applicant").map((search) => `<article class="workspace-action"><span><strong>${escapeHtml(search.name)}</strong> ${search.isShared ? '<span class="employer-pill">Team</span>' : ""}<br><small>${escapeHtml(search.query)}</small></span><span><button class="button" type="button" data-run-candidate-search="${escapeHtml(search.query)}">Run</button> ${search.userId === authState.user?.id ? `<button class="button" type="button" data-edit-candidate-search="${search.id}" data-name="${escapeHtml(search.name)}" data-query="${escapeHtml(search.query)}" data-shared="${search.isShared ? "true" : "false"}">Edit</button> <button class="button" type="button" data-delete-candidate-search="${search.id}">Delete</button>` : ""}</span></article>`).join("")}</div>`
                : '<p class="workspace-muted">No saved searches yet.</p>';
            const items = Array.isArray(result.items) ? result.items : [];
            const pageCount = Math.max(
              1,
              Math.ceil(result.total / result.limit),
            );
            const results = profileContent.querySelector(
              "#employer-candidate-results",
            );
            const searchNotice = result.searchIndexFallback
              ? '<p class="workspace-muted" role="status">Search index unavailable or stale; results are checked against the primary candidate database.</p>'
              : "";
            results.innerHTML = items.length
              ? `${searchNotice}<p class="workspace-muted">Monthly resume unlocks: ${result.resumeCredits.used}/${result.resumeCredits.monthlyLimit} used · ${result.resumeCredits.remaining} remaining. Each candidate unlock uses one credit per month and is audited.</p><div class="workspace-action-list">${items.map((candidate) => `<article class="workspace-action"><span><strong>${escapeHtml(candidate.displayName)}</strong>${candidate.profileBoosted ? ' <span class="employer-pill">Profile boost</span>' : ""}${candidate.headline ? `<br><small>${escapeHtml(candidate.headline)}</small>` : ""}<br><small>${escapeHtml(candidate.location || "Location not provided")}</small><p>${escapeHtml(candidate.summary || "")}</p><small>${escapeHtml((candidate.skills || []).join(" · "))}</small>${candidate.certifications?.length ? `<p>${escapeHtml(candidate.certifications.map((certification) => certification.name).join(" · "))}</p>` : ""}<details><summary>Report this profile</summary><form class="employer-inline-form" data-report-target="user" data-report-id="${escapeHtml(candidate.candidateId)}"><label>Reason<select name="reason" required><option value="misleading">Misleading information</option><option value="spam">Spam or abuse</option><option value="discriminatory">Discriminatory conduct</option><option value="inaccurate">Inaccurate profile</option><option value="other">Other concern</option></select></label><label>Additional details <span>(optional)</span><textarea name="details" maxlength="2000" rows="2"></textarea></label><p role="status" aria-live="polite"></p><button class="button" type="submit">Send report</button></form></details></span><span>${candidate.email ? `<a href="mailto:${escapeHtml(candidate.email)}">${escapeHtml(candidate.email)}</a>${candidate.phone ? `<br>${escapeHtml(candidate.phone)}` : ""}` : "Contact not enabled"}<br>${candidate.resumeAccessAvailable ? (candidate.resumeAlreadyUnlocked || result.resumeCredits.remaining > 0 ? `<button class="button" type="button" data-unlock-candidate-resume="${candidate.candidateId}">${candidate.resumeAlreadyUnlocked ? "Open shared resume" : "Unlock resume"}</button>` : "Monthly resume credits used") : candidate.resumeScanStatus && candidate.resumeScanStatus !== "clean" ? candidate.resumeScanStatus === "infected" ? "Resume unavailable after security scan" : "Resume scan pending" : "Resume not shared"}</span></article>`).join("")}</div>${pageCount > 1 ? `<div class="employer-form-actions"><button class="button" type="button" data-candidate-directory-page="${page - 1}"${page <= 1 ? " disabled" : ""}>← Previous</button><span>Page ${page} of ${pageCount} · ${result.total} profiles</span><button class="button" type="button" data-candidate-directory-page="${page + 1}"${page >= pageCount ? " disabled" : ""}>Next →</button></div>` : ""}`
              : '<div class="empty-state"><h2>No discoverable candidates found</h2><p>Only candidates who opt in to recruiter visibility appear here. Try a broader search.</p></div>';
          } catch (error) {
            const results = profileContent.querySelector(
              "#employer-candidate-results",
            );
            if (results)
              results.innerHTML = `<div class="workspace-notice error" role="alert">Candidate directory unavailable: ${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-candidate-directory>Try again</button></div>`;
              results
                .querySelector("[data-retry-candidate-directory]")
                ?.addEventListener("click", () =>
                  loadEmployerCandidates(query, page),
                );
          }
      }

      async function loadEmployerNotifications() {
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading notifications…</div>';
        try {
          const response = await authenticatedFetch(
            "/api/employer/notifications",
          );
          const result = await readAuthResponse(response);
          profileContent.innerHTML = `${workspaceHeading("Activity", "Notifications", "Hiring updates and company activity in one place.")}
          <section class="workspace-panel">${result.items.length ? result.items.map((item) => `<article class="employer-notification${item.readAt ? "" : " unread"}"><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message)}</p><time>${escapeHtml(new Date(item.createdAt).toLocaleString())}</time></div>${item.readAt ? "" : `<button class="button" type="button" data-read-notification="${item.id}">Mark read</button>`}</article>`).join("") : '<div class="empty-state"><h2>You’re all caught up</h2><p>New applications, interviews, and company updates will appear here.</p></div>'}</section>`;
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error">${escapeHtml(displayAuthError(error))}</div>`;
        }
      }

      async function loadCandidateNotifications(
        page = state.candidateNotificationsPage,
      ) {
        state.candidateNotificationsPage = page;
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading notifications…</div>';
        try {
          const result = await readAuthResponse(
            await authenticatedFetch(
              `/api/candidate/notifications?page=${page}`,
            ),
          );
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Number.isSafeInteger(result.page) ||
            !Number.isSafeInteger(result.limit) ||
            result.limit < 1 ||
            !Number.isSafeInteger(result.maxPage) ||
            !Number.isSafeInteger(result.unreadCount) ||
            result.unreadCount < 0
          ) {
            throw new Error(
              "The notifications service returned an unexpected response.",
            );
          }
          page = result.page;
          state.candidateNotificationsPage = page;
          const pageCount = result.maxPage;
          profileContent.innerHTML = `${workspaceHeading("Activity", "Notifications", "Review application status updates, messages, offers, and interview invitations.")}<section class="workspace-panel">
          <div class="workspace-panel-head"><div><h2>${result.unreadCount} unread</h2><p>Unread notifications stay available until you mark them read.</p></div>${result.unreadCount ? '<button class="button button-light" type="button" data-candidate-mark-all-read>Mark all as read</button>' : ""}</div>
          ${
            result.items.length
              ? `${result.items
                  .map((item) => {
                    const link =
                      typeof item.link === "string" &&
                      item.link.startsWith("/#dashboard/")
                        ? `<a class="text-link" href="${escapeHtml(item.link)}">Open related page →</a>`
                        : "";
                    return `<article class="employer-notification${item.readAt ? "" : " unread"}"><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message)}</p><time>${escapeHtml(new Date(item.createdAt).toLocaleString())}</time>${link ? `<p>${link}</p>` : ""}</div>${item.readAt ? "" : `<button class="button" type="button" data-candidate-read-notification="${item.id}">Mark read</button>`}</article>`;
                  })
                  .join(
                    "",
                  )}${pageCount > 1 ? `<div class="pagination"><button class="button" type="button" data-candidate-notifications-page="${page - 1}"${page <= 1 ? " disabled" : ""}>Previous</button><span>Page ${page} of ${pageCount} · ${result.total} notifications</span><button class="button" type="button" data-candidate-notifications-page="${page + 1}"${page >= pageCount ? " disabled" : ""}>Next</button></div>` : ""}`
              : '<div class="empty-state"><h2>No notifications yet</h2><p>Interview invitations and hiring updates will appear here.</p></div>'
          }
        </section>`;
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error" role="alert">${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-candidate-notifications>Try again</button></div>`;
        }
      }

      async function loadWorkspaceReports() {
        profileContent.innerHTML =
          '<div class="workspace-panel" role="status">Loading your reports…</div>';
        try {
          const response = await authenticatedFetch("/api/reports/mine");
          const reports = await readAuthResponse(response);
          if (!Array.isArray(reports)) {
            throw new Error(
              "The reports service returned an unexpected response.",
            );
          }
          profileContent.innerHTML = `${workspaceHeading("Trust & safety", "My reports", "Check the status and any update shared by the moderation team.")}<section class="workspace-panel"><div class="workspace-action-list">${
            reports.length
              ? reports
                  .map(
                    (report) =>
                      `<article class="workspace-action"><span><strong>${escapeHtml(report.targetType[0].toUpperCase() + report.targetType.slice(1))} report · ${escapeHtml(report.status.replace(/_/g, " "))}</strong><br><small>Submitted ${escapeHtml(new Date(report.createdAt).toLocaleString())}</small>${report.reporterMessage ? `<p>${escapeHtml(report.reporterMessage)}</p>` : '<p class="workspace-muted">No moderator update yet.</p>'}</span><span>Updated ${escapeHtml(new Date(report.updatedAt).toLocaleString())}</span></article>`,
                  )
                  .join("")
              : '<div class="empty-state"><h2>No reports submitted</h2><p>Reports you submit about jobs, companies, or candidate profiles will appear here.</p><a class="button button-dark" href="#search">Browse published jobs</a></div>'
          }</div></section>`;
        } catch (error) {
          profileContent.innerHTML = `${workspaceHeading("Trust & safety", "My reports", "Check the status and any update shared by the moderation team.")}<div class="workspace-notice error" role="alert">${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-workspace-reports>Retry loading reports</button></div>`;
          profileContent
            .querySelector("[data-retry-workspace-reports]")
            .addEventListener("click", () => void loadWorkspaceReports());
        }
      }

      async function loadEmployerBilling(page = 1) {
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading plans and usage…</div>';
        try {
          const [
            billingResponse,
            dashboardResponse,
            commercialCatalogResponse,
            commercialOrdersResponse,
            commercialRequestsResponse,
            employerJobsResponse,
          ] = await Promise.all([
            employerRequest(`/api/employer/billing?page=${page}`),
            employerRequest("/api/employer/dashboard"),
            employerRequest("/api/employer/commercial/products"),
            employerRequest(
              `/api/employer/commercial/orders?page=${page}`,
            ),
            employerRequest("/api/employer/commercial/requests"),
            employerRequest("/api/employer/jobs?limit=100"),
          ]);
          const [
            billing,
            dashboard,
            commercialCatalog,
            commercialOrdersPayload,
            commercialRequests,
            employerJobs,
          ] = await Promise.all([
            readAuthResponse(billingResponse),
            readAuthResponse(dashboardResponse),
            readAuthResponse(commercialCatalogResponse),
            readAuthResponse(commercialOrdersResponse),
            readAuthResponse(commercialRequestsResponse),
            readAuthResponse(employerJobsResponse),
          ]);
          if (
            !Array.isArray(commercialCatalog.products) ||
            (!Array.isArray(commercialOrdersPayload.items) &&
              !Array.isArray(commercialOrdersPayload)) ||
            !Array.isArray(commercialRequests) ||
            !Array.isArray(employerJobs.items)
          )
            throw new Error("The commercial services returned an unexpected response.");
          const commercialProducts = commercialCatalog.products;
          const commercialOrders = Array.isArray(commercialOrdersPayload.items)
            ? commercialOrdersPayload.items
            : commercialOrdersPayload;
          const jobPostingProduct = commercialProducts.find((product) => product.key === "job-posting");
          const featuredProducts = commercialProducts.filter((product) => product.key.startsWith("featured-"));
          const approvedUnpublishedJobs = employerJobs.items.filter((job) => job.moderationStatus === "approved" && !job.isActive && !job.paidPostingOrderId);
          const activeEmployerJobs = employerJobs.items.filter((job) => job.isActive);
          const quotaReached = dashboard.limits.planJobsUsed >= dashboard.limits.activeJobs;
          profileContent.innerHTML = `${workspaceHeading("Plans & billing", "Choose the right hiring capacity", "Transparent limits for open jobs and company seats. Paid plans are billed monthly in INR through Razorpay.")}
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Current plan: ${escapeHtml(billing.current.planKey)}</h2><p>Status: ${escapeHtml(billing.current.status.replace(/_/g, " "))}${billing.current.currentPeriodEnd ? ` · Renews/ends ${escapeHtml(new Date(billing.current.currentPeriodEnd).toLocaleDateString())}` : ""}</p></div>${billing.current.canManage && billing.current.planKey !== "free" && billing.current.status !== "free" ? '<button class="button" type="button" data-cancel-subscription>Cancel at renewal</button>' : ""}</div>
            ${billing.current.pendingPlanKey ? `<p class="workspace-notice">Checkout for the ${escapeHtml(billing.current.pendingPlanKey)} plan is pending. Complete that checkout before starting another plan.</p>` : ""}
            ${billing.current.status === "cancel_pending" ? '<p class="workspace-notice">Cancellation is scheduled at the end of the current billing period. Your paid entitlements remain available until then.</p>' : ""}
            <p>Plan-funded job slots: ${dashboard.limits.planJobsUsed}/${dashboard.limits.activeJobs}; ${dashboard.metrics.paidPostingJobs} paid posting add-on(s) active. Team seats: ${dashboard.limits.seatsUsed}/${dashboard.limits.seats}. Subscription checkout is ${billing.checkoutReady ? "connected to Razorpay" : "not configured on this deployment"}.</p>
            ${dashboard.limits.seatsOverLimit ? `<p class="workspace-notice">Your workspace has ${dashboard.limits.seatsOverLimit} seat(s) over the current plan limit. Existing members remain active; <a href="#dashboard/team">manage team members</a> before inviting more people.</p>` : ""}
            <p class="workspace-notice">If a subscription ends or its paid grace period expires, excess active jobs are closed automatically and are not republished after an upgrade. Review and close roles before cancelling or downgrading.</p>
            <p class="workspace-muted">Resume unlock credits reset at the start of each calendar month (Asia/Kolkata time) and do not roll over; this is separate from your subscription renewal date.</p>
          </section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>One-time hiring options</h2><p>Optional purchases are billed once in INR and do not renew. Promotion prices are per day; select dates before checkout.</p></div></div>
            ${!commercialCatalog.checkoutReady ? '<div class="workspace-notice">One-time checkout is unavailable until Razorpay credentials and the commercial payment webhook are configured.</div>' : ""}
            ${jobPostingProduct ? `<div class="workspace-panel"><h3>One-time job posting · ${formatter.format(jobPostingProduct.amountInr)} INR</h3><p>Use this only when your recurring plan has no open-job capacity. The job must first pass moderation; payment is captured before it goes live. A full refund revokes this posting entitlement and unpublishes the job.</p>${!approvedUnpublishedJobs.length ? '<p class="workspace-muted">No approved jobs are waiting for a paid posting slot.</p>' : `<label>Approved job<select id="commercial-job-posting-job">${approvedUnpublishedJobs.map((job) => `<option value="${job.id}">${escapeHtml(job.title)}</option>`).join("")}</select></label><button class="button button-dark" type="button" data-buy-commercial-job${!billing.current.canManage || !commercialCatalog.checkoutReady || !quotaReached ? " disabled" : ""}>Purchase one posting</button>${!quotaReached ? '<p class="workspace-muted">Your current plan has a free active-job slot; publish the approved job without an extra charge.</p>' : ""}`}</div>` : ""}
            ${featuredProducts.length ? `<form id="commercial-featured-form" class="employer-form"><h3>Promote a published job</h3><label>Job<select name="jobId" required>${activeEmployerJobs.map((job) => `<option value="${job.id}">${escapeHtml(job.title)}</option>`).join("")}</select></label><label>Placement<select name="placementType" required>${featuredProducts.map((product) => `<option value="${escapeHtml(product.key.replace("featured-", "").replace("-day", ""))}" data-price="${product.amountInr}">${escapeHtml(product.name)} · ${formatter.format(product.amountInr)} INR/day</option>`).join("")}</select></label><label>Starts<input name="startsAt" type="datetime-local" required></label><label>Ends<input name="endsAt" type="datetime-local" required></label><p class="workspace-muted">Select a future window of 1–30 days. The checkout total is calculated from the configured daily price. Closing the job, shortening its deadline past a placement, or receiving a full refund cancels the affected promotion; no automatic refund is issued for job-side cancellations.</p><p id="commercial-featured-price" role="status" aria-live="polite">Choose a placement and date window to estimate the charge.</p><button class="button button-dark" type="submit"${!activeEmployerJobs.length || !billing.current.canManage || !commercialCatalog.checkoutReady ? " disabled" : ""}>Continue to secure checkout</button><span id="commercial-featured-status" role="status" aria-live="polite"></span></form>` : ""}
            ${!jobPostingProduct && !featuredProducts.length ? '<p class="workspace-muted">No one-time employer products are currently enabled.</p>' : ""}
          </section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Employer branding, agency, hiring and enterprise services</h2><p>Request a reviewed quote. These requests do not charge your account; accepting a quote records approval and our team will arrange delivery and payment terms.</p></div></div>
            <form id="employer-commercial-request-form" class="employer-form"><label>Service<select name="requestType" required><option value="employer_branding">Employer branding campaign</option><option value="agency_plan">Recruitment agency plan</option><option value="managed_hiring">Managed screening / hiring support</option><option value="enterprise_integration">Enterprise integrations (ATS / SSO / API)</option></select></label><label>Request title<input name="title" minlength="3" maxlength="160" required></label><label class="full">Requirements and expected scope<textarea name="details" minlength="20" maxlength="4000" required placeholder="Describe the outcomes, expected volume, timeline, locations and any integrations needed. Do not include candidate personal data or credentials."></textarea></label><div class="employer-form-actions full"><button class="button button-dark" type="submit">Request a quote</button><span id="commercial-request-status" role="status" aria-live="polite"></span></div></form>
            ${commercialRequests.length ? `<h3>Your commercial requests</h3><div class="workspace-action-list">${commercialRequests.map((request) => `<article class="workspace-action"><span><strong>${escapeHtml(request.title)} · ${escapeHtml(request.requestType.replaceAll("_", " "))}</strong><br><small>${escapeHtml(request.createdAt ? new Date(request.createdAt).toLocaleDateString() : "")} · ${escapeHtml(request.status.replaceAll("_", " "))}${request.quotedAmountInr == null ? "" : ` · Quote ${formatter.format(request.quotedAmountInr)} INR`}${request.quoteExpiresAt ? ` · Expires ${escapeHtml(new Date(request.quoteExpiresAt).toLocaleDateString())}` : ""}</small>${request.customerNote ? `<p>${escapeHtml(request.customerNote)}</p>` : ""}</span><span>${request.status === "quoted" ? `<button class="button button-dark" type="button" data-respond-commercial-request="${request.id}" data-commercial-request-status="accepted">Accept quote</button>` : ""}${["submitted","reviewing","quoted"].includes(request.status) ? `<button class="button" type="button" data-respond-commercial-request="${request.id}" data-commercial-request-status="cancelled">Cancel request</button>` : ""}</span></article>`).join("")}</div>` : '<p class="workspace-muted">No commercial service requests yet.</p>'}
          </section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>One-time order history</h2><p>Captured payments and fulfillment state; an action-required status means support must review the purchase.</p></div></div>${commercialOrders.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Purchased</th><th>Item</th><th>Amount</th><th>Payment</th><th>Fulfillment</th><th>Invoice</th></tr></thead><tbody>${commercialOrders.map((order) => `<tr><td>${escapeHtml(order.createdAt ? new Date(order.createdAt).toLocaleDateString() : "")}</td><td>${escapeHtml(order.productName)}${order.startsAt ? `<br><small>${escapeHtml(new Date(order.startsAt).toLocaleString())} – ${escapeHtml(new Date(order.endsAt).toLocaleString())}</small>` : ""}</td><td>${formatter.format(order.amountInr)} ${escapeHtml(order.currency)}</td><td>${escapeHtml(order.paymentStatus)}${order.refundState === "fully_refunded" ? '<br><small>Fully refunded; entitlement revoked</small>' : order.refundState === "partially_refunded" ? `<br><small>Partially refunded · ${formatter.format(order.refundedInr)} INR</small>` : ""}</td><td>${order.status === "fulfilling" ? "processing fulfillment" : escapeHtml(order.status.replaceAll("_", " "))}${order.fulfillmentNote ? `<br><small>${escapeHtml(order.fulfillmentNote)}</small>` : ""}</td><td>${order.invoiceAvailable ? `<button class="button" type="button" data-view-commercial-invoice="${order.id}">View invoice</button>` : "Not available"}</td></tr>`).join("")}</tbody></table></div>${commercialOrdersPayload.maxPage > 1 ? `<div class="employer-form-actions"><button class="button" type="button" data-commercial-orders-page="${commercialOrdersPayload.page - 1}"${commercialOrdersPayload.page <= 1 ? " disabled" : ""}>Previous</button><span>Page ${commercialOrdersPayload.page} of ${commercialOrdersPayload.maxPage}</span><button class="button" type="button" data-commercial-orders-page="${commercialOrdersPayload.page + 1}"${commercialOrdersPayload.page >= commercialOrdersPayload.maxPage ? " disabled" : ""}>Next</button></div>` : ""}` : '<div class="empty-state"><p>No one-time employer orders have been placed.</p></div>'}<p id="commercial-order-status" role="status" aria-live="polite"></p></section>
          <section class="employer-plan-grid">${billing.plans.map((plan) => `<article class="employer-plan${billing.current.planKey === plan.key ? " current" : ""}"><h3>${escapeHtml(plan.name)}</h3><strong>${plan.key === "free" ? "Free" : plan.amountInr == null ? "Price not set" : `₹${formatter.format(plan.amountInr)} / month`}</strong><p>For teams that need ${plan.activeJobs} active job(s) and ${plan.seats} seat(s).</p><ul><li>${plan.activeJobs} active published roles</li><li>${plan.seats} team seats</li><li>${plan.resumeCredits} resume unlock credits per month</li><li>Company hiring pipeline</li><li>Candidate notes, tags & interviews</li></ul>${plan.key === "free" ? '<span class="employer-pill">Included</span>' : billing.current.planKey === plan.key ? '<span class="employer-pill">Current plan</span>' : `<button class="button button-dark" type="button" data-start-subscription="${plan.key}"${billing.current.canManage && billing.checkoutReady && plan.razorpayPlanId && Number.isFinite(plan.amountInr) && plan.amountInr > 0 ? "" : " disabled"}>Choose ${escapeHtml(plan.name)}</button>`}</article>`).join("")}</section>
          ${!billing.current.canManage ? '<div class="workspace-notice">Only the company owner or billing role can change subscription settings.</div>' : ""}
          ${!billing.checkoutReady || billing.plans.some((plan) => plan.key !== "free" && !plan.razorpayPlanId) ? '<div class="workspace-notice">Configure Razorpay API credentials, matching monthly INR plan IDs and prices, seller invoice details in Razorpay, and a verified webhook secret before enabling live subscriptions. No payment credentials belong in frontend code.</div>' : ""}
          ${billing.current.canManage ? `<section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Billing details</h2><p>These details are saved with your company workspace for billing records.</p></div></div><form id="employer-billing-profile" class="employer-inline-form"><label>Legal / invoice name<input name="legalName" maxlength="180" minlength="2" value="${escapeHtml(billing.billingProfile.legalName || "")}"></label><label>Billing email<input name="email" type="email" maxlength="254" value="${escapeHtml(billing.billingProfile.email || "")}"></label><label>Tax ID / GSTIN<input name="taxId" maxlength="30" value="${escapeHtml(billing.billingProfile.taxId || "")}"></label><label>Billing address<textarea name="address" maxlength="4000">${escapeHtml(billing.billingProfile.address || "")}</textarea></label><button class="button button-dark" type="submit">Save billing details</button><span id="billing-profile-status" role="status" aria-live="polite"></span></form></section>
          <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Payment history</h2><p>Invoices are provided by Razorpay when available.</p></div></div>${billing.payments.length ? `<div class="table-wrap"><table class="employer-table"><thead><tr><th>Paid</th><th>Plan</th><th>Amount</th><th>Payment</th><th>Invoice</th></tr></thead><tbody>${billing.payments.map((payment) => `<tr><td>${escapeHtml(new Date(payment.paidAt).toLocaleDateString())}</td><td>${escapeHtml(payment.planKey || "Subscription")}</td><td>${escapeHtml(formatEmployerAmount(payment.amount, payment.currency))}${Number(payment.refundedPaise || 0) ? `<br><small>Refunded ${escapeHtml(formatEmployerAmount((Number(payment.refundedPaise) / 100).toFixed(2), payment.currency))}</small>` : ""}</td><td>${escapeHtml(payment.paymentReference || "—")}</td><td>${payment.invoiceId ? `<button class="button" type="button" data-view-invoice="${payment.id}">View invoice</button>` : "Not available"}</td></tr>`).join("")}</tbody></table></div>` : '<div class="empty-state"><p>No subscription payments recorded yet.</p></div>'}${billing.paymentHistory.total > billing.paymentHistory.limit ? `<div class="employer-form-actions"><button class="button" type="button" data-employer-billing-page="${billing.paymentHistory.page - 1}"${billing.paymentHistory.page <= 1 ? " disabled" : ""}>← Previous</button><span>Page ${billing.paymentHistory.page} of ${Math.ceil(billing.paymentHistory.total / billing.paymentHistory.limit)} · ${billing.paymentHistory.total} payments</span><button class="button" type="button" data-employer-billing-page="${billing.paymentHistory.page + 1}"${billing.paymentHistory.page * billing.paymentHistory.limit >= billing.paymentHistory.total ? " disabled" : ""}>Next →</button></div>` : ""}<p id="billing-invoice-status" role="status" aria-live="polite"></p></section>` : ""}`;
          if (billing.current.status === "cancel_pending")
            profileContent.querySelector("[data-cancel-subscription]")?.remove();
          if (billing.current.pendingPlanKey || billing.current.hasPaidSubscription) {
            const message = billing.current.pendingPlanKey
              ? "A checkout is already pending. Complete it or resume that same plan before choosing another."
              : "A paid subscription is attached. Cancel it and wait for provider confirmation before changing plans.";
            const notice = document.createElement("div");
            notice.className = "workspace-notice";
            notice.textContent = message;
            profileContent
              .querySelector(".employer-plan-grid")
              ?.before(notice);
            profileContent
              .querySelectorAll("[data-start-subscription]")
              .forEach((button) => {
                if (
                  billing.current.hasPaidSubscription ||
                  button.dataset.startSubscription !==
                    billing.current.pendingPlanKey
                ) {
                  button.disabled = true;
                  button.title = message;
                }
              });
          }
          const billingProfileForm = profileContent.querySelector("#employer-billing-profile");
          billingProfileForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!billingProfileForm.reportValidity()) return;
            const data = new FormData(billingProfileForm);
            const submit = billingProfileForm.querySelector('[type="submit"]');
            const status = profileContent.querySelector("#billing-profile-status");
            submit.disabled = true;
            status.textContent = "Saving…";
            try {
              await readAuthResponse(await employerRequest("/api/employer/billing/profile", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  legalName: String(data.get("legalName") || "").trim() || null,
                  email: String(data.get("email") || "").trim() || null,
                  taxId: String(data.get("taxId") || "").trim() || null,
                  address: String(data.get("address") || "").trim() || null,
                }),
              }));
              status.textContent = "Billing details saved.";
              status.className = "workspace-notice success";
            } catch (error) {
              status.textContent = `Billing details could not be saved: ${displayAuthError(error)}`;
              status.className = "workspace-notice error";
              submit.disabled = false;
            }
          });
          profileContent.querySelectorAll("[data-employer-billing-page]").forEach((button) => {
            button.addEventListener("click", () => void loadEmployerBilling(Number(button.dataset.employerBillingPage)));
          });
          profileContent.querySelectorAll("[data-view-invoice]").forEach((button) => {
            button.addEventListener("click", async () => {
              const status = profileContent.querySelector("#billing-invoice-status");
              button.disabled = true;
              status.textContent = "Loading invoice…";
              try {
                const response = await employerRequest(
                  `/api/employer/billing/invoices/${button.dataset.viewInvoice}`,
                );
                const invoice = await readAuthResponse(response);
                const invoiceUrl = new URL(invoice.invoiceUrl);
                if (invoiceUrl.protocol !== "https:")
                  throw new Error("The invoice link is not secure.");
                window.location.assign(invoiceUrl.href);
              } catch (error) {
                status.textContent = displayAuthError(error);
                status.className = "workspace-notice error";
                button.disabled = false;
              }
            });
          });
          const postingButton = profileContent.querySelector("[data-buy-commercial-job]");
          postingButton?.addEventListener("click", async () => {
            postingButton.disabled = true;
            try {
              const checkout = await readAuthResponse(
                await employerRequest("/api/employer/commercial/job-posting/checkout", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    jobId: Number(profileContent.querySelector("#commercial-job-posting-job").value),
                  }),
                }),
              );
              await startEmployerCommercialCheckout(checkout);
              postingButton.disabled = false;
            } catch (error) {
              showToast(`Posting checkout could not be started: ${displayAuthError(error)}`, "error");
              postingButton.disabled = false;
            }
          });
          const featuredForm = profileContent.querySelector("#commercial-featured-form");
          const updateFeaturedEstimate = () => {
            if (!featuredForm) return;
            const start = new Date(featuredForm.elements.startsAt.value);
            const end = new Date(featuredForm.elements.endsAt.value);
            const selected = featuredForm.elements.placementType.selectedOptions[0];
            const price = Number(selected?.dataset.price);
            const estimate = profileContent.querySelector("#commercial-featured-price");
            if (
              !featuredForm.elements.startsAt.value ||
              !featuredForm.elements.endsAt.value ||
              Number.isNaN(start.getTime()) ||
              Number.isNaN(end.getTime()) ||
              end <= start ||
              !Number.isFinite(price)
            ) {
              estimate.textContent = "Choose a valid future window to estimate the charge.";
              return;
            }
            const days = Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
            estimate.textContent = days > 30
              ? "Promotions are limited to 30 days."
              : `${days} day(s) · estimated total ${formatter.format(days * price)} INR.`;
          };
          featuredForm?.querySelectorAll('[name="startsAt"], [name="endsAt"], [name="placementType"]').forEach((input) => {
            input.addEventListener("change", updateFeaturedEstimate);
          });
          featuredForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!featuredForm.reportValidity()) return;
            const submit = featuredForm.querySelector('[type="submit"]');
            const status = profileContent.querySelector("#commercial-featured-status");
            submit.disabled = true;
            status.textContent = "Preparing secure checkout…";
            try {
              const checkout = await readAuthResponse(
                await employerRequest("/api/employer/commercial/featured/checkout", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    jobId: Number(featuredForm.elements.jobId.value),
                    placementType: featuredForm.elements.placementType.value,
                    startsAt: new Date(featuredForm.elements.startsAt.value).toISOString(),
                    endsAt: new Date(featuredForm.elements.endsAt.value).toISOString(),
                  }),
                }),
              );
              status.textContent = "";
              await startEmployerCommercialCheckout(checkout);
              submit.disabled = false;
            } catch (error) {
              status.textContent = displayAuthError(error);
              status.className = "workspace-notice error";
              submit.disabled = false;
            }
          });
          const commercialRequestForm = profileContent.querySelector("#employer-commercial-request-form");
          commercialRequestForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!commercialRequestForm.reportValidity()) return;
            const submit = commercialRequestForm.querySelector('[type="submit"]');
            const status = profileContent.querySelector("#commercial-request-status");
            submit.disabled = true;
            status.textContent = "Submitting request…";
            try {
              await readAuthResponse(
                await employerRequest("/api/employer/commercial/requests", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    requestType: commercialRequestForm.elements.requestType.value,
                    title: commercialRequestForm.elements.title.value.trim(),
                    details: commercialRequestForm.elements.details.value.trim(),
                  }),
                }),
              );
              await loadEmployerBilling();
              showToast("Your request was submitted for review.", "success");
            } catch (error) {
              status.textContent = displayAuthError(error);
              status.className = "workspace-notice error";
              submit.disabled = false;
            }
          });
          profileContent.querySelectorAll("[data-respond-commercial-request]").forEach((button) => {
            button.addEventListener("click", async () => {
              const decision = button.dataset.commercialRequestStatus;
              if (decision === "cancelled" && !window.confirm("Cancel this commercial request?"))
                return;
              button.disabled = true;
              try {
                const savedTag = await readAuthResponse(
                  await employerRequest(
                    `/api/employer/commercial/requests/${button.dataset.respondCommercialRequest}/respond`,
                    {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ status: decision }),
                    },
                  ),
                );
                await loadEmployerBilling();
                showToast(
                  decision === "accepted"
                    ? "Quote acceptance recorded. The team will confirm payment and delivery terms."
                    : "Commercial request cancelled.",
                  "success",
                );
              } catch (error) {
                showToast(displayAuthError(error), "error");
                button.disabled = false;
              }
            });
          });
          profileContent.querySelectorAll("[data-view-commercial-invoice]").forEach((button) => {
            button.addEventListener("click", async () => {
              const status = profileContent.querySelector("#commercial-order-status");
              button.disabled = true;
              status.textContent = "Loading invoice…";
              try {
                const invoice = await readAuthResponse(
                  await employerRequest(
                    `/api/employer/commercial/orders/${button.dataset.viewCommercialInvoice}/invoice`,
                  ),
                );
                const invoiceUrl = new URL(invoice.invoiceUrl);
                if (invoiceUrl.protocol !== "https:")
                  throw new Error("The invoice link is not secure.");
                window.location.assign(invoiceUrl.href);
              } catch (error) {
                status.textContent = displayAuthError(error);
                status.className = "workspace-notice error";
                button.disabled = false;
              }
            });
            profileContent
              .querySelectorAll("[data-commercial-orders-page]")
              .forEach((button) => {
                button.addEventListener("click", () =>
                  loadEmployerBilling(Number(button.dataset.commercialOrdersPage)),
                );
              });
          });
        } catch (error) {
          profileContent.innerHTML = `<div class="workspace-notice error">${escapeHtml(displayAuthError(error))}</div>`;
        }
      }

      function loadRazorpayCheckout() {
        if (window.Razorpay) return Promise.resolve();
        return new Promise((resolve, reject) => {
          const existing = document.querySelector(
            "script[data-razorpay-checkout]",
          );
          if (existing) {
            existing.addEventListener("load", resolve, { once: true });
            existing.addEventListener(
              "error",
              () => reject(new Error("Razorpay checkout could not be loaded.")),
              { once: true },
            );
            return;
          }
          const script = document.createElement("script");
          script.src = "https://checkout.razorpay.com/v1/checkout.js";
          script.dataset.razorpayCheckout = "true";
          script.onload = resolve;
          script.onerror = () =>
            reject(new Error("Razorpay checkout could not be loaded."));
          document.head.append(script);
        });
      }

      async function startEmployerCommercialCheckout(checkout) {
        await loadRazorpayCheckout();
        if (typeof window.Razorpay !== "function")
          throw new Error("Razorpay checkout is unavailable.");
        const payment = new window.Razorpay({
          key: checkout.keyId,
          order_id: checkout.orderId,
          name: "esllp",
          description: checkout.description,
          prefill: {
            name: authState.user?.displayName || "",
            email: authState.user?.email || "",
          },
          theme: { color: "#087f8c" },
          handler: async (result) => {
            try {
              const verified = await readAuthResponse(
                await employerRequest("/api/employer/commercial/verify", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    orderId: result.razorpay_order_id,
                    paymentId: result.razorpay_payment_id,
                    signature: result.razorpay_signature,
                  }),
                }),
              );
              showToast(
                verified.status === "completed"
                  ? "Payment verified and your purchase is active."
                  : "Payment was received. Support must review the fulfillment; check your order history.",
                verified.status === "completed" ? "success" : "error",
              );
              await loadEmployerBilling();
            } catch (error) {
              showToast(
                `Payment completed but verification failed: ${displayAuthError(error)}`,
                "error",
              );
              await loadEmployerBilling();
            }
          },
        });
        payment.on("payment.failed", (failure) => {
          showToast(
            failure.error?.description ||
              "Razorpay could not complete the payment.",
            "error",
          );
        });
        payment.open();
      }

      async function loadWorkspaceOverview() {
        const user = authState.user;
        if (!user) return;
        if (user.role === "employer") {
          await loadEmployerOverview();
          return;
        }

        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", `Welcome back, ${user.displayName}`, "A clear space to manage your search and take the next step when you are ready.")}
        <div class="workspace-welcome"><h2>Your next opportunity starts with a strong profile.</h2><p>Keep your professional details current, then explore published roles. Your profile and files remain private unless you enable and select sharing for an application.</p><a class="button button-lime" href="#dashboard/profile">Review my profile <span aria-hidden="true">→</span></a></div>
        <div class="workspace-stat-grid" id="candidate-dashboard-stats"><article class="workspace-stat" data-dashboard-stat="profile"><span class="workspace-stat-label">Profile completeness</span><strong class="workspace-stat-value">Loading</strong><span class="workspace-stat-note">Based on saved profile fields.</span></article><article class="workspace-stat" data-dashboard-stat="jobs"><span class="workspace-stat-label">Published jobs</span><strong class="workspace-stat-value">Loading</strong><span class="workspace-stat-note">Available to browse now.</span></article><article class="workspace-stat" data-dashboard-stat="applications"><span class="workspace-stat-label">Applications</span><strong class="workspace-stat-value">Loading</strong><span class="workspace-stat-note">Applications submitted from your account.</span></article><article class="workspace-stat" data-dashboard-stat="notifications"><span class="workspace-stat-label">Unread notifications</span><strong class="workspace-stat-value">Loading</strong><span class="workspace-stat-note">Messages and hiring updates that need your attention.</span></article></div>
        <section class="workspace-panel"><div class="workspace-panel-head"><div><h2>Next steps</h2><p>Actions available to your account today.</p></div></div><div class="workspace-action-list">
          <a class="workspace-action" id="candidate-onboarding-action" href="#dashboard/onboarding"><span>Continue setting up your candidate profile</span><span>Resume setup →</span></a>
          <a class="workspace-action" href="#dashboard/profile"><span>Complete or update your candidate profile</span><span>Open profile →</span></a>
          <a class="workspace-action" href="#dashboard/jobs"><span>Explore currently published roles</span><span>Find jobs →</span></a>
          <a class="workspace-action" href="#dashboard/saved"><span>Review jobs saved to your account</span><span>Saved jobs →</span></a>
          <a class="workspace-action" href="#dashboard/applications"><span>Track submitted applications</span><span>Applications →</span></a>
          <a class="workspace-action" href="#dashboard/interviews"><span>Check upcoming interviews</span><span>Interviews →</span></a>
          <a class="workspace-action" href="#dashboard/reports"><span>Check reports you have submitted</span><span>My reports →</span></a>
          <a class="workspace-action" href="#dashboard/recommendations"><span>Explore jobs matched to your profile</span><span>Recommendations →</span></a>
        </div></section>
        <section class="workspace-panel" id="candidate-recommended-preview"><div class="workspace-panel-head"><div><h2>Recommended jobs</h2><p>Personalized matches based on your saved profile and preferences.</p></div><a class="text-link" href="#dashboard/recommendations">See all →</a></div><div class="workspace-notice">Loading recommendations…</div></section>
        <section class="workspace-panel" id="candidate-premium-panel"><div class="workspace-panel-head"><div><h2>Optional career services</h2><p>Paid services are optional. Applying to jobs and using core candidate features stays free.</p></div></div><div class="workspace-notice">Loading services…</div></section>
        `;

        const stats = document.querySelector("#candidate-dashboard-stats");
        void renderCandidateRecommendations(
          document.querySelector("#candidate-recommended-preview"),
          3,
        );
        void loadCandidatePremiumPanel();
        const loaders = [
          {
            key: "profile",
            label: "profile completeness",
            load: async () => {
              const profile = await readAuthResponse(
                await authenticatedFetch("/api/candidate/profile"),
              );
              if (!profile || !Number.isSafeInteger(profile.onboardingStep))
                throw new Error("The profile service returned an unexpected response.");
              const onboardingAction = document.querySelector(
                "#candidate-onboarding-action",
              );
              if (onboardingAction)
                onboardingAction.hidden = profile.onboardingStep >= 5;
              return {
                value: `${profileCompleteness(profile)}%`,
                note: "Based on 11 core profile sections.",
              };
            },
          },
          {
            key: "jobs",
            label: "published jobs",
            load: async () => {
              const response = await fetch("/api/jobs");
              if (!response.ok)
                throw new Error(
                  `Published jobs could not be loaded (HTTP ${response.status}).`,
                );
              const jobs = await response.json();
              if (!jobs || !Number.isSafeInteger(jobs.total))
                throw new Error("The jobs service returned an unexpected response.");
              return {
                value: jobs.total,
                note: "Available in the job search right now.",
              };
            },
          },
          {
            key: "applications",
            label: "applications",
            load: async () => {
              const applications = await readAuthResponse(
                await authenticatedFetch("/api/candidate/applications"),
              );
              if (!applications || !Number.isSafeInteger(applications.total))
                throw new Error("The applications service returned an unexpected response.");
              return {
                value: applications.total,
                note: "Applications submitted from your account.",
              };
            },
          },
          {
            key: "notifications",
            label: "unread notifications",
            load: async () => {
              const notifications = await readAuthResponse(
                await authenticatedFetch("/api/candidate/notifications?limit=1"),
              );
              if (
                !notifications ||
                !Number.isSafeInteger(notifications.unreadCount) ||
                notifications.unreadCount < 0
              )
                throw new Error("The notifications service returned an unexpected response.");
              return {
                value: notifications.unreadCount,
                note: "Messages and hiring updates that need your attention.",
              };
            },
          },
        ];
        const loadStat = async (item) => {
          const card = stats.querySelector(
            `[data-dashboard-stat="${item.key}"]`,
          );
          const value = card.querySelector(".workspace-stat-value");
          const note = card.querySelector(".workspace-stat-note");
          try {
            const result = await item.load();
            value.textContent = result.value;
            note.textContent = result.note;
            note.classList.remove("error");
          } catch (error) {
            value.textContent = "Unavailable";
            note.replaceChildren(
              document.createTextNode(`${displayAuthError(error)} `),
            );
            const retry = document.createElement("button");
            retry.className = "button button-light";
            retry.type = "button";
            retry.textContent = "Try again";
            retry.setAttribute("aria-label", `Retry ${item.label}`);
            retry.addEventListener("click", () => void loadStat(item));
            note.append(retry);
            note.classList.add("error");
          }
        };
        await Promise.all(loaders.map((item) => loadStat(item)));
      }

      async function loadCandidatePremiumPanel(page = 1) {
        const panel = document.querySelector("#candidate-premium-panel");
        if (!panel) return;
        try {
          const response = await authenticatedFetch(
            `/api/candidate/premium?page=${page}`,
          );
          const summary = await readAuthResponse(response);
          const services = Array.isArray(summary.products)
            ? summary.products
            : [];
          const orders = Array.isArray(summary.orders) ? summary.orders : [];
          panel.innerHTML = `<div class="workspace-panel-head"><div><h2>Optional career services</h2><p>Paid services are optional. Applying to jobs and using core candidate features stays free.</p></div></div>
            ${summary.premiumBoostUntil && new Date(summary.premiumBoostUntil) > new Date() ? `<div class="workspace-notice">Your recruiter-visible profile is boosted until ${escapeHtml(new Date(summary.premiumBoostUntil).toLocaleDateString())}. Your profile visibility and contact settings still apply.</div>` : ""}
            ${services.some((service) => service.key === "profile-boost") && summary.profileVisibility !== "recruiters" ? '<div class="workspace-notice">A profile boost only affects recruiter discovery. Set Profile visibility to “Recruiters” in My profile before purchasing; a boost never changes your privacy settings.</div>' : ""}
            ${!summary.checkoutReady ? '<div class="workspace-notice">Online checkout is not configured yet. Contact support if you would like to request a service.</div>' : ""}
            ${summary.checkoutReady && services.length ? '<label class="workspace-coupon" for="candidate-premium-coupon">Coupon code (optional)<input id="candidate-premium-coupon" type="text" maxlength="40" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Enter code"></label>' : ""}
            ${services.length ? `<div class="workspace-action-list">${services.map((service) => `<article class="workspace-action"><span><strong>${escapeHtml(service.name)}</strong><br><small>${escapeHtml(service.description)}${service.key === "profile-boost" ? ` · ${service.fulfillmentDays} days` : ""}</small></span><span>${formatter.format(service.amountInr)} INR <button class="button button-dark" type="button" data-premium-buy="${escapeHtml(service.key)}"${summary.checkoutReady && (service.key !== "profile-boost" || summary.profileVisibility === "recruiters") ? "" : " disabled"}>Choose</button></span></article>`).join("")}</div>` : '<p class="workspace-notice">No services are currently available.</p>'}
            ${orders.length ? `<h3>My service requests</h3><div class="workspace-action-list">${orders.map((order) => `<div class="workspace-action"><span><strong>${escapeHtml(order.productName)}</strong><br><small>${escapeHtml(order.productDescription)}${order.fulfillmentDays ? ` · ${order.fulfillmentDays} days` : ""}</small><br><small>${escapeHtml(new Date(order.createdAt).toLocaleDateString())} · Payment: ${escapeHtml(order.paymentStatus)} · Service: ${escapeHtml(order.fulfillmentStatus.replaceAll("_", " "))}${order.fulfillmentNote ? ` · ${escapeHtml(order.fulfillmentNote)}` : ""}</small></span><span>${formatter.format(order.amountInr)} INR ${order.invoiceAvailable ? `<button class="button" type="button" data-view-premium-invoice="${order.id}">View invoice</button>` : ""}</span></div>`).join("")}</div><nav class="workspace-action-list" aria-label="Service order history"><span role="status">Showing ${(summary.ordersPage - 1) * summary.ordersLimit + 1}–${Math.min(summary.ordersPage * summary.ordersLimit, summary.ordersTotal)} of ${summary.ordersTotal} orders</span><span><button class="button" type="button" data-premium-orders-page="${summary.ordersPage - 1}"${summary.ordersPage <= 1 ? " disabled" : ""}>Newer orders</button><button class="button" type="button" data-premium-orders-page="${summary.ordersPage + 1}"${!summary.ordersHasMore ? " disabled" : ""}>Older orders</button></span></nav>${summary.ordersPageLimitReached ? '<p class="workspace-notice">Order history is limited to 20,000 entries here. Contact support for older records.</p>' : ""}<p id="candidate-invoice-status" role="status" aria-live="polite"></p>` : ""}`;
          panel.querySelectorAll("[data-premium-buy]").forEach((button) => {
            button.addEventListener("click", () => {
              button.disabled = true;
              const couponCode = panel.querySelector("#candidate-premium-coupon")?.value.trim();
              startCandidatePremiumCheckout(button.dataset.premiumBuy, couponCode)
                .catch((error) => showToast(displayAuthError(error)))
                .finally(() => {
                  button.disabled = false;
                });
            });
          });
          panel.querySelectorAll("[data-view-premium-invoice]").forEach((button) => {
            button.addEventListener("click", async () => {
              const status = panel.querySelector("#candidate-invoice-status");
              button.disabled = true;
              status.textContent = "Loading invoice…";
              try {
                const response = await authenticatedFetch(
                  `/api/candidate/premium/orders/${button.dataset.viewPremiumInvoice}/invoice`,
                );
                const invoice = await readAuthResponse(response);
                const invoiceUrl = new URL(invoice.invoiceUrl);
                if (invoiceUrl.protocol !== "https:")
                  throw new Error("The invoice link is not secure.");
                window.location.assign(invoiceUrl.href);
              } catch (error) {
                status.textContent = displayAuthError(error);
                status.className = "workspace-notice error";
                button.disabled = false;
              }
            });
          });
          panel.querySelectorAll("[data-premium-orders-page]").forEach((button) => {
            button.addEventListener("click", () => {
              if (!button.disabled)
                void loadCandidatePremiumPanel(
                  Number(button.dataset.premiumOrdersPage),
                );
            });
          });
        } catch (error) {
          panel.innerHTML = `<div class="workspace-panel-head"><div><h2>Optional career services</h2></div></div><div class="workspace-notice error">${escapeHtml(displayAuthError(error))}</div><button class="button button-light" type="button" data-candidate-premium-retry>Try again</button>`;
          panel.querySelector("[data-candidate-premium-retry]")?.addEventListener(
            "click",
            () => void loadCandidatePremiumPanel(page),
          );
        }
      }

      async function startCandidatePremiumCheckout(productKey, couponCode) {
        const response = await authenticatedFetch(
          "/api/candidate/premium/checkout",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ productKey, ...(couponCode ? { couponCode } : {}) }),
          },
        );
        const checkout = await readAuthResponse(response);
        await loadRazorpayCheckout();
        const payment = new window.Razorpay({
          key: checkout.keyId,
          order_id: checkout.orderId,
          amount: checkout.amount,
          currency: checkout.currency,
          name: checkout.name,
          description: checkout.description,
          prefill: checkout.prefill,
          theme: checkout.theme,
          handler: async (result) => {
            try {
              const verificationResponse = await authenticatedFetch(
                "/api/candidate/premium/verify",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    orderId: checkout.orderId,
                    paymentId: result.razorpay_payment_id,
                    signature: result.razorpay_signature,
                  }),
                },
              );
              await readAuthResponse(verificationResponse);
              showToast("Payment verified. Your service request is recorded.");
              await loadCandidatePremiumPanel();
            } catch (error) {
              showToast(
                `Payment may have completed, but verification failed: ${displayAuthError(error)}. Please contact support before paying again.`,
              );
            }
          },
        });
        payment.on("payment.failed", () => {
          showToast(
            "The payment did not complete. You have not been charged for this service.",
          );
        });
        payment.open();
      }

      async function renderCandidateRecommendations(container, limit = 20) {
        if (!container) return;
        try {
          const response = await authenticatedFetch(
            "/api/candidate/recommendations",
          );
          const result = await readAuthResponse(response);
          const items = Array.isArray(result.items)
            ? result.items.slice(0, limit)
            : [];
          const dismissedItems = Array.isArray(result.dismissedItems)
            ? result.dismissedItems
            : [];
          const searchSuggestions = Array.isArray(result.searchSuggestions)
            ? result.searchSuggestions
            : [];
          container.innerHTML = `<div class="workspace-panel-head"><div><h2>Recommended jobs</h2><p>Matches use your saved profile and preferences. Reasons are shown so you can judge relevance; these are not hiring decisions.</p></div>${limit < 20 ? '<a class="text-link" href="#dashboard/recommendations">See all →</a>' : ""}</div>${searchSuggestions.length ? `<div class="workspace-muted"><strong>Try a related search</strong><p>${searchSuggestions.map(({ label, query }) => `<a class="button button-light" href="#jobs" data-search="${escapeHtml(query)}">${escapeHtml(label)}</a>`).join(" ")}</p></div>` : ""}${items.length ? `<div class="workspace-action-list">${items.map(({ job, reasons, skillGap, feedbackHelpful }) => {
            const matchedSkills = Array.isArray(skillGap?.matchedSkills)
              ? skillGap.matchedSkills
              : [];
            const missingSkills = Array.isArray(skillGap?.missingSkills)
              ? skillGap.missingSkills
              : [];
            const matchedPreferredSkills = Array.isArray(
              skillGap?.matchedPreferredSkills,
            )
              ? skillGap.matchedPreferredSkills
              : [];
            const missingPreferredSkills = Array.isArray(
              skillGap?.missingPreferredSkills,
            )
              ? skillGap.missingPreferredSkills
              : [];
            const skillDetails = [];
            if (skillGap?.requiredSkills?.length) {
              skillDetails.push(
                `Required skills matched: ${matchedSkills.length}/${skillGap.requiredSkills.length}${missingSkills.length ? ` · Not listed in your profile: ${missingSkills.slice(0, 3).join(", ")}` : ""}.`,
              );
            }
            if (skillGap?.preferredSkills?.length) {
              skillDetails.push(
                `Preferred skills matched: ${matchedPreferredSkills.length}/${skillGap.preferredSkills.length}${missingPreferredSkills.length ? ` · Not listed in your profile: ${missingPreferredSkills.slice(0, 3).join(", ")}` : ""}.`,
              );
            }
            const skillDetail = skillDetails.length
              ? skillDetails.join(" ")
              : "The employer has not listed structured skills for this job.";
            return `<article class="workspace-action"><a href="#dashboard/job/${encodeURIComponent(job.id)}"><strong>${escapeHtml(job.title)}</strong></a><span><small>${escapeHtml(job.company)} · ${escapeHtml(job.location)} · ${escapeHtml(formatSalary(job))}</small><br><small>${escapeHtml((reasons || []).join(" · "))}</small><br><small>${escapeHtml(skillDetail)}</small><br><form class="recommendation-feedback" data-recommendation-job="${escapeHtml(job.id)}"><span>Is this recommendation relevant?</span> <button class="button button-light" type="button" data-recommendation-helpful="true" aria-pressed="${feedbackHelpful === true}">Yes</button> <button class="button button-light" type="button" data-recommendation-helpful="false" aria-pressed="${feedbackHelpful === false}">No</button> <span role="status" aria-live="polite">${feedbackHelpful === true ? "Saved: relevant. You can change this response." : feedbackHelpful === false ? "Saved: not relevant. You can change this response." : ""}</span></form></span></article>`;
          }).join("")}</div>` : `<p class="workspace-notice">${escapeHtml(result.message || "No recommendations are available.")}</p>`}${dismissedItems.length ? `<details class="workspace-muted"><summary>Hidden from recommendations (${dismissedItems.length})</summary><div class="workspace-action-list">${dismissedItems.map(({ job }) => `<article class="workspace-action"><span><strong>${escapeHtml(job.title)}</strong><br><small>${escapeHtml(job.company)} · ${escapeHtml(job.location)}</small></span><button class="button button-light" type="button" data-restore-recommendation="${escapeHtml(job.id)}">Show this job again</button></article>`).join("")}</div></details>` : ""}`;
          container
            .querySelectorAll("[data-recommendation-job]")
            .forEach((form) => {
              const status = form.querySelector('[role="status"]');
              form
                .querySelectorAll("[data-recommendation-helpful]")
                .forEach((button) => {
                  button.addEventListener("click", async () => {
                    form
                      .querySelectorAll("[data-recommendation-helpful]")
                      .forEach((item) => {
                        item.disabled = true;
                      });
                    status.textContent = "Sending feedback…";
                    try {
                      const helpful =
                        button.dataset.recommendationHelpful === "true";
                      const feedbackResponse = await authenticatedFetch(
                        "/api/candidate/recommendations/feedback",
                        {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            jobId: Number(form.dataset.recommendationJob),
                            helpful,
                          }),
                        },
                      );
                      const feedback = await readAuthResponse(feedbackResponse);
                      form
                        .querySelectorAll("[data-recommendation-helpful]")
                        .forEach((item) => {
                          item.setAttribute(
                            "aria-pressed",
                            String(
                              item.dataset.recommendationHelpful ===
                                String(helpful),
                            ),
                          );
                          item.disabled = false;
                        });
                      status.textContent = feedback.message;
                      if (!helpful) {
                        void renderCandidateRecommendations(container, limit);
                      }
                    } catch (error) {
                      status.textContent = `Feedback could not be saved: ${displayAuthError(error)}`;
                      form
                        .querySelectorAll("[data-recommendation-helpful]")
                        .forEach((item) => {
                          item.disabled = false;
                        });
                    }
                  });
                });
          container
                .querySelectorAll("[data-restore-recommendation]")
                .forEach((button) => {
                  button.addEventListener("click", async () => {
                  button.disabled = true;
                  try {
                    const feedbackResponse = await authenticatedFetch(
                      "/api/candidate/recommendations/feedback",
                      {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          jobId: Number(button.dataset.restoreRecommendation),
                          helpful: true,
                        }),
                      },
                    );
                    await readAuthResponse(feedbackResponse);
                    await renderCandidateRecommendations(container, limit);
                  } catch (error) {
                    button.disabled = false;
                    button.textContent = `Could not restore: ${displayAuthError(error)}`;
                  }
                  });
                });
            });
        } catch (error) {
          container.innerHTML = `<div class="workspace-notice error" role="alert">Recommendations could not be loaded: ${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-recommendations>Try again</button></div>`;
          container
            .querySelector("[data-retry-recommendations]")
            .addEventListener("click", () => {
              void renderCandidateRecommendations(container, limit);
            });
        }
      }

      async function loadCandidateRecommendations() {
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Recommended jobs", "Relevant published roles, ranked against the preferences in your profile.")}<section class="workspace-panel" id="candidate-recommendations"><div class="workspace-notice">Loading personalized recommendations…</div></section>`;
        await renderCandidateRecommendations(
          profileContent.querySelector("#candidate-recommendations"),
        );
      }

      async function loadCandidateInterviews(page = 1) {
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Your interviews", "Review interview times and meeting details shared by hiring teams.")}<section class="workspace-panel" id="candidate-interviews"><div class="workspace-notice">Loading interview schedule…</div></section>`;
        const container = profileContent.querySelector("#candidate-interviews");
        try {
          const params = new URLSearchParams({
            page: String(page),
            limit: "20",
          });
          const response = await authenticatedFetch(
            `/api/candidate/interviews?${params}`,
          );
          const result = await readAuthResponse(response);
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Number.isSafeInteger(result.page) ||
            !Number.isSafeInteger(result.limit) ||
            !Number.isSafeInteger(result.maxPage) ||
            result.limit < 1 ||
            result.items.some(
              (interview) =>
                !interview ||
                !Number.isSafeInteger(interview.id) ||
                !Number.isFinite(new Date(interview.startsAt).getTime()) ||
                !interview.job ||
                typeof interview.job.title !== "string" ||
                typeof interview.job.company !== "string",
            )
          ) {
            throw new Error(
              "The interview service returned an unexpected response.",
            );
          }
          page = result.page;
          const items = result.items;
          const timeZone =
            Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
          const renderInterview = (interview) => {
            const canRespond =
              interview.status === "scheduled" &&
              interview.candidateResponse === "pending" &&
              new Date(interview.startsAt) > new Date();
            const actions = interview.status === "cancelled"
              ? "Cancelled"
              : canRespond
                ? `<button class="button button-dark" type="button" data-candidate-interview-response="${interview.id}" data-response="accepted">Accept</button> <button class="button" type="button" data-candidate-interview-response="${interview.id}" data-response="declined">Decline</button> <button class="button" type="button" data-open-interview-reschedule aria-expanded="false">Request new time</button>`
                : `${escapeHtml((interview.candidateResponse || interview.status).replace(/_/g, " "))}${interview.candidateResponseNote ? `<br><small>Your note: ${escapeHtml(interview.candidateResponseNote)}</small>` : ""}`;
            const meetingLink =
              interview.meetingUrl && interview.status === "scheduled"
                ? `<br><a href="${escapeHtml(interview.meetingUrl)}" target="_blank" rel="noopener noreferrer">Join meeting →</a>`
                : "";
            const rescheduleForm = canRespond
              ? `<form class="candidate-interview-reschedule-form employer-inline-form" data-interview-id="${interview.id}" hidden><label>Suggested date<input name="date" type="date" required></label><label>Suggested time<input name="time" type="time" required></label><label>Time zone<input name="timeZone" type="text" maxlength="64" required value="${escapeHtml(timeZone)}"></label><label>Optional note<textarea name="note" maxlength="350"></textarea></label><p role="status" aria-live="polite"></p><button class="button button-dark" type="submit">Send new-time request</button> <button class="button button-light" type="button" data-cancel-interview-reschedule>Cancel</button></form>`
              : "";
            return `<article class="workspace-action"><span><strong>${escapeHtml(interview.job.title)}</strong><br><small>${escapeHtml(interview.job.company)} · ${escapeHtml(interview.roundName || "Interview")} · Round ${escapeHtml(interview.roundNumber || 1)}<br>${escapeHtml(new Date(interview.startsAt).toLocaleString(undefined, { timeZone }))} (${escapeHtml(timeZone)}) · ${interview.durationMinutes} minutes${interview.location ? ` · ${escapeHtml(interview.location)}` : ""}</small></span><span>${actions}${meetingLink}</span>${rescheduleForm}</article>`;
          };
          const upcoming = items.filter(
            (interview) =>
              interview.status === "scheduled" &&
              new Date(interview.startsAt) >= new Date(),
          );
          const history = items.filter((interview) => !upcoming.includes(interview));
          const pageCount = result.maxPage;
          container.innerHTML = result.total
            ? `${upcoming.length ? `<h2>Upcoming</h2><div class="workspace-action-list">${upcoming.map(renderInterview).join("")}</div>` : ""}${history.length ? `<h2>Past and other interviews</h2><div class="workspace-action-list">${history.map(renderInterview).join("")}</div>` : ""}${pageCount > 1 ? `<div class="pagination"><button class="button" type="button" data-candidate-interviews-page="${page - 1}"${page <= 1 ? " disabled" : ""}>Previous</button><span>Page ${page} of ${pageCount} · ${result.total} interviews</span><button class="button" type="button" data-candidate-interviews-page="${page + 1}"${page >= pageCount ? " disabled" : ""}>Next</button></div>` : ""}`
            : '<div class="empty-state"><h2>No interviews scheduled</h2><p>Interview invitations from hiring teams will appear here.</p><a class="button button-dark" href="#dashboard/applications">Track applications</a></div>';
        } catch (error) {
          container.innerHTML = `<div class="workspace-notice error" role="alert">Interview schedule could not be loaded: ${escapeHtml(displayAuthError(error))} <button class="button button-light" type="button" data-retry-candidate-interviews>Try again</button></div>`;
        }
      }

      async function loadWorkspaceJobs() {
        state.workspaceJobQuery = "";
        state.workspaceJobLocation = "";
        state.workspaceJobPage = 1;
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Find your next role", "Search published listings from hiring teams. Only live jobs returned by the server are shown.")}
        <section class="workspace-panel"><form id="workspace-job-search" class="results-searchbar" role="search">
          <input name="query" type="search" placeholder="Role, skill or company" aria-label="Role, skill or company">
          <input name="location" type="search" list="job-location-suggestions" placeholder="City or remote" aria-label="City or remote">
          <button class="button button-dark" type="submit">Search roles →</button>
        </form><p><a id="workspace-advanced-search-link" class="text-link" href="#search">Need more filters? Open advanced job search →</a></p><div id="workspace-job-results" aria-live="polite"><div class="empty-state"><p>Loading published jobs…</p></div></div></section>`;
        const searchForm = profileContent.querySelector("#workspace-job-search");
        const advancedSearchLink = profileContent.querySelector(
          "#workspace-advanced-search-link",
        );
        const updateAdvancedSearchLink = () => {
          const formData = new FormData(searchForm);
          const params = new URLSearchParams();
          for (const key of ["query", "location"]) {
            const value = String(formData.get(key) || "").trim();
            if (value) params.set(key, value);
          }
          const suffix = params.toString();
          advancedSearchLink.href = `#search${suffix ? `?${suffix}` : ""}`;
        };
        searchForm.addEventListener("input", updateAdvancedSearchLink);
        await fetchWorkspaceJobs("", "");
      }

      async function fetchWorkspaceJobs(query, locationValue, page = 1) {
        state.workspaceJobQuery = query;
        state.workspaceJobLocation = locationValue;
        state.workspaceJobPage = page;
        const results = document.querySelector("#workspace-job-results");
        if (!results) return;
        results.innerHTML =
          '<div class="empty-state"><p>Loading published jobs…</p></div>';
        const params = new URLSearchParams();
        if (query) params.set("q", query);
        if (locationValue) params.set("location", locationValue);
        params.set("page", String(page));
        params.set("limit", "20");
        try {
          const response = await fetch(
            `/api/jobs${params.size ? `?${params}` : ""}`,
          );
          if (!response.ok)
            throw new Error(`Job search returned HTTP ${response.status}.`);
          const result = await response.json();
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Number.isSafeInteger(result.maxPage)
          )
            throw new Error(
              "The jobs service returned an unexpected response.",
            );
          const jobs = result.items;
          const pageCount = result.maxPage;
          results.innerHTML = jobs.length
            ? `<div class="workspace-action-list">${jobs
                .map(
                  (job) =>
                    `<a class="workspace-action" href="#dashboard/job/${encodeURIComponent(job.id)}"><span><strong>${escapeHtml(job.title)}</strong><br><small>${escapeHtml(job.company)} · ${escapeHtml(job.location)}</small></span><span>${escapeHtml(formatSalary(job))} →</span></a>`,
                )
                .join(
                  "",
                )}</div>${pageCount > 1 ? `<div class="pagination"><button class="button" type="button" data-candidate-jobs-page="${page - 1}"${page <= 1 ? " disabled" : ""}>Previous</button><span>Page ${page} of ${pageCount} · ${result.total} roles</span><button class="button" type="button" data-candidate-jobs-page="${page + 1}"${page >= pageCount ? " disabled" : ""}>Next</button></div>` : ""}`
            : '<div class="empty-state"><h2>No published roles found</h2><p>Try a broader title or location. Sample listings are not mixed into real search results.</p></div>';
        } catch (error) {
          results.innerHTML = `<div class="empty-state"><h2>Job search unavailable</h2><p>${escapeHtml(displayAuthError(error))}</p><button class="button button-light" type="button" data-retry-workspace-jobs>Try again</button></div>`;
        }
      }

      async function refreshCandidateSavedJobs() {
        const response = await authenticatedFetch("/api/candidate/saved-jobs");
        const jobs = await readAuthResponse(response);
        if (
          !Array.isArray(jobs) ||
          jobs.some(
            (job) =>
              !job ||
              !Number.isSafeInteger(job.id) ||
              typeof job.title !== "string" ||
              typeof job.isActive !== "boolean",
          )
        ) {
          throw new Error(
            "The saved-jobs service returned an unexpected response.",
          );
        }
        state.serverSavedJobs = new Map(
          jobs.map((job) => [String(job.id), job]),
        );
        updateSavedJobButtons();
        return jobs;
      }

      async function syncLocalSavedJobs() {
        if (authState.user?.role !== "candidate") return;
        await refreshCandidateSavedJobs();
        const localIds = savedJobIdsFromStorage();
        const remainingIds = [];
        for (const id of localIds) {
          if (id.startsWith("preview-") || !/^\d+$/.test(id)) {
            remainingIds.push(id);
            continue;
          }
          if (state.serverSavedJobs.has(id)) continue;
          const response = await authenticatedFetch(
            `/api/candidate/saved-jobs/${encodeURIComponent(id)}`,
            {
              method: "POST",
            },
          );
          if (response.status === 404) {
            remainingIds.push(id);
            continue;
          }
          await readAuthResponse(response);
        }
        setLocalSavedJobIds(remainingIds);
        await refreshCandidateSavedJobs();
      }

      function savedJobIdsFromStorage() {
        try {
          const saved = JSON.parse(localStorage.getItem(savedJobsKey) || "[]");
          return Array.isArray(saved) ? [...new Set(saved.map(String))] : [];
        } catch (error) {
          showToast("Saved jobs could not be read from this browser.");
          return [];
        }
      }

      async function loadWorkspaceSavedJobs() {
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Saved jobs", "Revisit roles saved to your account from any device.")}
        <section class="workspace-panel"><div class="workspace-notice">Your published-job saves are linked to your account.</div>
          <div id="workspace-saved-jobs" class="results-list" aria-live="polite"></div></section>`;
        const results = document.querySelector("#workspace-saved-jobs");
        results.innerHTML =
          '<div class="empty-state"><p>Loading your saved jobs…</p></div>';
        try {
          const serverJobs = await refreshCandidateSavedJobs();
          const localIds = savedJobIdsFromStorage();
          const unsyncedIds = localIds.filter(
            (id) => !state.serverSavedJobs.has(id),
          );
          const staleLocalIds = unsyncedIds;
          const savedListings = serverJobs.map((job) => ({
            ...job,
            isPreview: false,
          }));
          const cards = savedListings.map((job) =>
            job.isActive === false
              ? `<article class="result-card"><div class="result-card-copy"><h2>Listing no longer available</h2><p class="result-company">${escapeHtml(job.title)} · This job is no longer published.</p></div>
              <div class="result-aside"><button class="button button-light" type="button" data-save-job="${escapeHtml(job.id)}" aria-label="Remove unavailable saved job">Remove</button></div></article>`
              : jobCardMarkup(job, true),
          );
          cards.push(
            ...staleLocalIds.map(
              (id) =>
                `<article class="result-card"><div class="result-card-copy"><h2>Listing no longer available</h2><p class="result-company">This older saved job could not be synced because it is no longer published.</p></div>
            <div class="result-aside"><button class="button button-light" type="button" data-save-job="${escapeHtml(id)}" aria-label="Remove unavailable saved job">Remove</button></div></article>`,
            ),
          );
          results.innerHTML = cards.length
            ? cards.join("")
            : '<div class="empty-state"><h2>No saved jobs yet</h2><p>Save a published role and it will be available here on any device when you sign in.</p><a class="button button-dark" href="#dashboard/jobs">Explore published jobs →</a></div>';
        } catch (error) {
          results.innerHTML = `<div class="empty-state"><h2>Saved jobs unavailable</h2><p>${escapeHtml(displayAuthError(error))}</p><button class="button button-light" type="button" data-retry-saved-jobs>Try again</button></div>`;
        }
      }

      async function loadWorkspaceSavedSearches() {
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Saved searches", "Run or edit your saved filters and choose which searches send matching-job emails. Email delivery also requires the master job-alert email setting in My profile.")}<section class="workspace-panel"><div id="saved-search-list"><div class="empty-state"><p>Loading your saved searches…</p></div></div></section>`;
        const list = profileContent.querySelector("#saved-search-list");
        try {
          const response = await authenticatedFetch(
            "/api/candidate/saved-searches",
          );
          const searches = await readAuthResponse(response);
          if (!Array.isArray(searches))
            throw new Error(
              "The saved-search service returned an unexpected response.",
            );
          if (
            searches.some(
              (search) =>
                !search ||
                !Number.isSafeInteger(search.id) ||
                typeof search.name !== "string" ||
                typeof search.query !== "string" ||
                typeof search.location !== "string" ||
                !search.filters ||
                typeof search.filters !== "object" ||
                typeof search.emailAlerts !== "boolean",
            )
          ) {
            throw new Error(
              "The saved-search service returned an unexpected response.",
            );
          }
          state.savedSearches = new Map(
            searches.map((search) => [String(search.id), search]),
          );
          list.innerHTML = searches.length
            ? `<div class="workspace-action-list">${searches
                .map((savedSearch) => {
                  const filters = savedSearch.filters || {};
                  const summary = [
                    savedSearch.query,
                    savedSearch.location,
                    filters.workplaceType,
                    filters.employmentType,
                    filters.company,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return `<article class="workspace-action"><span><strong>${escapeHtml(savedSearch.name)}</strong><br><small>${escapeHtml(summary || "All published jobs")}</small><br><a class="text-link" href="${escapeHtml(savedSearchHash(savedSearch))}">Run this search →</a> <a class="text-link" href="${escapeHtml(savedSearchHash(savedSearch))}" data-edit-saved-search="${escapeHtml(savedSearch.id)}">Edit filters</a></span><span><label><input type="checkbox" data-saved-search-alert="${escapeHtml(savedSearch.id)}"${savedSearch.emailAlerts ? " checked" : ""}> Email matches for this search</label><br><button class="button button-light" type="button" data-delete-saved-search="${escapeHtml(savedSearch.id)}">Delete</button></span></article>`;
                })
                .join("")}</div>`
            : '<div class="empty-state"><h2>No saved searches yet</h2><p>Run a search, choose your filters, then use “Save this search” to keep it here.</p><a class="button button-dark" href="#search">Find jobs</a></div>';
        } catch (error) {
          list.innerHTML = `<div class="empty-state"><h2>Saved searches unavailable</h2><p>${escapeHtml(displayAuthError(error))}</p><button class="button button-light" type="button" data-retry-saved-searches>Try again</button></div>`;
        }
      }

      async function loadCandidateApplicationMessages(applicationId, page = 1) {
        const container = profileContent.querySelector(
          `[data-candidate-application-messages="${applicationId}"]`,
        );
        const button = container?.querySelector(
          "[data-load-candidate-application-messages]",
        );
        const messageList = container?.querySelector(
          "[data-candidate-application-message-list]",
        );
        if (!container || !button || !messageList) return;
        button.disabled = true;
        try {
          const params = new URLSearchParams({
            page: String(page),
            limit: "20",
          });
          const result = await readAuthResponse(
            await authenticatedFetch(
              `/api/candidate/applications/records/${encodeURIComponent(applicationId)}/messages?${params}`,
            ),
          );
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            typeof result.hasMore !== "boolean"
          ) {
            throw new Error(
              "The conversation service returned an unexpected response.",
            );
          }
          const markup = result.items
            .map(
              (message) =>
                `<p><strong>${escapeHtml(message.senderName)}</strong> · ${escapeHtml(new Date(message.createdAt).toLocaleString())}<br>${escapeHtml(message.message)}</p>`,
            )
            .join("");
          if (page === 1) {
            messageList.innerHTML =
              markup || '<p class="workspace-muted">No messages yet.</p>';
          } else if (markup) {
            messageList.insertAdjacentHTML("afterbegin", markup);
          }
          if (result.hasMore) {
            button.dataset.page = String(page + 1);
            button.textContent = "Load older messages";
          } else {
            button.dataset.page = "1";
            button.textContent =
              page === 1 ? "Refresh conversation" : "Refresh latest messages";
          }
        } catch (error) {
          messageList.innerHTML = `<p class="workspace-notice error" role="alert">Conversation could not be loaded: ${escapeHtml(displayAuthError(error))}</p>`;
          button.dataset.page = String(page);
          button.textContent = "Try again";
        } finally {
          button.disabled = false;
        }
      }

      async function loadWorkspaceApplications(
        page = state.candidateApplicationsPage,
      ) {
        state.candidateApplicationsPage = page;
        profileContent.innerHTML = `${workspaceHeading("Candidate workspace", "Applications", "Review every application submitted from your candidate account.")}
        <div class="workspace-notice" role="note">Track updates, respond to offers, message hiring teams, and request withdrawal at any stage. The employer must confirm withdrawal before you may reapply.</div>
        <section class="workspace-panel"><div id="candidate-applications-list" class="application-list"><div class="empty-state"><p>Loading your applications…</p></div></div></section>`;
        const list = profileContent.querySelector(
          "#candidate-applications-list",
        );
        try {
          const response = await authenticatedFetch(
            `/api/candidate/applications?page=${page}&limit=20`,
          );
          const result = await readAuthResponse(response);
          if (
            !result ||
            !Array.isArray(result.items) ||
            !Number.isSafeInteger(result.total) ||
            !Number.isSafeInteger(result.page) ||
            !Number.isSafeInteger(result.limit) ||
            result.limit < 1 ||
            !Number.isSafeInteger(result.maxPage)
          )
            throw new Error(
              "The applications service returned an unexpected response.",
            );
          page = result.page;
          state.candidateApplicationsPage = page;
          const applications = result.items;
          const pageCount = result.maxPage;
          list.innerHTML = applications.length
            ? `${applications
                .map((application) => {
                  const status = applicationStatusLabel(
                    application.status || "submitted",
                  );
                  const job = application.job;
                  const jobLink = job.isActive
                    ? `<a href="#dashboard/job/${encodeURIComponent(application.jobId)}">${escapeHtml(job.title)}</a>`
                    : escapeHtml(job.title);
                  const roleAction = job.isActive
                    ? `<a class="text-link" href="#dashboard/job/${encodeURIComponent(application.jobId)}">View role →</a>`
                    : '<span class="application-status">Listing unavailable</span>';
                  const stage = state.jobTaxonomies.applicationStages.find(
                    (item) => item.key === application.status,
                  );
                  const canRequestWithdrawal =
                    Boolean(stage?.transitions.length) ||
                    ["offer", "offer_expired"].includes(application.status);
                  const offer = application.offer;
                  const offerPanel = offer
                    ? `<section class="application-candidate-profile"><h3>Offer details</h3><p>${escapeHtml(offer.termsSummary)}</p><p>Respond by ${escapeHtml(new Date(offer.expiresAt).toLocaleString())} · ${escapeHtml(offer.status)}</p>${offer.status === "pending" && application.status === "offer" ? `<button class="button button-dark" type="button" data-offer-response="accepted" data-application-id="${application.id}">Accept offer</button> <button class="button" type="button" data-offer-response="declined" data-application-id="${application.id}">Decline offer</button><p class="workspace-muted">This is an employer-entered offer summary, not a generated contract.</p>` : ""}</section>`
                    : "";
                  return `<article class="application-card">
              <div><h2>${jobLink}</h2>
                <p>${escapeHtml(job.company)} · ${escapeHtml(job.location)}</p>
                <div class="application-meta"><span class="application-status">${escapeHtml(status)}</span>
                  <span>Submitted ${escapeHtml(postedLabel(application.createdAt).replace(/^Posted /, ""))}</span>
                  ${application.resumeIncluded ? `<span>Resume included: ${escapeHtml(application.resumeFileName || "PDF")}</span>` : ""}
                  ${application.profileShared ? "<span>Profile shared</span>" : ""}</div>
                ${offerPanel}
                ${application.applicationAnswers?.length ? `<section class="application-candidate-profile"><h3>Your application answers</h3>${application.applicationAnswers.map((item) => `<p><strong>${escapeHtml(item.question)}</strong>${item.eligibilityReview ? ' <span class="application-status">May need employer review</span>' : ""}<br>${escapeHtml(item.answer)}</p>`).join("")}${application.applicationAnswers.some((item) => item.eligibilityReview) ? '<small>An answer was flagged for review; this does not automatically reject your application.</small>' : ""}</section>` : ""}
                <ol class="application-timeline">${(application.history || []).map((item) => `<li><strong>${item.fromStatus ? `${escapeHtml(applicationStatusLabel(item.fromStatus))} → ` : ""}${escapeHtml(applicationStatusLabel(item.toStatus))}</strong><span>${escapeHtml(new Date(item.createdAt).toLocaleString())}</span>${item.changedByName ? `<small>Recorded by ${escapeHtml(item.changedByName)}</small>` : ""}${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}</li>`).join("")}</ol>
                <section class="application-candidate-profile"><h3>Messages with the hiring team</h3><div data-candidate-application-messages="${application.id}"><div data-candidate-application-message-list><p class="workspace-muted">Open the conversation to view messages.</p></div><button class="button button-light" type="button" data-load-candidate-application-messages data-page="1">Load conversation</button></div><form class="candidate-application-message-form employer-inline-form" data-application-id="${application.id}"><input type="hidden" name="idempotencyKey" value="${crypto.randomUUID()}"><label>Send a message<textarea name="message" maxlength="5000" required></textarea></label><button class="button" type="submit">Send message</button></form></section>
              </div>
              <div class="application-card-actions">${roleAction}${canRequestWithdrawal ? `<button class="button" type="button" data-withdraw-application="${escapeHtml(application.id)}">Request withdrawal</button>` : application.status === "withdrawal_requested" ? '<span class="application-status">Withdrawal request pending employer confirmation</span>' : application.status === "withdrawn" && job.isActive ? `<a class="button" href="#dashboard/job/${encodeURIComponent(application.jobId)}">Apply again</a>` : ""}</div>
            </article>`;
                })
                .join(
                  "",
                )}${pageCount > 1 ? `<div class="pagination"><button class="button" type="button" data-candidate-applications-page="${page - 1}"${page <= 1 ? " disabled" : ""}>Previous</button><span>Page ${page} of ${pageCount} · ${result.total} applications</span><button class="button" type="button" data-candidate-applications-page="${page + 1}"${page >= pageCount ? " disabled" : ""}>Next</button></div>` : ""}`
            : '<div class="empty-state"><h2>No applications yet</h2><p>When you apply to a published role, its status will appear here.</p><a class="button button-dark" href="#dashboard/jobs">Find jobs</a></div>';
        } catch (error) {
          list.innerHTML = `<div class="empty-state"><h2>Applications unavailable</h2><p>${escapeHtml(displayAuthError(error))}</p><button class="button button-dark" type="button" data-retry-applications>Try again</button></div>`;
        }
      }

      async function loadEmployerApplicants(
        page = state.employerApplicantsPage,
        filters = state.employerApplicantFilters,
      ) {
        state.employerApplicantsPage = page;
        state.employerApplicantFilters = {
          q: filters.q || "",
          status: filters.status || "all",
          jobId: filters.jobId || "",
          assignee: filters.assignee || "all",
          tag: filters.tag || "",
          from: filters.from || "",
          to: filters.to || "",
          sort: filters.sort || "newest",
        };
        filters = state.employerApplicantFilters;
        const filterParams = new URLSearchParams();
        for (const [key, value] of Object.entries(filters)) {
          if (value && value !== "all") filterParams.set(key, value);
        }
        const baseHash = location.hash.split("?")[0];
        history.replaceState(
          null,
          "",
          `${baseHash}${filterParams.size ? `?${filterParams.toString()}` : ""}`,
        );
        profileContent.innerHTML =
          '<div class="workspace-panel">Loading applicant pipeline…</div>';
        try {
          const params = new URLSearchParams({
            page: String(page),
            limit: "10",
          });
          if (filters.q) params.set("q", filters.q);
          if (filters.status) params.set("status", filters.status);
          if (filters.jobId) params.set("jobId", filters.jobId);
          if (filters.assignee) params.set("assignee", filters.assignee);
          if (filters.tag) params.set("tag", filters.tag);
          if (filters.from) params.set("from", filters.from);
          if (filters.to) params.set("to", filters.to);
          if (filters.sort) params.set("sort", filters.sort);
          const [applicationsResponse, jobsResponse, teamResponse, tagCatalogResponse, savedViewsResponse] =
            await Promise.all([
            employerRequest(`/api/employer/applications?${params}`),
            employerRequest("/api/employer/jobs"),
            employerRequest("/api/employer/team"),
            employerRequest("/api/employer/application-tags"),
            employerRequest("/api/employer/candidate-searches"),
          ]);
          const [result, jobResult, teamMembers, tagCatalog, savedViews] = await Promise.all([
            readAuthResponse(applicationsResponse),
            readAuthResponse(jobsResponse),
            readAuthResponse(teamResponse),
            readAuthResponse(tagCatalogResponse),
            readAuthResponse(savedViewsResponse),
          ]);
          const applicantViews = savedViews.filter(
            (view) =>
              view.viewType === "applicant" &&
              view.filters &&
              Object.keys(view.filters).length,
          );
          state.employerApplicationStages = result.applicationStages;
          const applications = result.items;
          const scorecardCriteria = result.scorecardCriteria || [];
          const assignableMembers = teamMembers.filter(
            (member) =>
              member.status === "active" &&
              member.userId &&
              ["owner", "admin", "recruiter", "hiring_manager"].includes(
                member.role,
              ),
          );
          const currentEmployerMember = teamMembers.find(
            (member) =>
              String(member.userId) === String(authState.user.id),
          );
          const tagSuggestions = tagCatalog
            .map((tag) => `<option value="${escapeHtml(tag.label)}">`)
            .join("");
          const systemStages = ["offer", "offer_expired", "offer_accepted", "offer_declined", "hired", "withdrawal_requested", "withdrawn"];
          const filterStages = [...new Set([...result.applicationStages.map((stage) => stage.key), ...systemStages])];
          const bulkStages = [...new Set(result.applicationStages.flatMap((stage) => stage.transitions))];
          profileContent.innerHTML = `${workspaceHeading("Candidate pipeline", "Applicants", "Search, filter and collaborate on candidates across every company role.")}
          <section class="workspace-panel"><p class="workspace-muted">Hiring-team members with pipeline access can collaborate across this company’s applications. Assignment tracks ownership; use “My candidates” to focus on your queue.</p><form id="employer-applicant-filter" class="workspace-filter">
            ${applicantViews.length ? `<label>Saved view<select data-applicant-view><option value="">Choose a saved view</option>${applicantViews.map((view) => `<option value="${escapeHtml(view.id)}">${escapeHtml(view.name)}</option>`).join("")}</select></label>` : ""}
            <input name="q" type="search" value="${escapeHtml(filters.q || "")}" placeholder="Search candidates or roles" aria-label="Search candidates or roles">
            <select name="status"><option value="all">All pipeline stages</option>${filterStages.map((status) => `<option value="${escapeHtml(status)}"${(filters.status || "all") === status ? " selected" : ""}>${escapeHtml(applicationStatusLabel(status))}</option>`).join("")}</select>
            <select name="jobId"><option value="">All jobs</option>${jobResult.items.map((job) => `<option value="${job.id}"${String(filters.jobId || "") === String(job.id) ? " selected" : ""}>${escapeHtml(job.title)}</option>`).join("")}</select>
            <select name="assignee"><option value="all"${(filters.assignee || "all") === "all" ? " selected" : ""}>All assignees</option><option value="mine"${filters.assignee === "mine" ? " selected" : ""}>My candidates</option><option value="unassigned"${filters.assignee === "unassigned" ? " selected" : ""}>Unassigned</option>${assignableMembers.map((member) => `<option value="${member.userId}"${String(filters.assignee || "") === String(member.userId) ? " selected" : ""}>${escapeHtml(member.displayName || member.email)}</option>`).join("")}</select>
            <input name="tag" type="search" maxlength="40" list="employer-tag-suggestions" value="${escapeHtml(filters.tag || "")}" placeholder="Filter by tag" aria-label="Filter by application tag"><datalist id="employer-tag-suggestions">${tagSuggestions}</datalist>
            <label>Applied from <input name="from" type="date" value="${escapeHtml(filters.from || "")}"></label>
            <label>Applied to <input name="to" type="date" value="${escapeHtml(filters.to || "")}"></label>
            <select name="sort" aria-label="Sort applicants"><option value="newest"${(filters.sort || "newest") === "newest" ? " selected" : ""}>Newest first</option><option value="oldest"${filters.sort === "oldest" ? " selected" : ""}>Oldest first</option><option value="name"${filters.sort === "name" ? " selected" : ""}>Candidate name</option></select>
            <button class="button button-dark" type="submit">Apply filters</button>
            <button class="button" type="reset">Clear filters</button>
            <label>Save as<input name="viewName" maxlength="100" placeholder="Shortlist view"></label>
            <button class="button" type="button" data-save-applicant-view>Save view</button>
          </form><p>${result.total} applicant(s) · page ${result.page} of ${Math.max(1, Math.ceil(result.total / result.limit))}</p>
          ${result.stageCounts?.length ? `<p class="workspace-muted">Pipeline: ${result.stageCounts.map((entry) => `${escapeHtml(applicationStatusLabel(entry.status))} ${entry.count}`).join(" · ")}</p>` : ""}
          ${applications.length ? `<form id="employer-bulk-status-form" class="workspace-filter"><label>Update selected applicants <select name="status" required>${bulkStages.map((status) => `<option value="${escapeHtml(status)}">${escapeHtml(applicationStatusLabel(status))}</option>`).join("")}</select></label><label>Candidate note <input name="note" maxlength="500" placeholder="Optional status update"></label><button class="button button-dark" type="submit" disabled>Update selected</button><span id="bulk-status-selection" role="status">Select applicants on this page.</span></form>` : ""}
          <div id="employer-applications-list" class="application-list">${
            applications.length
              ? applications
                  .map((application) => {
                    const currentStage = result.applicationStages.find(
                      (stage) => stage.key === application.status,
                    );
                    const statusOptions = currentStage?.transitions ?? [];
                    const canAdvanceToInterview =
                      currentStage?.key === "interview" ||
                      currentStage?.transitions.includes("interview");
                    const profile = application.profile;
                    const myScorecard = (application.scorecards || []).find(
                      (scorecard) =>
                        scorecard.reviewerUserId === authState.user?.id,
                    );
                    const currentStatusIsTerminal = [
                      "offer",
                      "offer_expired",
                      "offer_accepted",
                      "offer_declined",
                      "hired",
                      "rejected",
                      "withdrawn",
                      "withdrawal_requested",
                    ].includes(application.status) || statusOptions.length === 0;
                    const offer = application.offer;
                    const assigneeUserId = application.assigneeUserId
                      ? String(application.assigneeUserId)
                      : "";
                    const assignedMemberIsAvailable = assignableMembers.some(
                      (member) => String(member.userId) === assigneeUserId,
                    );
                    const unavailableAssigneeOption =
                      assigneeUserId && !assignedMemberIsAvailable
                        ? `<option value="${escapeHtml(assigneeUserId)}" selected disabled>${escapeHtml(application.assigneeName || "Former team member")} (not assignable)</option>`
                        : "";
                    return `<article class="application-card employer-application-card" data-employer-application="${application.id}">
              <div>
                <label class="profile-checkbox"><input type="checkbox" data-bulk-application="${application.id}" data-current-status="${escapeHtml(application.status)}"${currentStatusIsTerminal ? " disabled" : ""}>Select for bulk update</label>
                <h2>${escapeHtml(application.candidateName)}</h2>
                <p>${escapeHtml(application.job.title)} · ${escapeHtml(application.job.company)}</p>
                <div class="application-meta"><span class="application-status">${escapeHtml(applicationStatusLabel(application.status))}</span><span>Applied ${escapeHtml(new Date(application.createdAt).toLocaleDateString())}</span></div>
                ${profile ? `<section class="application-candidate-profile"><h3>Candidate profile (shared)</h3>${profile.headline ? `<p><strong>${escapeHtml(profile.headline)}</strong></p>` : ""}${profile.location ? `<p>${escapeHtml(profile.location)}</p>` : ""}${profile.summary ? `<p>${escapeHtml(profile.summary)}</p>` : ""}${Array.isArray(profile.skills) ? `<p><strong>Skills:</strong> ${escapeHtml(profile.skills.join(", "))}</p>` : ""}${Array.isArray(profile.experience) ? profile.experience.map((item) => `<p>${escapeHtml(item.title)} · ${escapeHtml(item.company)}</p>`).join("") : ""}${Array.isArray(profile.education) ? profile.education.map((item) => `<p>${escapeHtml(item.qualification)} · ${escapeHtml(item.institution)}</p>`).join("") : ""}</section>` : "<p>Candidate chose not to share the additional profile snapshot. The candidate’s account name is shared for this application.</p>"}
                ${application.coverLetter ? `<div class="application-note"><strong>Candidate note</strong><p>${escapeHtml(application.coverLetter)}</p></div>` : ""}
                ${application.applicationAnswers?.length ? `<section class="application-candidate-profile"><h3>Application answers</h3>${application.applicationAnswers.map((item) => `<p><strong>${escapeHtml(item.question)}</strong>${item.eligibilityReview ? ' <span class="application-status">Eligibility review</span>' : ""}<br>${escapeHtml(item.answer)}</p>`).join("")}</section>` : ""}
                <section class="application-candidate-profile"><h3>Team scorecards</h3>${
                  application.scorecards?.length
                    ? application.scorecards
                        .map(
                          (scorecard) =>
                            `<p><strong>${escapeHtml(scorecard.reviewerName)}</strong> · ${escapeHtml(scorecard.recommendation.replace(/_/g, " "))} · ${escapeHtml(
                              Object.entries(scorecard.scores)
                                .map(
                                  ([criterion, score]) =>
                                    `${criterion}: ${score}/5`,
                                )
                                .join(", "),
                            )}${scorecard.notes ? `<br>${escapeHtml(scorecard.notes)}` : ""}</p>`,
                        )
                        .join("")
                    : "<p>No scorecards yet.</p>"
                }
                  <form class="employer-scorecard-form employer-inline-form" data-application-id="${application.id}">
                    <h4>Your evaluation (private to this company)</h4>
                    ${scorecardCriteria.map((criterion) => `<label>${escapeHtml(criterion)}<select name="score:${escapeHtml(criterion)}" required><option value="" disabled${myScorecard?.scores?.[criterion] ? "" : " selected"}>Choose a rating</option>${[1, 2, 3, 4, 5].map((score) => `<option value="${score}"${String(myScorecard?.scores?.[criterion] || "") === String(score) ? " selected" : ""}>${score}/5</option>`).join("")}</select></label>`).join("")}
                    <label>Recommendation<select name="recommendation" required>${["strong_yes", "yes", "maybe", "no"].map((value) => `<option value="${value}"${(myScorecard?.recommendation || "maybe") === value ? " selected" : ""}>${value.replace(/_/g, " ")}</option>`).join("")}</select></label>
                    <label>Internal notes<textarea name="notes" maxlength="5000">${escapeHtml(myScorecard?.notes || "")}</textarea></label>
                    <button class="button" type="submit">Save scorecard</button>
                  </form>
                </section>
                ${application.resumeAvailable ? `<p><a class="text-link" href="#" data-open-private-file="/api/employer/applications/${application.id}/resume-url">Open ${escapeHtml(application.resumeFileName || "attached resume")}</a> · temporary private link is created when opened</p>` : application.resumeScanStatus ? `<p role="status">${application.resumeScanStatus === "infected" ? "The attached resume is unavailable after a security scan." : "The attached resume is temporarily unavailable while its security scan completes."}</p>` : "<p>No resume attached to this application.</p>"}
                <details class="application-candidate-profile" data-application-history="${application.id}"><summary>Team note & tag activity</summary><p class="workspace-muted">Loading audit history…</p></details>
                ${application.documents?.length ? `<section class="application-candidate-profile"><h3>Application documents</h3><ul>${application.documents.map((document) => `<li>${escapeHtml(document.label)} · ${document.scanStatus === "clean" ? `<a href="#" data-open-private-file="/api/employer/applications/${application.id}/documents/${document.id}/url">${escapeHtml(document.fileName)} · open temporary private link</a>` : `<span role="status">${document.scanStatus === "infected" ? "Unavailable after security scan" : document.scanStatus === "failed" ? "Unavailable; security scan needs administrator review" : "Security scan pending"}</span>`}</li>`).join("")}</ul></section>` : ""}
                ${offer ? `<section class="application-candidate-profile"><h3>Offer · ${escapeHtml(offer.status)}</h3><p>${escapeHtml(offer.termsSummary)}</p><p>Expires ${escapeHtml(new Date(offer.expiresAt).toLocaleString())}</p></section>` : ""}
                ${application.status === "offer_accepted" ? `<button class="button button-dark" type="button" data-mark-hired data-application-id="${application.id}">Confirm candidate hired</button>` : ""}
                ${application.status === "withdrawal_requested" ? `<section class="application-candidate-profile"><h3>Candidate requested withdrawal</h3><p>Confirm or decline this request. A declined request restores the prior pipeline stage.</p><button class="button button-dark" type="button" data-resolve-withdrawal="approve" data-application-id="${application.id}">Confirm withdrawal</button> <button class="button" type="button" data-resolve-withdrawal="decline" data-application-id="${application.id}">Decline request</button></section>` : ""}
                <form class="employer-assignee-form employer-inline-form" data-application-id="${application.id}"><label>Assigned recruiter / reviewer <select name="assigneeUserId"><option value=""${assigneeUserId ? "" : " selected"}>Unassigned</option>${unavailableAssigneeOption}${assignableMembers.map((member) => `<option value="${member.userId}"${String(member.userId) === assigneeUserId ? " selected" : ""}>${escapeHtml(member.displayName || member.email)} · ${escapeHtml(member.role.replace(/_/g, " "))}</option>`).join("")}</select></label><button class="button" type="submit">Save assignment</button><p role="status" aria-live="polite"></p></form>
                <div class="employer-tags">${application.tags.map((tag) => `<span>${escapeHtml(tag.label)} <button type="button" aria-label="Remove tag ${escapeHtml(tag.label)}" data-remove-application-tag="${tag.id}" data-application-id="${application.id}">×</button></span>`).join("")}</div>
                ${application.internalNotes.length ? `<div class="employer-note-list">${application.internalNotes.map((note) => `<p>${escapeHtml(note.note)}<br><small>${escapeHtml(note.author)} · ${escapeHtml(new Date(note.createdAt).toLocaleString())}${note.updatedAt ? ` · updated ${escapeHtml(new Date(note.updatedAt).toLocaleString())}` : ""}</small>${note.canManage ? ` <button class="button" type="button" data-edit-application-note="${note.id}" data-application-id="${application.id}">Edit</button> <button class="button" type="button" data-delete-application-note="${note.id}" data-application-id="${application.id}">Delete</button>` : ""}</p>`).join("")}</div>` : ""}
                <ol class="application-timeline">${application.history.map((item) => `<li><strong>${item.fromStatus ? `${escapeHtml(applicationStatusLabel(item.fromStatus))} → ` : ""}${escapeHtml(applicationStatusLabel(item.toStatus))}</strong><span>${escapeHtml(new Date(item.createdAt).toLocaleString())}</span>${item.changedByName ? `<small>Recorded by ${escapeHtml(item.changedByName)}</small>` : ""}${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}</li>`).join("")}</ol>
                <section class="application-candidate-profile"><h3>In-app messages with candidate</h3><p class="workspace-muted">Messages appear in the candidate’s portal and create an in-app notification; they do not send email.</p>                ${application.messageCount ? `<p>${application.messageCount} message(s)${application.unreadMessageCount ? ` · <strong>${application.unreadMessageCount} unread</strong>` : ""} · <button class="button" type="button" data-load-application-messages="${application.id}" data-page="1">Load latest messages</button></p><div data-application-message-container="${application.id}"><div data-application-message-list></div></div>` : "<p>No messages yet.</p>"}<form class="employer-application-message-form employer-inline-form" data-application-id="${application.id}"><label>Send a message<textarea name="message" maxlength="5000" required></textarea></label><button class="button" type="submit">Send in-app message</button></form></section>
                <form class="employer-application-status-form employer-inline-form" data-application-id="${application.id}">
                  <label>Status <select name="status" required>${statusOptions.map((status) => `<option value="${escapeHtml(status)}">${escapeHtml(applicationStatusLabel(status))}</option>`).join("")}</select></label>
                  <label>Candidate update note <input name="note" maxlength="500" type="text" placeholder="Optional note included in the status timeline"></label>
                  <button class="button button-dark" type="submit"${currentStatusIsTerminal ? " disabled" : ""}>Update status</button><p role="status" aria-live="polite"></p>
                </form>
                <form class="employer-note-form employer-inline-form" data-application-id="${application.id}"><label>Internal team note<textarea name="note" maxlength="5000" required placeholder="Private to your company team"></textarea></label><button class="button" type="submit">Add note</button></form>
                <form class="employer-tag-form employer-inline-form" data-application-id="${application.id}"><label>Add a tag<input name="label" maxlength="40" list="employer-tag-suggestions" required placeholder="e.g. strong portfolio"></label><button class="button" type="submit">Add tag</button></form>
                ${canAdvanceToInterview ? `<form class="employer-offer-form employer-inline-form" data-application-id="${application.id}"><h3>Send offer</h3><p class="workspace-muted">This creates an offer summary for the candidate to accept or decline. It does not generate a contract.</p><label>Offer details<textarea name="termsSummary" maxlength="5000" required placeholder="Summarize role, compensation, and other terms"></textarea></label><label>Response deadline<input name="expiresAt" type="datetime-local" required></label><button class="button button-dark" type="submit">Send offer</button></form>` : ""}
                ${application.interviews?.length ? `<section class="application-candidate-profile"><h3>Interview rounds</h3>${application.interviews.map((interview) => {
                  const myFeedback = (interview.feedback || []).find(
                    (feedback) =>
                      String(feedback.reviewerUserId) === String(authState.user?.id),
                  );
                  const isParticipant = (interview.participants || []).some(
                    (participant) =>
                      String(participant.userId) === String(authState.user?.id),
                  );
                  const canSubmitFeedback =
                    isParticipant ||
                    String(interview.interviewerUserId) ===
                      String(authState.user?.id) ||
                    ["owner", "admin"].includes(currentEmployerMember?.role);
                  return `<article class="workspace-action"><span><strong>${escapeHtml(interview.roundName || "Interview")} · Round ${interview.roundNumber || 1}</strong><br><small>${escapeHtml(new Date(interview.startsAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))} IST · ${interview.durationMinutes} minutes</small><br><small>${escapeHtml(interview.status)} · Candidate ${escapeHtml((interview.candidateResponse || "pending").replace(/_/g, " "))} · Lead interviewer ${escapeHtml(interview.interviewerName || "not assigned")}</small>${interview.participants?.length ? `<br><small>Panel: ${interview.participants.map((participant) => escapeHtml(participant.displayName)).join(", ")}</small>` : ""}${interview.feedback?.length ? interview.feedback.map((feedback) => `<p><strong>${escapeHtml(feedback.reviewerName)}</strong> · ${escapeHtml(feedback.recommendation.replace(/_/g, " "))} · ${escapeHtml(Object.entries(feedback.scores).map(([criterion, score]) => `${escapeHtml(criterion)}: ${score}/5`).join(", "))}${feedback.notes ? `<br>${escapeHtml(feedback.notes)}` : ""}</p>`).join("") : ""}${interview.status === "completed" && canSubmitFeedback ? `<form class="employer-interview-feedback-form employer-inline-form" data-interview-id="${interview.id}"><h4>Your evaluator feedback</h4>${scorecardCriteria.map((criterion) => `<label>${escapeHtml(criterion)}<select name="score:${escapeHtml(criterion)}" required><option value="" disabled${myFeedback?.scores?.[criterion] ? "" : " selected"}>Choose a rating</option>${[1, 2, 3, 4, 5].map((score) => `<option value="${score}"${String(myFeedback?.scores?.[criterion] || "") === String(score) ? " selected" : ""}>${score}/5</option>`).join("")}</select></label>`).join("")}<label>Recommendation<select name="recommendation" required>${["strong_yes", "yes", "maybe", "no"].map((value) => `<option value="${value}"${(myFeedback?.recommendation || "maybe") === value ? " selected" : ""}>${value.replace(/_/g, " ")}</option>`).join("")}</select></label><label>Feedback notes<textarea name="notes" maxlength="5000">${escapeHtml(myFeedback?.notes || "")}</textarea></label><button class="button" type="submit">${myFeedback ? "Update interview feedback" : "Save interview feedback"}</button></form>` : ""}</span></article>`;
                }).join("")}</section>` : ""}
                ${canAdvanceToInterview ? `<form class="employer-interview-form employer-inline-form" data-application-id="${application.id}"><label>Round name<input name="roundName" maxlength="80" value="Interview" required></label><label>Round number<input name="roundNumber" type="number" min="1" max="20" value="1" required></label><label>Schedule interview<input name="startsAt" type="datetime-local" required></label><label>Lead interviewer<select name="interviewerUserId" required><option value="" selected disabled>Select an interviewer</option>${assignableMembers.map((member) => `<option value="${member.userId}">${escapeHtml(member.displayName || member.email)} · ${escapeHtml(member.role.replace(/_/g, " "))}</option>`).join("")}</select></label><label>Panel participants <span>(optional; lead interviewer is included automatically)</span><select name="participantUserIds" multiple size="4">${assignableMembers.map((member) => `<option value="${member.userId}">${escapeHtml(member.displayName || member.email)} · ${escapeHtml(member.role.replace(/_/g, " "))}</option>`).join("")}</select></label><label>Duration<select name="durationMinutes"><option value="30">30 minutes</option><option value="45">45 minutes</option><option value="60">60 minutes</option><option value="90">90 minutes</option></select></label><label>Meeting link<input name="meetingUrl" type="url" maxlength="1000" placeholder="https://…"></label><label>Location<input name="location" maxlength="500" placeholder="Office or video call"></label><button class="button" type="submit">Send interview invite</button></form>` : ""}
              </div>
            </article>`;
                  })
                  .join("")
              : '<div class="empty-state"><h2>No applications match</h2><p>Try another search or publish a role to attract candidates.</p></div>'
          }</div>
          <div class="employer-form-actions"><button class="button" type="button" data-applicants-page="${Math.max(1, result.page - 1)}"${result.page <= 1 ? " disabled" : ""}>← Previous</button><button class="button" type="button" data-applicants-page="${result.page + 1}"${result.page * result.limit >= result.total ? " disabled" : ""}>Next →</button></div>
          </section>`;
          for (const form of profileContent.querySelectorAll(
            ".employer-interview-feedback-form",
          )) {
            const interview = result.items
              .flatMap((application) => application.interviews || [])
              .find(
                (item) =>
                  String(item.id) === String(form.dataset.interviewId),
              );
            if (
              interview &&
              !interview.participants?.some(
                (participant) =>
                  String(participant.userId) === String(authState.user.id),
              ) &&
              String(interview.interviewerUserId) !== String(authState.user.id) &&
              !["owner", "admin"].includes(currentEmployerMember?.role)
            ) {
              const notice = document.createElement("p");
              notice.className = "workspace-muted";
              notice.textContent =
                "Only an assigned panel participant or a company admin can submit feedback.";
              form.replaceWith(notice);
              continue;
            }
            const ownFeedback = interview?.feedback?.find(
              (item) =>
                String(item.reviewerUserId) === String(authState.user.id),
            );
            if (!ownFeedback) continue;
            for (const select of form.querySelectorAll(
              'select[name^="score:"]',
            )) {
              const criterion = select.name.slice("score:".length);
              if (ownFeedback.scores?.[criterion] != null)
                select.value = String(ownFeedback.scores[criterion]);
            }
            if (ownFeedback.recommendation)
              form.elements.recommendation.value =
                ownFeedback.recommendation;
            form.elements.notes.value = ownFeedback.notes || "";
            form.dataset.revision = String(ownFeedback.revision || 1);
          }
          profileContent.querySelector(
            "#employer-applicant-filter",
          ).dataset.page = "1";
        } catch (error) {
          profileContent.innerHTML = `<div class="empty-state"><h2>Applicants unavailable</h2><p>${escapeHtml(displayAuthError(error))}</p><button class="button button-dark" type="button" data-retry-employer-applications>Try again</button></div>`;
        }
      }

      async function loadWorkspacePage(page, jobId) {
        await sessionReady;
        if (!authState.user) {
          authState.notice = "Log in to open your workspace.";
          const inviteToken = new URLSearchParams(
            currentRouteHash.split("?")[1] || "",
          ).get("invite");
          navigate(
            inviteToken
              ? `#sign-in?invite=${encodeURIComponent(inviteToken)}`
              : "#sign-in",
          );
          return;
        }
        if (["admin", "superadmin"].includes(authState.user.role)) {
          location.assign("/admin/");
          return;
        }
        if (!["candidate", "employer"].includes(authState.user.role)) {
          renderProfileGate(
            "Workspace unavailable",
            "This account does not have a supported workspace role.",
            "#sign-in",
            "Return to sign in",
          );
          return;
        }
        if (authState.user.role === "employer") {
          try {
            await loadPublicPlatformConfiguration();
          } catch (error) {
            renderProfileGate(
              "Employer workspace unavailable",
              displayAuthError(error),
              "#sign-in",
              "Return to sign in",
            );
            return;
          }
          if (
            isPendingEmployer() &&
            !["overview", "company", "jobs"].includes(page)
          ) {
            renderProfileGate(
              "Pending administrator approval",
              "Your employer account has read-only access to the overview, company profile, and job listings until an administrator approves it.",
              "#dashboard",
              "Return to overview",
            );
            return;
          }
          try {
            await ensureEmployerOrganizations();
          } catch (error) {
            renderProfileGate(
              "Employer workspace unavailable",
              displayAuthError(error),
              "#sign-in",
              "Return to sign in",
            );
            return;
          }
        }
        renderWorkspaceFrame(page);
        if (page === "overview") {
          await loadWorkspaceOverview();
        } else if (
          page === "onboarding" &&
          authState.user.role === "candidate"
        ) {
          await loadCandidateOnboarding();
        } else if (page === "profile" && authState.user.role === "candidate") {
          await loadCandidateProfile();
        } else if (page === "jobs" && authState.user.role === "candidate") {
          await loadWorkspaceJobs();
        } else if (page === "job" && authState.user.role === "candidate") {
          profileContent.innerHTML =
            '<div class="empty-state"><p>Loading job details…</p></div>';
          try {
            const response = await fetch(
              `/api/jobs/${encodeURIComponent(jobId)}`,
            );
            const job = await readAuthResponse(response);
            if (!job || String(job.id) !== String(jobId))
              throw new Error(
                "The jobs service returned an unexpected response.",
              );
            const returnLabel =
              state.dashboardJobReturn === "#dashboard/saved"
                ? "← Back to saved jobs"
                : state.dashboardJobReturn === "#dashboard/applications"
                  ? "← Back to applications"
                  : "← Back to jobs";
            const [applicationResponse, profileResponse, documentResponse] =
              await Promise.all([
                authenticatedFetch(
                  `/api/candidate/applications/${encodeURIComponent(jobId)}`,
                ),
                authenticatedFetch("/api/candidate/profile"),
                authenticatedFetch(
                  `/api/candidate/applications/${encodeURIComponent(jobId)}/documents`,
                ),
              ]);
            const applicationPayload =
              await readAuthResponse(applicationResponse);
            const profile = await readAuthResponse(profileResponse);
            const uploadedDocuments = await readAuthResponse(documentResponse);
            const application = applicationPayload?.application ?? null;
            profileContent.innerHTML = `<div class="detail-topline"><a class="back-link" href="${state.dashboardJobReturn}">${returnLabel}</a></div><div class="detail-layout">${detailMarkup({ ...job, isPreview: false }, application, true, profile, applicationPayload?.quickApplyPreference ?? null, applicationPayload?.previouslyWithdrawn === true)}</div>`;
            profileContent.querySelector(
              "#detail-description-text",
            ).textContent =
              job.description?.trim() ||
              "The employer has not provided a detailed job description yet.";
            for (const uploaded of uploadedDocuments) {
              const status = [
                ...profileContent.querySelectorAll(
                  "[data-application-document-status]",
                ),
              ].find(
                (item) =>
                  item.dataset.applicationDocumentStatus ===
                  uploaded.documentId,
              );
              if (!status) continue;
              status.dataset.uploaded = "true";
              status.textContent = `Uploaded: ${uploaded.fileName}`;
            }
          } catch (error) {
            profileContent.innerHTML = `<div class="profile-card-form profile-gate"><h1>Job details unavailable</h1><p>${escapeHtml(displayAuthError(error))}</p><a class="button button-dark" href="#dashboard/jobs">Back to job search</a></div>`;
          }
        } else if (page === "saved" && authState.user.role === "candidate") {
          await loadWorkspaceSavedJobs();
        } else if (
          page === "saved-searches" &&
          authState.user.role === "candidate"
        ) {
          await loadWorkspaceSavedSearches();
        } else if (
          page === "applications" &&
          authState.user.role === "candidate"
        ) {
          await loadWorkspaceApplications();
        } else if (
          page === "interviews" &&
          authState.user.role === "candidate"
        ) {
          await loadCandidateInterviews();
        } else if (
          page === "recommendations" &&
          authState.user.role === "candidate"
        ) {
          await loadCandidateRecommendations();
        } else if (
          page === "notifications" &&
          authState.user.role === "candidate"
        ) {
          await loadCandidateNotifications();
        } else if (page === "reports") {
          await loadWorkspaceReports();
        } else if (
          page === "applicants" &&
          authState.user.role === "employer"
        ) {
          if (!employerCanManageApplications()) {
            renderProfileGate(
              "Applicant access unavailable",
              "Your company role does not include access to candidate applications.",
              "#dashboard",
              "Return to overview",
            );
          } else {
            await loadEmployerApplicants();
          }
        } else if (page === "company" && authState.user.role === "employer") {
          await loadEmployerCompany();
        } else if (
          page === "candidates" &&
          authState.user.role === "employer"
        ) {
          if (!employerCanManageApplications()) {
            renderProfileGate(
              "Candidate discovery unavailable",
              "Your company role does not include access to candidate profiles.",
              "#dashboard",
              "Return to overview",
            );
          } else {
            await loadEmployerCandidates();
          }
        } else if (page === "jobs" && authState.user.role === "employer") {
          if (!jobId) state.employerJobsPage = 1;
          await loadEmployerJobs();
        } else if (
          page === "interviews" &&
          authState.user.role === "employer"
        ) {
          await loadEmployerInterviews();
        } else if (
          page === "hiring-reports" &&
          authState.user.role === "employer"
        ) {
          if (!employerCanManageApplications()) {
            renderProfileGate(
              "Hiring reports unavailable",
              "Your company role does not include access to hiring analytics.",
              "#dashboard",
              "Return to overview",
            );
          } else {
            await loadEmployerHiringReports();
          }
        } else if (page === "team" && authState.user.role === "employer") {
          await loadEmployerTeam();
        } else if (
          page === "notifications" &&
          authState.user.role === "employer"
        ) {
          await loadEmployerNotifications();
        } else if (page === "billing" && authState.user.role === "employer") {
          await loadEmployerBilling();
        } else {
          renderProfileGate(
            "Workspace page unavailable",
            "This page is not available for your account.",
            "#dashboard",
            "Return to overview",
          );
        }
      }

      async function loadCandidateProfile() {
        await sessionReady;
        if (!authState.user) {
          authState.notice = "Log in to view and edit your candidate profile.";
          authState.noticeType = "";
          navigate("#sign-in");
          return;
        }
        if (authState.user.role !== "candidate") {
          renderProfileGate(
            "Candidate profile unavailable",
            "This profile page is for candidate accounts. Employer tools will be available separately.",
            "#home",
            "Back to home",
          );
          return;
        }

        profileContent.innerHTML =
          '<div class="profile-card-form empty-state"><p>Loading your profile…</p></div>';
        try {
          const response = await authenticatedFetch("/api/candidate/profile");
          const profile = await readAuthResponse(response);
          const deletionRequest = await readAuthResponse(
            await authenticatedFetch("/api/candidate/account/deletion-request"),
          );
          if (
            !profile ||
            profile.id !== authState.user.id ||
            !Array.isArray(profile.skills)
          ) {
            throw new Error(
              "The profile service returned an unexpected response.",
            );
          }
          authState.notice = "";
          authState.noticeType = "";
          renderProfileForm(profile, deletionRequest);
        } catch (error) {
          const message = displayAuthError(error);
          if (!authState.user) {
            authState.notice = message;
            authState.noticeType = "error";
            navigate("#sign-in");
            return;
          }
          renderProfileGate(
            "Profile unavailable",
            message,
            "#profile",
            "Try again",
          );
        }
      }

      async function loadCandidateOnboarding(requestedStep) {
        await sessionReady;
        if (!authState.user) {
          navigate("#sign-in");
          return;
        }
        if (authState.user.role !== "candidate") {
          renderProfileGate(
            "Candidate setup unavailable",
            "Guided setup is available for candidate accounts.",
            "#dashboard",
            "Return to workspace",
          );
          return;
        }
        profileContent.innerHTML =
          '<div class="workspace-panel" role="status">Loading your saved setup…</div>';
        try {
          const profile = await readAuthResponse(
            await authenticatedFetch("/api/candidate/profile"),
          );
          if (!profile || profile.id !== authState.user.id) {
            throw new Error("The profile service returned an unexpected response.");
          }
          renderCandidateOnboarding(profile, requestedStep);
        } catch (error) {
          renderProfileGate(
            "Setup unavailable",
            displayAuthError(error),
            "#dashboard",
            "Return to workspace",
          );
        }
      }

      function renderCandidateOnboarding(profile, requestedStep) {
        const step = Math.max(
          1,
          Math.min(5, Number(requestedStep || profile.onboardingStep || 1)),
        );
        const stepTitles = [
          "About you",
          "Career direction",
          "Experience & education",
          "Privacy & finish",
        ];
        if (step === 5) {
          profileContent.innerHTML = `${workspaceHeading("Candidate onboarding", "Your setup is saved", "You can update these details any time from your profile.")}
            <section class="workspace-panel"><h2>You're ready to explore</h2><p>Your answers and setup progress are saved to your account. Your profile remains private unless you change its visibility.</p><div class="workspace-action-list"><a class="workspace-action" href="#dashboard/profile"><span>Review your full profile, resume, and links</span><span>Open profile →</span></a><a class="workspace-action" href="#dashboard/jobs"><span>Find a published job</span><span>Explore jobs →</span></a></div></section>`;
          return;
        }

        const experience = profile.experience?.[0] || {};
        const education = profile.education?.[0] || {};
        const employmentTypes = state.jobTaxonomies.employmentTypes;
        const workplaceTypes = state.jobTaxonomies.workplaceTypes;
        const selected = (list, value) => (Array.isArray(list) ? list : []).includes(value);
        const checkboxOptions = (name, values, current) =>
          values.map((value) => `<label class="profile-checkbox"><input type="checkbox" name="${name}" value="${value}"${selected(current, value) ? " checked" : ""}> ${escapeHtml(value.replaceAll("-", " "))}</label>`).join("");
        const stepContent = {
          1: `<h2>Start with the basics</h2><p>Your name is used on your applications. Add a short introduction; you can change or expand this later.</p>
            <label class="profile-field">Display name<input name="displayName" required minlength="2" maxlength="120" value="${escapeHtml(profile.displayName || "")}"></label>
            <label class="profile-field">Professional headline<input name="headline" maxlength="160" value="${escapeHtml(profile.headline || "")}" placeholder="e.g. Product designer"></label>
            <label class="profile-field">Location<input name="location" list="profile-location-suggestions" maxlength="120" value="${escapeHtml(profile.location || "")}" placeholder="City or region"></label>
            <label class="profile-field">Short introduction<textarea name="summary" maxlength="5000" rows="4">${escapeHtml(profile.summary || "")}</textarea></label>`,
          2: `<input type="hidden" name="displayName" value="${escapeHtml(profile.displayName || "")}"><h2>Tell us what you're looking for</h2><p>Add skills, role interests, preferred locations, and salary range so job recommendations have useful context. These details stay private unless you choose otherwise.</p>
            <label class="profile-field">Skills, separated by commas<textarea name="skills" maxlength="1600" rows="3" placeholder="Research, Figma, accessibility">${escapeHtml((profile.skills || []).join(", "))}</textarea></label>
            <label class="profile-field">Desired job titles, separated by commas<textarea name="desiredJobTitles" maxlength="1200" rows="2" placeholder="Product designer, UX designer">${escapeHtml((profile.desiredJobTitles || []).join(", "))}</textarea></label>
            <label class="profile-field">Preferred job locations, separated by commas<input name="preferredLocations" maxlength="1250" value="${escapeHtml((profile.preferredLocations || []).join(", "))}" placeholder="Bengaluru, Hyderabad, Remote"><small>Up to 10 cities, regions, or “Remote”.</small></label>
            <fieldset class="profile-field full"><legend>Employment type</legend><div class="profile-checkboxes">${checkboxOptions("employmentTypes", employmentTypes, profile.employmentTypes)}</div></fieldset>
            <fieldset class="profile-field full"><legend>Work arrangement</legend><div class="profile-checkboxes">${checkboxOptions("workplaceTypes", workplaceTypes, profile.workplaceTypes)}</div></fieldset>
            <label class="profile-field">Optional minimum salary<input name="salaryMinimum" type="number" min="0" max="1000000000" step="1" value="${profile.salaryPreferences?.minimum ?? ""}"></label>
            <label class="profile-field">Optional maximum salary<input name="salaryMaximum" type="number" min="0" max="1000000000" step="1" value="${profile.salaryPreferences?.maximum ?? ""}"></label>
            <div class="profile-salary-inputs"><label class="profile-field">Currency<select name="salaryCurrency">${["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SGD"].map((currency) => `<option value="${currency}"${(profile.salaryPreferences?.currency || "INR") === currency ? " selected" : ""}>${currency}</option>`).join("")}</select></label><label class="profile-field">Pay period<select name="salaryPeriod">${["year", "month", "hour"].map((period) => `<option value="${period}"${(profile.salaryPreferences?.period || "year") === period ? " selected" : ""}>Per ${period}</option>`).join("")}</select></label></div>`,
          3: `<input type="hidden" name="displayName" value="${escapeHtml(profile.displayName || "")}"><h2>Add your background</h2><p>These details are optional. Leave a section blank to keep your current profile unchanged. You can add more entries in the full profile editor.</p>
            <fieldset class="profile-field full"><legend>Most recent experience</legend><label class="profile-field">Role<input name="experienceTitle" maxlength="120" value="${escapeHtml(experience.title || "")}"></label><label class="profile-field">Company<input name="experienceCompany" maxlength="120" value="${escapeHtml(experience.company || "")}"></label><label class="profile-field">Location<input name="experienceLocation" maxlength="120" value="${escapeHtml(experience.location || "")}"></label><div class="profile-salary-inputs"><label class="profile-field">Start month<input name="experienceStartDate" type="month" value="${escapeHtml(experience.startDate || "")}"></label><label class="profile-field">End month<input name="experienceEndDate" type="month" value="${escapeHtml(experience.endDate || "")}"></label></div><label class="profile-checkbox"><input name="experienceCurrent" type="checkbox"${experience.current ? " checked" : ""}> I currently work here</label><label class="profile-field">What you worked on<textarea name="experienceDescription" maxlength="2000" rows="3">${escapeHtml(experience.description || "")}</textarea></label></fieldset>
            <fieldset class="profile-field full"><legend>Most recent education</legend><label class="profile-field">Institution<input name="educationInstitution" maxlength="160" value="${escapeHtml(education.institution || "")}"></label><label class="profile-field">Qualification<input name="educationQualification" maxlength="120" value="${escapeHtml(education.qualification || "")}"></label><label class="profile-field">Field of study<input name="educationField" maxlength="120" value="${escapeHtml(education.fieldOfStudy || "")}"></label><div class="profile-salary-inputs"><label class="profile-field">Start month<input name="educationStartDate" type="month" value="${escapeHtml(education.startDate || "")}"></label><label class="profile-field">End month<input name="educationEndDate" type="month" value="${escapeHtml(education.endDate || "")}"></label></div></fieldset>`,
          4: `<input type="hidden" name="displayName" value="${escapeHtml(profile.displayName || "")}"><h2>Choose what to share</h2><p>Your profile and resume are private by default. These settings are optional and can be changed later.</p>
            <label class="profile-field">Profile visibility<select name="profileVisibility"><option value="private"${profile.profileVisibility === "private" ? " selected" : ""}>Private</option><option value="applications"${profile.profileVisibility === "applications" ? " selected" : ""}>Only when I apply and choose to share</option><option value="recruiters"${profile.profileVisibility === "recruiters" ? " selected" : ""}>Recruiters, according to my settings</option></select></label>
            <label class="profile-checkbox"><input name="shareProfileOnApplication" type="checkbox"${profile.shareProfileOnApplication ? " checked" : ""}> Allow profile sharing on applications (requires Applications or Recruiters visibility; choose each application separately)</label>
            <label class="profile-checkbox"><input name="publicProfileEnabled" type="checkbox"${profile.publicProfileEnabled ? " checked" : ""}> Enable my public profile</label>
            <label class="profile-checkbox"><input name="allowRecruiterContact" type="checkbox"${profile.allowRecruiterContact ? " checked" : ""}> Allow recruiters to contact me</label>
            <label class="profile-checkbox"><input name="allowRecruiterResumeAccess" type="checkbox"${profile.allowRecruiterResumeAccess ? " checked" : ""}> Allow recruiters to access my resume when eligible</label>
            <label class="profile-checkbox"><input name="applicationEmailUpdates" type="checkbox"${profile.applicationEmailUpdates !== false ? " checked" : ""}> Email me application updates</label>
            <label class="profile-checkbox"><input name="jobAlertEmails" type="checkbox"${profile.jobAlertEmails ? " checked" : ""}> Allow job-alert emails, including saved-search alerts</label>
            <p class="workspace-notice">Resume upload is optional. Add or replace a resume later from <a href="#dashboard/profile">My profile</a>; it stays private unless you choose to attach it to an application.</p>`,
        }[step];
        const progress = Math.round(((step - 1) / 4) * 100);
        profileContent.innerHTML = `${workspaceHeading("Candidate onboarding", "Build your profile step by step", "Your progress is saved to your account, so you can come back whenever you're ready.")}
          <section class="workspace-panel">
            <div class="profile-progress" role="progressbar" aria-label="Onboarding progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><div class="profile-progress-label"><strong>Step ${step} of 4 · ${stepTitles[step - 1]}</strong><strong>${progress}%</strong></div><div class="progress"><span style="width:${progress}%"></span></div></div>
            <form id="candidate-onboarding-form" data-step="${step}" data-profile-version="${escapeHtml(profile.profileVersion ?? "")}">${stepContent}
              <p class="auth-notice" id="onboarding-feedback" role="status" aria-live="polite"></p>
              <div class="profile-photo-actions">${step > 1 ? `<button class="button button-light" type="button" data-onboarding-previous="${step - 1}">Previous</button>` : ""}
                <button class="button button-light" type="submit" data-onboarding-action="later">Save and exit</button>
                ${step === 3 ? '<button class="button button-light" type="submit" data-onboarding-action="skip">Skip this step</button>' : ""}
                <button class="button button-dark" type="submit" data-onboarding-action="continue">${step === 4 ? "Finish setup" : "Save and continue"} →</button></div>
            </form>
          </section>`;
      }

      function buildOnboardingPayload(form, profile, step, savedStep = step) {
        const data = new FormData(form);
        const payload = {
          displayName: String(data.get("displayName") || "").trim(),
          onboardingStep: savedStep,
          expectedProfileVersion: form.dataset.profileVersion
            ? Number(form.dataset.profileVersion)
            : null,
        };
        if (step === 1) {
          Object.assign(payload, {
            headline: String(data.get("headline") || "").trim(),
            location: String(data.get("location") || "").trim(),
            summary: String(data.get("summary") || "").trim(),
          });
        } else if (step === 2) {
          const splitValues = (value) => [...new Set(String(value || "").split(/[,\n]/).map((item) => item.trim()).filter(Boolean))];
          const skills = splitValues(data.get("skills"));
          const desiredJobTitles = splitValues(data.get("desiredJobTitles"));
          const preferredLocations = splitValues(data.get("preferredLocations"));
          const salaryMinimum = String(data.get("salaryMinimum") || "").trim();
          const salaryMaximum = String(data.get("salaryMaximum") || "").trim();
          if (skills.length > 30 || desiredJobTitles.length > 10 || preferredLocations.length > 10) {
            throw new Error("Use up to 30 skills, 10 target roles, and 10 preferred locations.");
          }
          if (salaryMinimum && salaryMaximum && Number(salaryMinimum) > Number(salaryMaximum)) {
            throw new Error("Maximum desired salary must be at least the minimum.");
          }
          Object.assign(payload, {
            skills,
            desiredJobTitles,
            preferredLocations,
            employmentTypes: [...form.querySelectorAll('input[name="employmentTypes"]:checked')].map((input) => input.value),
            workplaceTypes: [...form.querySelectorAll('input[name="workplaceTypes"]:checked')].map((input) => input.value),
            salaryPreferences: {
              minimum: String(data.get("salaryMinimum") || "").trim()
                ? Number(data.get("salaryMinimum"))
                : null,
              maximum: String(data.get("salaryMaximum") || "").trim()
                ? Number(data.get("salaryMaximum"))
                : null,
              currency: String(data.get("salaryCurrency") || "INR"),
              period: String(data.get("salaryPeriod") || "year"),
            },
          });
        } else if (step === 3) {
          const read = (name) => String(data.get(name) || "").trim();
          const hasExperience = ["experienceTitle", "experienceCompany", "experienceStartDate", "experienceEndDate", "experienceDescription", "experienceLocation"].some((name) => read(name));
          if (hasExperience) {
            const item = {
              title: read("experienceTitle"),
              company: read("experienceCompany"),
              location: read("experienceLocation"),
              startDate: read("experienceStartDate"),
              endDate: data.get("experienceCurrent") === "on" ? "" : read("experienceEndDate"),
              current: data.get("experienceCurrent") === "on",
              description: read("experienceDescription"),
            };
            if (!item.title || !item.company || !item.startDate) {
              throw new Error("For an experience entry, add the role, company, and start month—or leave the section blank.");
            }
            const existing = Array.isArray(profile.experience) ? [...profile.experience] : [];
            payload.experience = existing.length ? [item, ...existing.slice(1)] : [item];
          }
          const hasEducation = ["educationInstitution", "educationQualification", "educationField", "educationStartDate", "educationEndDate"].some((name) => read(name));
          if (hasEducation) {
            const item = {
              institution: read("educationInstitution"),
              qualification: read("educationQualification"),
              fieldOfStudy: read("educationField"),
              startDate: read("educationStartDate"),
              endDate: read("educationEndDate"),
              description: "",
            };
            if (!item.institution || !item.qualification || !item.startDate) {
              throw new Error("For an education entry, add the institution, qualification, and start month—or leave the section blank.");
            }
            const existing = Array.isArray(profile.education) ? [...profile.education] : [];
            payload.education = existing.length ? [item, ...existing.slice(1)] : [item];
          }
        } else if (step === 4) {
          Object.assign(payload, {
            profileVisibility: String(data.get("profileVisibility") || "private"),
            shareProfileOnApplication: data.get("shareProfileOnApplication") === "on",
            publicProfileEnabled: data.get("publicProfileEnabled") === "on",
            allowRecruiterContact: data.get("allowRecruiterContact") === "on",
            allowRecruiterResumeAccess: data.get("allowRecruiterResumeAccess") === "on",
            applicationEmailUpdates: data.get("applicationEmailUpdates") === "on",
            whatsappInterviewReminders:
              data.get("whatsappInterviewReminders") === "on",
            jobAlertEmails: data.get("jobAlertEmails") === "on",
          });
        }
        const careerError = careerEntryError(
          payload.experience || [],
          payload.education || [],
        );
        if (careerError) throw new Error(careerError);
        return payload;
      }

      profileContent.addEventListener("click", (event) => {
        const previousButton = event.target.closest("[data-onboarding-previous]");
        if (previousButton) {
          void loadCandidateOnboarding(Number(previousButton.dataset.onboardingPrevious));
        }
      });

      profileContent.addEventListener("input", (event) => {
        const field = event.target;
        const form = field.closest(".candidate-application-message-form");
        if (
          !form ||
          !Object.prototype.hasOwnProperty.call(form.dataset, "retryMessage") ||
          field.value === form.dataset.retryMessage
        ) {
          return;
        }
        form.querySelector('input[name="idempotencyKey"]').value =
          crypto.randomUUID();
        delete form.dataset.retryMessage;
      });

      profileContent.addEventListener("submit", async (event) => {
        if (event.target.id !== "candidate-onboarding-form") return;
        event.preventDefault();
        const form = event.target;
        if (!form.reportValidity()) return;
        const step = Number(form.dataset.step);
        const action = event.submitter?.dataset.onboardingAction || "continue";
        const button = event.submitter;
        const feedback = form.querySelector("#onboarding-feedback");
        if (button) button.disabled = true;
        feedback.textContent = "";
        try {
          const currentProfile = action === "skip"
            ? null
            : await readAuthResponse(
                await authenticatedFetch("/api/candidate/profile"),
              );
          const payload =
            action === "skip"
              ? {
                  displayName: String(new FormData(form).get("displayName") || "").trim(),
                  onboardingStep: step + 1,
                  expectedProfileVersion: form.dataset.profileVersion
                    ? Number(form.dataset.profileVersion)
                    : null,
                }
              : buildOnboardingPayload(
                  form,
                  currentProfile,
                  step,
                  action === "continue" ? step + 1 : step,
                );
          const updated = await readAuthResponse(
            await authenticatedFetch("/api/candidate/profile", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }),
          );
          if (action === "later") navigate("#dashboard");
          else renderCandidateOnboarding(updated);
        } catch (error) {
          feedback.textContent = displayAuthError(error);
          feedback.classList.add("error");
          if (button) button.disabled = false;
        }
      });

      profileContent.addEventListener("toggle", async (event) => {
        const details = event.target.closest(
          "[data-application-history]",
        );
        if (!details?.open || details.dataset.loaded === "true") return;
        details.dataset.loaded = "loading";
        try {
          const result = await readAuthResponse(
            await employerRequest(
              `/api/employer/applications/${encodeURIComponent(details.dataset.applicationHistory)}/activity`,
            ),
          );
          details.querySelector("p").innerHTML = result.items.length
            ? result.items
                .map(
                  (item) =>
                    `<span><strong>${escapeHtml(item.action.replaceAll(".", " ").replaceAll("_", " "))}</strong>${item.actor?.displayName ? ` · ${escapeHtml(item.actor.displayName)}` : ""} · ${escapeHtml(new Date(item.createdAt).toLocaleString())}</span>`,
                )
                .join("<br>")
            : "No note or tag activity yet.";
          details.dataset.loaded = "true";
        } catch (error) {
          details.querySelector("p").textContent =
            `History unavailable: ${displayAuthError(error)}`;
          details.dataset.loaded = "false";
        }
      }, true);

      profileContent.addEventListener("submit", async (event) => {
        if (event.target.id === "employer-hiring-report-filters") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          await loadEmployerHiringReports({
            from: String(data.get("from") || ""),
            to: String(data.get("to") || ""),
            jobId: String(data.get("jobId") || ""),
          });
          return;
        }
        if (event.target.id === "username-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const result = await readAuthResponse(
              await authenticatedFetch("/api/auth/me/username", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  username: String(
                    new FormData(form).get("username") || "",
                  ).trim(),
                }),
              }),
            );
            authState.user.username = result.username;
            if (authState.user.role === "employer") {
              await loadEmployerOverview();
            } else {
              await loadCandidateProfile();
            }
            showToast("Your username and profile link were updated.");
          } catch (error) {
            showToast(
              `Username could not be updated: ${displayAuthError(error)}`,
            );
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "phone-change-request") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const result = await readAuthResponse(
              await authenticatedFetch("/api/auth/phone/change/request", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  phoneNumber: String(
                    new FormData(form).get("phoneNumber") || "",
                  ).trim(),
                }),
              }),
            );
            profileContent.querySelector("#phone-change-verify").hidden = false;
            profileContent.querySelector("#phone-change-verify input").focus();
            showToast(result.message);
          } catch (error) {
            showToast(`SMS code could not be sent: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "phone-change-verify") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const result = await readAuthResponse(
              await authenticatedFetch("/api/auth/phone/change/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  code: String(new FormData(form).get("code") || "").trim(),
                }),
              }),
            );
            await loadCandidateProfile();
            showToast(result.message);
          } catch (error) {
            showToast(
              `Mobile number could not be verified: ${displayAuthError(error)}`,
            );
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".candidate-interview-reschedule-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const values = new FormData(form);
          const date = String(values.get("date") || "").trim();
          const time = String(values.get("time") || "").trim();
          const timeZone = String(values.get("timeZone") || "").trim();
          const noteText = String(values.get("note") || "").trim();
          const note = `Suggested availability: ${date} at ${time} (${timeZone}).${noteText ? ` ${noteText}` : ""}`;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          status.textContent = "Sending your request…";
          try {
            await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/interviews/${encodeURIComponent(form.dataset.interviewId)}/response`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    response: "reschedule_requested",
                    note,
                  }),
                },
              ),
            );
            await loadCandidateInterviews();
            showToast("The hiring team has been asked to suggest a new time.");
          } catch (error) {
            status.textContent = `Your request could not be sent: ${displayAuthError(error)}`;
            status.classList.add("error");
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".candidate-application-message-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          const data = new FormData(form);
          const message = String(data.get("message") || "").trim();
          try {
            const idempotencyKey = String(
              data.get("idempotencyKey") || "",
            ).trim();
            await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/applications/records/${encodeURIComponent(form.dataset.applicationId)}/messages`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    message,
                    ...(idempotencyKey ? { idempotencyKey } : {}),
                  }),
                },
              ),
            );
            form.reset();
            form.querySelector('[name="idempotencyKey"]').value =
              crypto.randomUUID();
            button.disabled = false;
            await loadCandidateApplicationMessages(form.dataset.applicationId);
            showToast("Message sent to the hiring team.");
          } catch (error) {
            form.dataset.retryMessage = message;
            showToast(`Message could not be sent: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-application-message-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const data = new FormData(form);
            const idempotencyKey =
              form.dataset.idempotencyKey || crypto.randomUUID();
            form.dataset.idempotencyKey = idempotencyKey;
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/messages`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    message: String(data.get("message") || "").trim(),
                    idempotencyKey,
                  }),
                },
              ),
            );
            await loadEmployerApplicants(
              state.employerApplicantsPage,
              state.employerApplicantFilters,
            );
            showToast(
              "In-app message sent; the candidate has been notified in their workspace.",
            );
            delete form.dataset.idempotencyKey;
          } catch (error) {
            showToast(`Message could not be sent: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-offer-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const data = new FormData(form);
            const expiresAt = new Date(String(data.get("expiresAt") || ""));
            if (
              !Number.isFinite(expiresAt.getTime()) ||
              expiresAt.getTime() <= Date.now()
            ) {
              throw new Error("Choose an offer deadline in the future.");
            }
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/offer`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    termsSummary: String(data.get("termsSummary") || "").trim(),
                    expiresAt: expiresAt.toISOString(),
                  }),
                },
              ),
            );
            await loadEmployerApplicants(
              state.employerApplicantsPage,
              state.employerApplicantFilters,
            );
            showToast("Offer sent to the candidate.");
          } catch (error) {
            showToast(`Offer could not be sent: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches("[data-account-deletion-request]")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          const status = profileContent.querySelector(
            "#deletion-request-state",
          );
          const details = new FormData(form).get("details");
          button.disabled = true;
          status.textContent = "Submitting your request…";
          try {
            const result = await readAuthResponse(
              await authenticatedFetch(
                "/api/candidate/account/deletion-request",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    details: String(details || "").trim() || undefined,
                  }),
                },
              ),
            );
            await loadCandidateProfile();
            showToast(
              `Your deletion request is ${result.status}. An administrator will review it; no data has been deleted.`,
            );
          } catch (error) {
            status.textContent = displayAuthError(error);
          } finally {
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-company-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const status = form.querySelector('[role="status"]');
          const button = form.querySelector('[type="submit"]');
          const values = Object.fromEntries(new FormData(form).entries());
          button.disabled = true;
          status.textContent = "";
          try {
            const website = String(
              new FormData(form).get("website") || "",
            ).trim();
            values.website = website || null;
            const savedCompany = await readAuthResponse(
              await employerRequest("/api/employer/company", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(values),
              }),
            );
            status.textContent = savedCompany.verificationInvalidated
              ? "Profile saved. Company verification must be requested again because its name or website changed."
              : "Company profile saved.";
            await ensureEmployerOrganizations();
            setEmployerOrganizationSwitcher();
            await loadEmployerCompany();
            showToast(
              savedCompany.verificationInvalidated
                ? "Company profile updated. Verification must be requested again."
                : "Company profile updated.",
            );
          } catch (error) {
            status.textContent = displayAuthError(error);
          } finally {
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-company-logo-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          status.textContent = "";
          try {
            const data = new FormData();
            data.append("file", form.querySelector('[name="file"]').files[0]);
            await readAuthResponse(
              await employerRequest("/api/employer/company/logo", {
                method: "POST",
                body: data,
              }),
            );
            await loadEmployerCompany();
            showToast("Company logo updated.");
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-company-verification-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          try {
            const data = new FormData(form);
            const details = String(data.get("details") || "").trim();
            await readAuthResponse(
              await employerRequest("/api/employer/company/verification", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  legalName: String(data.get("legalName") || "").trim(),
                  registrationNumber: String(
                    data.get("registrationNumber") || "",
                  ).trim(),
                  jurisdiction: String(data.get("jurisdiction") || "").trim(),
                  evidenceUrl: String(data.get("evidenceUrl") || "").trim(),
                  details,
                }),
              }),
            );
            await loadEmployerCompany();
            showToast("Company verification request submitted.");
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-company-verification-document-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          status.textContent = "";
          try {
            const data = new FormData();
            data.append("file", form.querySelector('[name="file"]').files[0]);
            await readAuthResponse(
              await employerRequest(
                "/api/employer/company/verification/documents",
                { method: "POST", body: data },
              ),
            );
            await loadEmployerCompany();
            showToast("Verification document uploaded and scanned.");
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-job-import-form") {
          event.preventDefault();
          const form = event.target;
          const file = form.querySelector("#employer-job-csv-file").files[0];
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector("#employer-job-import-status");
          button.disabled = true;
          status.textContent = "";
          try {
            const jobs = state.employerImportJobs || parseEmployerJobCsv(await file.text());
            if (!state.employerImportValidation?.valid) {
              throw new Error("Fix the CSV validation errors before importing.");
            }
            const result = await readAuthResponse(
              await employerRequest("/api/employer/jobs/bulk", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobs }),
              }),
            );
            showToast(
              `${result.total} job draft(s) imported. Batch ${result.batchId || "completed"}.`,
            );
            await loadEmployerJobs();
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-job-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const values = {
            title: String(data.get("title") || "").trim(),
            location: String(data.get("location") || "").trim(),
            category: String(data.get("category") || "").trim() || null,
            industry: String(data.get("industry") || "").trim() || null,
            workplaceType: data.get("workplaceType"),
            employmentType: data.get("employmentType"),
            salaryMin: String(data.get("salaryMin") || "").trim()
              ? Number(data.get("salaryMin"))
              : null,
            salaryMax: String(data.get("salaryMax") || "").trim()
              ? Number(data.get("salaryMax"))
              : null,
            salaryCurrency: data.get("salaryCurrency"),
            salaryPeriod: data.get("salaryPeriod"),
            numberOfOpenings: Number(data.get("numberOfOpenings")),
            applicationDeadline:
              String(data.get("applicationDeadline") || "").trim() || null,
            experience: String(data.get("experience") || "").trim() || null,
            skills: String(data.get("skills") || "")
              .split(",")
              .map((skill) => skill.trim())
              .filter(Boolean),
            preferredSkills: String(data.get("preferredSkills") || "")
              .split(",")
              .map((skill) => skill.trim())
              .filter(Boolean),
            description: String(data.get("description") || "").trim() || null,
            applicationQuestions: String(data.get("applicationQuestions") || "")
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, index) => {
                const optional = /^\[optional\]\s*/i.test(line);
                if (optional) line = line.replace(/^\[optional\]\s*/i, "");
                let type = "text";
                let options;
                let eligibilityCheck = false;
                if (/^\[eligibility\]\s*/i.test(line)) {
                  type = "yes_no";
                  eligibilityCheck = true;
                  line = line.replace(/^\[eligibility\]\s*/i, "");
                } else if (/^\[yes\/no\]\s*/i.test(line)) {
                  type = "yes_no";
                  line = line.replace(/^\[yes\/no\]\s*/i, "");
                } else {
                  const choice = line.match(/^\[choice:([^\]]+)\]\s*/i);
                  if (choice) {
                    type = "single_choice";
                    options = choice[1].split("|").map((option) => option.trim());
                    line = line.slice(choice[0].length);
                  }
                }
                return {
                  id: `q${index + 1}`,
                  question: line.trim(),
                  required: eligibilityCheck || !optional,
                  type,
                  ...(options ? { options } : {}),
                  ...(eligibilityCheck
                    ? { eligibilityCheck: true, ineligibleAnswer: "no" }
                    : {}),
                };
              }),
            requiredDocuments: String(data.get("requiredDocuments") || "")
              .split(/\r?\n/)
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, index) => {
                const optional = /^\[optional\]\s*/i.test(line);
                return {
                  id: `d${index + 1}`,
                  label: line.replace(/^\[optional\]\s*/i, "").trim(),
                  required: !optional,
                };
              }),
          };
          const jobId = String(data.get("jobId") || "");
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          try {
            const response = await employerRequest(
              jobId
                ? `/api/employer/jobs/${encodeURIComponent(jobId)}`
                : "/api/employer/jobs",
              {
                method: jobId ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(values),
              },
            );
            const result = await readAuthResponse(response);
            const saveMessage = jobId
              ? result.reviewRequired
                ? "Changes saved. The job was paused and submitted for administrator review."
                : result.renewed && result.alertResult?.processingError
                  ? "Deadline updated and the job is live again, but alert processing failed. Check Background jobs for status."
                  : result.renewed
                    ? `Job renewed and live again. ${result.alertResult?.queued || 0} matching job alert email(s) queued${result.alertResult?.failed ? `; ${result.alertResult.failed} could not be queued` : ""}.`
                    : "Job changes saved."
              : "Job draft created.";
            showToast(
              `${saveMessage}${
                result.cancelledFeaturedPlacements
                  ? ` ${result.cancelledFeaturedPlacements} featured placement(s) were cancelled because the deadline changed; no automatic refund was issued.`
                  : ""
              }`,
            );
            await loadEmployerJobs();
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-team-invite-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const status = form.querySelector('[role="status"]');
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest("/api/employer/team/invitations", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  email: String(data.get("email") || "").trim(),
                  role: data.get("role"),
                }),
              }),
            );
            showToast("Team invitation created; email queued for delivery.");
            await loadEmployerTeam();
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-note-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/notes`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    note: String(data.get("note") || "").trim(),
                  }),
                },
              ),
            );
            await loadEmployerApplicants();
            showToast("Internal note added.");
          } catch (error) {
            showToast(`Note was not saved: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          if (event.target.matches(".employer-interview-feedback-form")) {
            event.preventDefault();
            const form = event.target;
            if (!form.reportValidity()) return;
            const data = new FormData(form);
            const scores = Object.fromEntries(
              [...data.entries()]
                .filter(([key]) => key.startsWith("score:"))
                .map(([key, value]) => [key.slice(6), Number(value)]),
            );
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            try {
              await readAuthResponse(
                await employerRequest(
                  `/api/employer/interviews/${encodeURIComponent(form.dataset.interviewId)}/feedback`,
                  {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      scores,
                      recommendation: data.get("recommendation"),
                      notes: String(data.get("notes") || "").trim(),
                      revision: Number(form.dataset.revision || 1),
                    }),
                  },
                ),
              );
              await loadEmployerApplicants();
              showToast("Interview feedback saved for your company team.");
            } catch (error) {
              showToast(`Interview feedback could not be saved: ${displayAuthError(error)}`);
              button.disabled = false;
            }
            return;
          }
          if (event.target.matches(".employer-scorecard-form")) {
            event.preventDefault();
            const form = event.target;
            if (!form.reportValidity()) return;
            const data = new FormData(form);
            const scores = Object.fromEntries(
              [...data.entries()]
                .filter(([key]) => key.startsWith("score:"))
                .map(([key, value]) => [key.slice(6), Number(value)]),
            );
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            try {
              await readAuthResponse(
                await employerRequest(
                  `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/scorecard`,
                  {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      scores,
                      recommendation: data.get("recommendation"),
                      notes: String(data.get("notes") || "").trim(),
                    }),
                  },
                ),
              );
              await loadEmployerApplicants();
              showToast("Scorecard saved for your company team.");
            } catch (error) {
              showToast(`Scorecard was not saved: ${displayAuthError(error)}`);
              button.disabled = false;
            }
            return;
          }
          return;
        }
        if (event.target.matches(".employer-tag-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/tags`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    label: String(data.get("label") || "").trim(),
                  }),
                },
              ),
            );
            await loadEmployerApplicants();
            showToast(
              savedTag?.alreadyAdded
                ? "That tag was already on this application."
                : "Candidate tag added.",
            );
          } catch (error) {
            showToast(`Tag was not saved: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-interview-reschedule-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const startsAt = parseIstDateTime(data.get("startsAt"));
            if (!Number.isFinite(startsAt.getTime()))
              throw new Error("Choose a valid interview time.");
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/interviews/${encodeURIComponent(form.dataset.interviewId)}`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    startsAt: startsAt.toISOString(),
                    durationMinutes: Number(data.get("durationMinutes") || 30),
                    interviewerUserId: Number(data.get("interviewerUserId")),
                    roundName: String(data.get("roundName") || "").trim(),
                    roundNumber: Number(data.get("roundNumber") || 1),
                    participantUserIds: data
                      .getAll("participantUserIds")
                      .map(Number),
                    meetingUrl: String(data.get("meetingUrl") || "").trim(),
                    location: String(data.get("location") || "").trim(),
                  }),
                },
              ),
            );
            await loadEmployerInterviews();
            const notices = ["Interview rescheduled. The candidate must respond again."];
            if (result.notificationStatus === "failed")
              notices.push("The candidate email could not be queued.");
            else if (result.notificationStatus === "disabled")
              notices.push("Candidate email updates are disabled.");
            if (result.calendarStatus === "failed")
              notices.push("The Google Calendar event could not be updated.");
            showToast(notices.join(" "));
          } catch (error) {
            showToast(`Interview could not be rescheduled: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-interview-form")) {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const data = new FormData(form);
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const startsAt = parseIstDateTime(data.get("startsAt"));
            if (!Number.isFinite(startsAt.getTime()))
              throw new Error("Choose a valid interview time.");
            const interview = await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/interviews`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    startsAt: startsAt.toISOString(),
                    durationMinutes: Number(data.get("durationMinutes") || 30),
                    interviewerUserId: Number(data.get("interviewerUserId")),
                    roundName: String(data.get("roundName") || "").trim(),
                    roundNumber: Number(data.get("roundNumber") || 1),
                    participantUserIds: data
                      .getAll("participantUserIds")
                      .map(Number),
                    meetingUrl:
                      String(data.get("meetingUrl") || "").trim() || undefined,
                    location:
                      String(data.get("location") || "").trim() || undefined,
                  }),
                },
              ),
            );
            await loadEmployerApplicants();
            const notices = [
              interview.notificationStatus === "failed"
                ? "The invitation email could not be queued."
                : interview.notificationStatus === "disabled"
                  ? "Candidate email updates are disabled."
                  : "The invitation email was queued.",
            ];
            if (interview.googleCalendarStatus === "failed")
              notices.push("The Google Calendar event could not be created.");
            if (interview.inAppNotificationStatus === "failed")
              notices.push("The candidate's in-app notification could not be created.");
            showToast(`Interview scheduled. ${notices.join(" ")}`);
          } catch (error) {
            showToast(
              `Interview could not be scheduled: ${displayAuthError(error)}`,
            );
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "employer-applicant-filter") {
          event.preventDefault();
          const values = new FormData(event.target);
          await loadEmployerApplicants(1, {
            q: String(values.get("q") || "").trim(),
            status: String(values.get("status") || "all"),
            jobId: String(values.get("jobId") || ""),
            assignee: String(values.get("assignee") || "all"),
            tag: String(values.get("tag") || "").trim(),
            from: String(values.get("from") || ""),
            to: String(values.get("to") || ""),
            sort: String(values.get("sort") || "newest"),
          });
          return;
        }
        if (event.target.id === "employer-bulk-status-form") {
          event.preventDefault();
          const form = event.target;
          const button = form.querySelector('[type="submit"]');
          const requestedStatus = form.elements.status.value;
          const requestedNote = String(form.elements.note.value || "").trim();
          if (requestedStatus === "rejected" && !requestedNote) {
            showToast("Enter a rejection reason for the selected applicants.");
            form.elements.note.focus();
            return;
          }
          const selected = [
            ...profileContent.querySelectorAll(
              "[data-bulk-application]:checked",
            ),
          ];
          const eligible = selected.filter((checkbox) =>
            state.employerApplicationStages
              ?.find((stage) => stage.key === checkbox.dataset.currentStatus)
              ?.transitions.includes(requestedStatus),
          );
          const skipped = selected.length - eligible.length;
          if (!eligible.length) {
            showToast(
              "None of the selected applicants can move to that stage.",
            );
            return;
          }
          if (
            !window.confirm(
              `${requestedStatus === "rejected" ? "Reject" : "Update"} ${eligible.length} selected applicant(s)${requestedStatus === "rejected" ? " and notify the candidates" : ` to ${applicationStatusLabel(requestedStatus)}`}?`,
            )
          ) {
            return;
          }
          button.disabled = true;
          try {
            const results = await Promise.allSettled(
              eligible.map(async (checkbox) => {
                const response = await employerRequest(
                  `/api/employer/applications/${encodeURIComponent(checkbox.dataset.bulkApplication)}/status`,
                  {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      status: requestedStatus,
                      note: String(form.elements.note.value || "").trim(),
                    }),
                  },
                );
                return readAuthResponse(response);
              }),
            );
            const succeeded = results.filter(
              (result) => result.status === "fulfilled",
            );
            const failed = results.filter(
              (result) => result.status === "rejected",
            );
            if (succeeded.length) {
              await loadEmployerApplicants(
                state.employerApplicantsPage,
                state.employerApplicantFilters,
              );
            } else {
              button.disabled = false;
            }
            const mailFailures = succeeded.filter(
              (result) =>
                result.status === "fulfilled" &&
                result.value.notificationStatus === "failed",
            ).length;
            showToast(
              `${succeeded.length} applicant(s) updated; ${failed.length} failed; ${skipped} skipped (invalid stage transition).${mailFailures ? ` ${mailFailures} candidate email(s) failed; check SMTP logs.` : ""}`,
            );
          } catch (error) {
            button.disabled = false;
            showToast(
              `Bulk update could not be completed: ${displayAuthError(error)}`,
            );
          }
          return;
        }
        if (event.target.id === "candidate-application-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          if (form.dataset.reviewed !== "true") return;
          const jobId = form.dataset.jobId;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          button.textContent = "Submitting…";
          status.textContent = "";
          try {
            const response = await authenticatedFetch(
              `/api/candidate/applications/${encodeURIComponent(jobId)}`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  coverLetter: String(
                    new FormData(form).get("coverLetter") || "",
                  ).trim(),
                  includeResume:
                    new FormData(form).get("includeResume") === "on",
                  shareProfile: new FormData(form).get("shareProfile") === "on",
                  answers: Object.fromEntries(
                    [
                      ...form.querySelectorAll("[data-application-question]"),
                    ].map((field) => [
                      field.dataset.applicationQuestion,
                      field.value,
                    ]),
                  ),
                  sourceAttribution: getApplicationSourceAttribution(),
                }),
              },
            );
            const application = await readAuthResponse(response);
            if (!application || String(application.jobId) !== String(jobId)) {
              throw new Error(
                "The applications service returned an unexpected response.",
              );
            }
            await loadWorkspacePage("job", jobId);
            showToast(
              "Application submitted. You can track it from Applications.",
            );
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
            button.textContent = "Confirm & submit application";
          }
          return;
        }
        if (event.target.matches(".employer-assignee-form")) {
          event.preventDefault();
          const form = event.target;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          const selectedStatus = form.elements.status.value;
          const statusNote = String(
            new FormData(form).get("note") || "",
          ).trim();
          if (selectedStatus === "rejected" && !statusNote) {
            status.textContent = "Enter a rejection reason before rejecting.";
            form.elements.note.focus();
            return;
          }
          if (
            selectedStatus === "rejected" &&
            !window.confirm("Reject this application? The candidate will be notified.")
          )
            return;
          button.disabled = true;
          status.textContent = "";
          try {
            const response = await employerRequest(
              `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/assignee`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  assigneeUserId: form.elements.assigneeUserId.value
                    ? Number(form.elements.assigneeUserId.value)
                    : null,
                }),
              },
            );
            const result = await readAuthResponse(response);
            await loadEmployerApplicants(
              state.employerApplicantsPage,
              state.employerApplicantFilters,
            );
            showToast(
              result.assigneeName
                ? `Assigned to ${result.assigneeName}.`
                : "Candidate assignment cleared.",
            );
          } catch (error) {
            status.textContent = `Assignment was not saved: ${displayAuthError(error)}`;
            button.disabled = false;
          }
          return;
        }
        if (event.target.matches(".employer-application-status-form")) {
          event.preventDefault();
          const form = event.target;
          const button = form.querySelector('[type="submit"]');
          const status = form.querySelector('[role="status"]');
          button.disabled = true;
          status.textContent = "";
          try {
            const formData = new FormData(form);
            const response = await employerRequest(
              `/api/employer/applications/${encodeURIComponent(form.dataset.applicationId)}/status`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  status: formData.get("status"),
                  note: statusNote,
                }),
              },
            );
            const result = await readAuthResponse(response);
            const filters = profileContent.querySelector(
              "#employer-applicant-filter",
            );
            const filterData = filters ? new FormData(filters) : null;
            await loadEmployerApplicants(
              1,
              filterData
                ? {
                    q: String(filterData.get("q") || "").trim(),
                    status: String(filterData.get("status") || "all"),
                    jobId: String(filterData.get("jobId") || ""),
                    assignee: String(filterData.get("assignee") || "all"),
                    tag: String(filterData.get("tag") || "").trim(),
                    from: String(filterData.get("from") || ""),
                    to: String(filterData.get("to") || ""),
                    sort: String(filterData.get("sort") || "newest"),
                  }
                : {},
            );
            if (result.notificationStatus === "queued") {
              showToast(
                "Application status updated and candidate email queued for delivery.",
              );
            } else if (result.notificationStatus === "failed") {
              showToast(
                "Application status updated, but candidate email could not be queued. Check server logs.",
              );
            } else {
              showToast(
                "Application status updated and an in-app notification was saved. Candidate email updates are disabled.",
              );
            }
          } catch (error) {
            status.textContent = displayAuthError(error);
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "change-password-form") {
          event.preventDefault();
          const form = event.target;
          if (!form.reportValidity()) return;
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            const formData = new FormData(form);
            const response = await authenticatedFetch(
              "/api/auth/change-password",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  currentPassword: formData.get("currentPassword"),
                  newPassword: formData.get("newPassword"),
                }),
              },
            );
            const result = await readAuthResponse(response);
            authState.accessToken = null;
            authState.user = null;
            updateAuthNavigation();
            authState.notice =
              result.message || "Password changed. Sign in again.";
            authState.noticeType = "";
            navigate("#sign-in");
          } catch (error) {
            profileInputError(displayAuthError(error));
            button.disabled = false;
          }
          return;
        }
        if (event.target.id === "workspace-job-search") {
          event.preventDefault();
          const formData = new FormData(event.target);
          await fetchWorkspaceJobs(
            String(formData.get("query") || "").trim(),
            String(formData.get("location") || "").trim(),
          );
          return;
        }
        if (event.target.id === "employer-candidate-search") {
          event.preventDefault();
          const formData = new FormData(event.target);
          const query = String(formData.get("query") || "").trim();
          if (event.submitter?.value === "update") {
            const searchId = event.target.dataset.editSearchId;
            const name = String(formData.get("name") || "").trim();
            if (!searchId || !name) {
              event.target.elements.namedItem("name").reportValidity();
              return;
            }
            try {
              await readAuthResponse(
                await employerRequest(
                  `/api/employer/candidate-searches/${encodeURIComponent(searchId)}`,
                  {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name,
                      query,
                      shareWithTeam: formData.get("shareWithTeam") === "on",
                      viewType: "candidate",
                    }),
                  },
                ),
              );
              delete event.target.dataset.editSearchId;
              event.target.reset();
              event.target.querySelector('[value="update"]').hidden = true;
              event.target.querySelector(
                "[data-cancel-candidate-search-edit]",
              ).hidden = true;
              showToast("Saved candidate search updated.");
              await loadEmployerCandidates(query, 1);
            } catch (error) {
              showToast(
                `Search could not be updated: ${displayAuthError(error)}`,
              );
            }
            return;
          }
          if (event.submitter?.value === "save") {
            const name = String(formData.get("name") || "").trim();
            if (!name) {
              event.target.elements.name.reportValidity();
              return;
            }
            try {
              await readAuthResponse(
                await employerRequest("/api/employer/candidate-searches", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    name,
                    query,
                    shareWithTeam: formData.get("shareWithTeam") === "on",
                    viewType: "candidate",
                  }),
                }),
              );
              showToast("Candidate search saved.");
              await loadEmployerCandidates(query, 1);
            } catch (error) {
              showToast(
                `Search could not be saved: ${displayAuthError(error)}`,
              );
            }
            return;
          }
          await loadEmployerCandidates(query, 1);
          return;
        }
        if (event.target.id !== "profile-form") return;
        event.preventDefault();
        const form = event.target;
        if (!form.reportValidity()) return;
        const formData = new FormData(form);
        const skills = String(formData.get("skills") || "")
          .split(",")
          .map((skill) => skill.trim())
          .filter(Boolean);
        const desiredJobTitles = String(formData.get("desiredJobTitles") || "")
          .split(",")
          .map((title) => title.trim())
          .filter(Boolean);
        const preferredLocations = String(
          formData.get("preferredLocations") || "",
        )
          .split(",")
          .map((location) => location.trim())
          .filter(Boolean);
        const salaryMinimum = String(formData.get("salaryMinimum") || "").trim();
        const salaryMaximum = String(formData.get("salaryMaximum") || "").trim();
        if (
          skills.length > 30 ||
          skills.some((skill) => skill.length > 50) ||
          desiredJobTitles.length > 10 ||
          desiredJobTitles.some((title) => title.length > 120) ||
          preferredLocations.length > 10 ||
          preferredLocations.some((location) => location.length > 120) ||
          (salaryMinimum && salaryMaximum && Number(salaryMinimum) > Number(salaryMaximum))
        ) {
          authState.noticeType = "error";
          authState.notice =
            "Check your profile preferences: use up to 30 skills, 10 target roles, and 10 preferred locations; the salary maximum must not be lower than the minimum.";
          const notice = profileContent.querySelector("#profile-notice");
          notice.textContent = authState.notice;
          notice.classList.add("error");
          return;
        }
        const readEntryValue = (entry, selector) =>
          entry.querySelector(selector)?.value?.trim() || "";
        const experience = [
          ...form.querySelectorAll("[data-experience-entry]"),
        ].map((entry) => ({
          title: readEntryValue(entry, '[data-exp-field="title"]'),
          company: readEntryValue(entry, '[data-exp-field="company"]'),
          location: readEntryValue(entry, '[data-exp-field="location"]'),
          startDate: readEntryValue(entry, '[data-exp-field="startDate"]'),
          endDate: readEntryValue(entry, '[data-exp-field="endDate"]'),
          current: entry.querySelector('[data-exp-field="current"]').checked,
          description: readEntryValue(entry, '[data-exp-field="description"]'),
        }));
        const education = [
          ...form.querySelectorAll("[data-education-entry]"),
        ].map((entry) => ({
          institution: readEntryValue(entry, '[data-edu-field="institution"]'),
          qualification: readEntryValue(
            entry,
            '[data-edu-field="qualification"]',
          ),
          fieldOfStudy: readEntryValue(
            entry,
            '[data-edu-field="fieldOfStudy"]',
          ),
          startDate: readEntryValue(entry, '[data-edu-field="startDate"]'),
          endDate: readEntryValue(entry, '[data-edu-field="endDate"]'),
          description: readEntryValue(entry, '[data-edu-field="description"]'),
        }));
        const certifications = [
          ...form.querySelectorAll("[data-certification-entry]"),
        ].map((entry) => ({
          name: readEntryValue(entry, '[data-cert-field="name"]'),
          issuer: readEntryValue(entry, '[data-cert-field="issuer"]'),
          issueDate: readEntryValue(entry, '[data-cert-field="issueDate"]'),
          credentialUrl: readEntryValue(
            entry,
            '[data-cert-field="credentialUrl"]',
          ),
        }));
        const careerError = careerEntryError(experience, education);
        if (careerError) {
          authState.notice = careerError;
          authState.noticeType = "error";
          const notice = profileContent.querySelector("#profile-notice");
          notice.textContent = careerError;
          notice.classList.add("error");
          return;
        }
        const saveButton = form.querySelector('[type="submit"]');
        saveButton.disabled = true;
        saveButton.textContent = "Saving profile…";
        authState.notice = "";
        try {
          const response = await authenticatedFetch("/api/candidate/profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              expectedProfileVersion: profile.profileVersion ?? null,
              displayName: String(formData.get("displayName") || "").trim(),
              headline: String(formData.get("headline") || "").trim(),
              location: String(formData.get("location") || "").trim(),
              preferredLocations,
              phone: String(formData.get("phone") || "").trim(),
              summary: String(formData.get("summary") || "").trim(),
              skills,
              desiredJobTitles,
              employmentTypes: [
                ...form.querySelectorAll(
                  'input[name="employmentTypes"]:checked',
                ),
              ].map((input) => input.value),
              workplaceTypes: [
                ...form.querySelectorAll(
                  'input[name="workplaceTypes"]:checked',
                ),
              ].map((input) => input.value),
              experience,
              education,
              certifications,
              salaryPreferences: {
                minimum: salaryMinimum ? Number(salaryMinimum) : null,
                maximum: salaryMaximum ? Number(salaryMaximum) : null,
                currency: String(formData.get("salaryCurrency") || "INR"),
                period: String(formData.get("salaryPeriod") || "year"),
              },
              profileVisibility:
                form.querySelector('input[name="profileVisibility"]:checked')
                  ?.value || "private",
              allowRecruiterContact:
                formData.get("allowRecruiterContact") === "on",
              allowRecruiterResumeAccess:
                formData.get("allowRecruiterResumeAccess") === "on",
              publicProfileEnabled:
                formData.get("publicProfileEnabled") === "on",
              resumeBuilder: {
                title: String(formData.get("resumeBuilderTitle") || "").trim(),
                summary: String(
                  formData.get("resumeBuilderSummary") || "",
                ).trim(),
                includeEmail: formData.get("resumeIncludeEmail") === "on",
                includePhone: formData.get("resumeIncludePhone") === "on",
                sectionOrder: [
                  ...form.querySelectorAll(
                    'input[name="resumeSections"]:checked',
                  ),
                ].map((input) => input.value),
              },
              links: {
                linkedin: String(formData.get("linkedin") || "").trim(),
                portfolio: String(formData.get("portfolio") || "").trim(),
                github: String(formData.get("github") || "").trim(),
              },
              shareProfileOnApplication:
                formData.get("shareProfileOnApplication") === "on",
              applicationEmailUpdates:
                formData.get("applicationEmailUpdates") === "on",
              jobAlertEmails: formData.get("jobAlertEmails") === "on",
            }),
          });
          const profile = await readAuthResponse(response);
          authState.user.displayName = profile.displayName;
          authState.notice = "Your profile was saved.";
          authState.noticeType = "";
          updateAuthNavigation();
          renderProfileForm(profile);
        } catch (error) {
          authState.notice = displayAuthError(error);
          authState.noticeType = "error";
          const notice = profileContent.querySelector("#profile-notice");
          notice.textContent = authState.notice;
          notice.classList.add("error");
          saveButton.disabled = false;
          saveButton.innerHTML =
            'Save profile <span aria-hidden="true">→</span>';
        }
      });

      profileContent.addEventListener("click", async (event) => {
        const cancelDeletionButton = event.target.closest(
          "[data-cancel-deletion-request]",
        );
        if (cancelDeletionButton) {
          cancelDeletionButton.disabled = true;
          const status = profileContent.querySelector(
            "#deletion-request-state",
          );
          status.textContent = "Cancelling your deletion request…";
          try {
            await readAuthResponse(
              await authenticatedFetch(
                "/api/candidate/account/deletion-request/cancel",
                { method: "POST" },
              ),
            );
            await loadCandidateProfile();
            showToast("Your deletion request was cancelled.");
          } catch (error) {
            status.textContent = `The request could not be cancelled: ${displayAuthError(error)}`;
            cancelDeletionButton.disabled = false;
          }
          return;
        }
        const importErrorsButton = event.target.closest(
          "[data-download-import-errors]",
        );
        if (importErrorsButton) {
          const validation = state.employerImportValidation;
          const rows = Array.isArray(validation?.rows) ? validation.rows : [];
          const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
          const csv = [
            ["CSV row", "Job title", "Errors"].map(csvCell).join(","),
            ...rows
              .filter((row) => !row.valid)
              .map((row) =>
                [
                  row.row,
                  state.employerImportJobs?.[row.row - 2]?.title || "",
                  (row.errors || []).join("; "),
                ]
                  .map(csvCell)
                  .join(","),
              ),
          ].join("\r\n");
          const url = URL.createObjectURL(
            new Blob([csv], { type: "text/csv;charset=utf-8" }),
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = "job-import-errors.csv";
          link.click();
          URL.revokeObjectURL(url);
          return;
        }
        const hiringReportButton = event.target.closest(
          "[data-download-hiring-report]",
        );
        if (hiringReportButton) {
          const report = state.employerHiringReport;
          if (!report) return;
          const csvCell = (value) => `"${String(value).replace(/"/g, '""')}"`;
          const rows = [
            ["Hiring report", "Value"],
            ["Generated at", report.generatedAt || ""],
            ["Job ID", report.filters.jobId || "All"],
            ["From", report.filters.from || "All"],
            ["To", report.filters.to || "All"],
            ["Applicants", report.conversion.applicants],
            ["Interview rate (%)", report.conversion.interviewRate],
            ["Hire rate (%)", report.conversion.hireRate],
            ["Average days to hire", report.timeToHire.averageDays ?? ""],
            ["Median days to hire", report.timeToHire.medianDays ?? ""],
            ["Time metric scope", "Among applications with a recorded hire event"],
            [],
            ["Funnel stage", "Count", "Percent of applicants"],
            ...report.funnel.map((item) => [
              item.status,
              item.count,
              item.percentOfApplicants,
            ]),
            [],
            [
              "Source",
              "Medium",
              "Campaign",
              "Applicants",
              "Interviews",
              "Interview rate (%)",
              "Hires",
              "Hire rate (%)",
              "Average days to hire",
            ],
            ...report.sourcePerformance.map((item) => [
              item.source,
              item.medium,
              item.campaign,
              item.applicants,
              item.interviews,
              item.interviewRate,
              item.hires,
              item.hireRate,
              item.averageDaysToHire ?? "",
            ]),
            [],
            ["Recruiter", "Assigned", "Open", "Hired"],
            ...report.recruiterWorkload.map((item) => [
              item.recruiter,
              item.assignedCount,
              item.openCount,
              item.hiredCount,
            ]),
            [],
            ["Interview status", "Candidate response", "Count"],
            ...report.interviewOutcomes.map((item) => [
              item.status,
              item.candidateResponse,
              item.count,
            ]),
          ];
          const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
          const url = URL.createObjectURL(
            new Blob([csv], { type: "text/csv;charset=utf-8" }),
          );
          const link = document.createElement("a");
          link.href = url;
          link.download = "hiring-report.csv";
          link.click();
          URL.revokeObjectURL(url);
          return;
        }
        const saveQuickApplyButton = event.target.closest(
          "[data-save-quick-apply]",
        );
        if (saveQuickApplyButton) {
          const form = saveQuickApplyButton.closest(
            "#candidate-application-form",
          );
          const status = form.querySelector('[role="status"]');
          saveQuickApplyButton.disabled = true;
          status.textContent = "";
          try {
            const preference = await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/applications/${encodeURIComponent(form.dataset.jobId)}/quick-apply-preference`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    includeResume:
                      form.querySelector('[name="includeResume"]').checked,
                    shareProfile:
                      form.querySelector('[name="shareProfile"]').checked,
                  }),
                },
              ),
            );
            form.dataset.quickApplySaved = "true";
            form.dataset.quickApplyResume = String(preference.includeResume);
            form.dataset.quickApplyProfile = String(preference.shareProfile);
            form.querySelector("[data-quick-apply]").hidden = false;
            saveQuickApplyButton.textContent =
              "Update saved quick-apply choices";
            status.textContent =
              "Your sharing choices are saved for this role.";
          } catch (error) {
            status.textContent = displayAuthError(error);
          } finally {
            saveQuickApplyButton.disabled = false;
          }
          return;
        }
        const quickApplyButton = event.target.closest("[data-quick-apply]");
        if (quickApplyButton) {
          const form = quickApplyButton.closest(
            "#candidate-application-form",
          );
          const status = form.querySelector('[role="status"]');
          const includeResume =
            form.querySelector('[name="includeResume"]').checked;
          const shareProfile =
            form.querySelector('[name="shareProfile"]').checked;
          if (
            form.dataset.quickApplySaved !== "true" ||
            String(includeResume) !== form.dataset.quickApplyResume ||
            String(shareProfile) !== form.dataset.quickApplyProfile
          ) {
            status.textContent =
              "Your sharing choices changed. Save them before using quick apply.";
            return;
          }
          quickApplyButton.disabled = true;
          quickApplyButton.textContent = "Submitting…";
          status.textContent = "";
          try {
            const application = await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/applications/${encodeURIComponent(form.dataset.jobId)}/quick-apply`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    sourceAttribution: getApplicationSourceAttribution(),
                  }),
                },
              ),
            );
            if (
              !application ||
              String(application.jobId) !== String(form.dataset.jobId)
            )
              throw new Error(
                "The applications service returned an unexpected response.",
              );
            await loadWorkspacePage("job", form.dataset.jobId);
            showToast(
              "Application submitted using your saved choices. You can track it from Applications.",
            );
          } catch (error) {
            status.textContent = displayAuthError(error);
            quickApplyButton.disabled = false;
            quickApplyButton.textContent =
              "Quick apply using saved choices";
          }
          return;
        }
        const documentUploadButton = event.target.closest(
          "[data-upload-application-document]",
        );
        if (documentUploadButton) {
          const form = documentUploadButton.closest(
            "#candidate-application-form",
          );
          const documentId =
            documentUploadButton.dataset.uploadApplicationDocument;
          const fileInput = [
            ...form.querySelectorAll("[data-application-document]"),
          ].find((input) => input.dataset.applicationDocument === documentId);
          const file = fileInput?.files?.[0];
          const status = [
            ...form.querySelectorAll("[data-application-document-status]"),
          ].find(
            (item) => item.dataset.applicationDocumentStatus === documentId,
          );
          if (!file) {
            status.textContent = "Choose a PDF or DOCX file first.";
            return;
          }
          const data = new FormData();
          data.append("file", file);
          documentUploadButton.disabled = true;
          status.textContent = "Scanning and uploading…";
          try {
            const response = await authenticatedFetch(
              `/api/candidate/applications/${encodeURIComponent(form.dataset.jobId)}/documents/${encodeURIComponent(documentId)}`,
              { method: "POST", body: data },
            );
            const uploaded = await readAuthResponse(response);
            status.dataset.uploaded = "true";
            status.textContent = `Uploaded: ${uploaded.fileName}`;
            fileInput.value = "";
          } catch (error) {
            delete status.dataset.uploaded;
            status.textContent = `Upload failed: ${displayAuthError(error)}`;
          } finally {
            documentUploadButton.disabled = false;
          }
          return;
        }
        const exportButton = event.target.closest(
          "[data-download-account-export]",
        );
        if (exportButton) {
          exportButton.disabled = true;
          const exportStatus = document.querySelector(
            "[data-account-export-status]",
          );
          if (exportStatus) exportStatus.textContent = "Preparing your export…";
          try {
            const response = await authenticatedFetch(
              "/api/candidate/account/export",
            );
            if (!response.ok) await readAuthResponse(response);
            if (exportStatus)
              exportStatus.textContent = "Downloading your account data…";
            const blob = await response.blob();
            const downloadUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = downloadUrl;
            link.download = "esllp-account-export.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
            if (exportStatus)
              exportStatus.textContent = "Your account data export was downloaded.";
            showToast("Your account data export was downloaded.");
          } catch (error) {
            const message = `Account export failed: ${displayAuthError(error)}`;
            if (exportStatus) exportStatus.textContent = message;
            showToast(message);
          } finally {
            exportButton.disabled = false;
          }
          return;
        }
        const employerJobsPage = event.target.closest(
          "[data-employer-jobs-page]",
        );
        if (employerJobsPage) {
          await loadEmployerJobs(
            Number(employerJobsPage.dataset.employerJobsPage),
          );
          return;
        }
        const transferOwnership = event.target.closest(
          "[data-transfer-team-ownership]",
        );
        if (transferOwnership) {
          if (
            !window.confirm(
              "Transfer company ownership to this active team member? You will become an admin.",
            )
          )
            return;
          transferOwnership.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/team/${encodeURIComponent(transferOwnership.dataset.transferTeamOwnership)}/transfer-ownership`,
                { method: "POST" },
              ),
            );
            await loadEmployerTeam();
            showToast("Company ownership transferred.");
          } catch (error) {
            showToast(`Ownership was not transferred: ${displayAuthError(error)}`);
            transferOwnership.disabled = false;
          }
          return;
        }
        const removeCompanyLogo = event.target.closest(
          "[data-remove-company-logo]",
        );
        if (removeCompanyLogo) {
          removeCompanyLogo.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest("/api/employer/company/logo", {
                method: "DELETE",
              }),
            );
            await loadEmployerCompany();
            showToast("Company logo removed.");
          } catch (error) {
            showToast(`Company logo could not be removed: ${displayAuthError(error)}`);
            removeCompanyLogo.disabled = false;
          }
          return;
        }
        const removeVerificationDocument = event.target.closest(
          "[data-remove-company-verification-document]",
        );
        if (removeVerificationDocument) {
          const reviewed =
            removeVerificationDocument.dataset.requestStatus !== "pending";
          if (
            !window.confirm(
              reviewed
                ? "Delete this retained evidence file? The review decision and history will remain."
                : "Remove this verification document from the pending request?",
            )
          )
            return;
          removeVerificationDocument.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/company/verification/documents/${encodeURIComponent(removeVerificationDocument.dataset.removeCompanyVerificationDocument)}`,
                { method: "DELETE" },
              ),
            );
            await loadEmployerCompany();
            showToast("Verification document removed.");
          } catch (error) {
            showToast(
              `Verification document could not be removed: ${displayAuthError(error)}`,
            );
            removeVerificationDocument.disabled = false;
          }
          return;
        }
        const employerJobHistory = event.target.closest(
          "[data-employer-job-history]",
        );
        if (employerJobHistory) {
          const panel = profileContent.querySelector("#employer-job-history");
          const jobId = employerJobHistory.dataset.employerJobHistory;
          const job = JSON.parse(
            profileContent.querySelector("#employer-job-form").dataset.jobs,
          ).find((item) => item.id === Number(jobId));
          if (!job || !panel) return;
          employerJobHistory.disabled = true;
          panel.dataset.jobId = String(job.id);
          panel.hidden = false;
          panel.innerHTML = `<h2>History · ${escapeHtml(job.title)}</h2><p>Loading saved revisions…</p>`;
          try {
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/jobs/${encodeURIComponent(jobId)}/revisions`,
              ),
            );
            state.employerJobRevisions.set(Number(jobId), result.items);
            panel.innerHTML = `<div class="workspace-panel-head"><div><h2>History · ${escapeHtml(job.title)}</h2><p>${result.total} saved revision(s)</p></div><button class="button" type="button" data-close-employer-job-history>Close history</button></div><p>Compare each revision with the previous snapshot. Loading a version fills the editor; saving it creates a new revision and still follows moderation.</p>${result.items.length ? jobRevisionDiffMarkup(result.items, true) : "<p>No saved revisions are available.</p>"}${result.total > result.items.length ? `<p>Showing the latest ${result.items.length} of ${result.total} revisions.</p>` : ""}`;
          } catch (error) {
            panel.innerHTML = `<h2>History · ${escapeHtml(job.title)}</h2><p class="workspace-notice error" role="alert">Job history could not be loaded: ${escapeHtml(displayAuthError(error))}</p>`;
          } finally {
            employerJobHistory.disabled = false;
          }
          return;
        }
        const closeEmployerJobHistory = event.target.closest(
          "[data-close-employer-job-history]",
        );
        if (closeEmployerJobHistory) {
          profileContent.querySelector("#employer-job-history").hidden = true;
          return;
        }
        const loadJobRevision = event.target.closest(
          "[data-load-job-revision]",
        );
        if (loadJobRevision) {
          const panel = profileContent.querySelector("#employer-job-history");
          const jobId = Number(panel.dataset.jobId);
          const revisions = state.employerJobRevisions.get(jobId) || [];
          const revision = revisions.find(
            (item) =>
              item.revisionNumber ===
              Number(loadJobRevision.dataset.loadJobRevision),
          );
          const form = profileContent.querySelector("#employer-job-form");
          const job = JSON.parse(form.dataset.jobs).find(
            (item) => item.id === jobId,
          );
          if (!revision || !job) {
            showToast("That saved job revision is no longer available.");
            return;
          }
          populateEmployerJobForm(
            form,
            { ...job, ...revision.snapshot },
            `Edit ${job.title} using revision ${revision.revisionNumber}`,
          );
          form.querySelector('[role="status"]').textContent =
            "Saving these values creates a new revision; job status is not restored.";
          panel.hidden = true;
          return;
        }
        const editEmployerJob = event.target.closest(
          "[data-edit-employer-job]",
        );
        if (editEmployerJob) {
          const form = profileContent.querySelector("#employer-job-form");
          const job = JSON.parse(form.dataset.jobs).find(
            (item) =>
              item.id === Number(editEmployerJob.dataset.editEmployerJob),
          );
          if (!job) {
            showToast("That job could not be loaded for editing.");
            return;
          }
          populateEmployerJobForm(form, job);
          return;
        }
        const publishJob = event.target.closest("[data-publish-employer-job]");
        const closeJob = event.target.closest("[data-close-employer-job]");
        if (publishJob || closeJob) {
          const button = publishJob || closeJob;
          button.disabled = true;
          try {
            const jobId =
              button.dataset.publishEmployerJob ||
              button.dataset.closeEmployerJob;
            const endpoint = publishJob
              ? `/api/employer/jobs/${encodeURIComponent(jobId)}/publish`
              : `/api/employer/jobs/${encodeURIComponent(jobId)}/close`;
            const response = await employerRequest(endpoint, {
              method: "POST",
            });
            const result = await readAuthResponse(response);
            await loadEmployerJobs();
            showToast(
              publishJob
                ? result.alreadyPublished
                  ? "This job is already published; no additional alert emails were queued."
                  : result.reviewRequired
                  ? "Job submitted for administrator review; it will be public after approval."
                  : result.alertResult?.processingError
                  ? "Job published, but job-alert processing failed. Check Background jobs for status."
                  : `Job published. ${result.alertResult?.queued || 0} matching job alert email(s) queued${result.alertResult?.failed ? `; ${result.alertResult.failed} could not be queued` : ""}.`
                : `Job closed and removed from public search.${
                    result.cancelledFeaturedPlacements
                      ? ` ${result.cancelledFeaturedPlacements} featured placement(s) were cancelled; no automatic refund was issued.`
                      : ""
                  }`,
            );
          } catch (error) {
            showToast(`Job status was not changed: ${displayAuthError(error)}`);
            button.disabled = false;
          }
          return;
        }
        const applicantsPage = event.target.closest("[data-applicants-page]");
        if (applicantsPage) {
          const filterForm = profileContent.querySelector(
            "#employer-applicant-filter",
          );
          const values = filterForm ? new FormData(filterForm) : null;
          await loadEmployerApplicants(
            Number(applicantsPage.dataset.applicantsPage),
            values
              ? {
                  q: String(values.get("q") || "").trim(),
                  status: String(values.get("status") || "all"),
                  jobId: String(values.get("jobId") || ""),
                  assignee: String(values.get("assignee") || "all"),
                  tag: String(values.get("tag") || "").trim(),
                  from: String(values.get("from") || ""),
                  to: String(values.get("to") || ""),
                  sort: String(values.get("sort") || "newest"),
                }
              : {},
          );
          return;
        }
        const loadApplicationMessages = event.target.closest(
          "[data-load-application-messages]",
        );
        if (loadApplicationMessages) {
          loadApplicationMessages.disabled = true;
          const applicationId =
            loadApplicationMessages.dataset.loadApplicationMessages;
          const page = Number(loadApplicationMessages.dataset.page || 1);
          const container = profileContent.querySelector(
            `[data-application-message-container="${applicationId}"]`,
          );
          try {
            const params = new URLSearchParams({
              page: String(page),
              limit: "25",
            });
            if (page > 1 && container?.dataset.beforeId)
              params.set("beforeId", container.dataset.beforeId);
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(applicationId)}/messages?${params}`,
              ),
            );
            const messageList = container?.querySelector(
              "[data-application-message-list]",
            );
            const markup = result.items
              .map(
                (message) =>
                  `<p><strong>${escapeHtml(message.senderName)}</strong> · ${escapeHtml(new Date(message.createdAt).toLocaleString())}<br>${escapeHtml(message.message)}</p>`,
              )
              .join("");
            if (page === 1) messageList.innerHTML = markup;
            else messageList.insertAdjacentHTML("afterbegin", markup);
            if (result.hasMore) {
              loadApplicationMessages.dataset.page = String(page + 1);
              container.dataset.beforeId = String(result.nextBeforeId || "");
              loadApplicationMessages.textContent = "Load older messages";
              loadApplicationMessages.disabled = false;
            } else {
              loadApplicationMessages.remove();
            }
          } catch (error) {
            showToast(
              `Conversation could not be loaded: ${displayAuthError(error)}`,
            );
            loadApplicationMessages.disabled = false;
          }
          return;
        }
        const loadCandidateApplicationMessagesButton = event.target.closest(
          "[data-load-candidate-application-messages]",
        );
        if (loadCandidateApplicationMessagesButton) {
          const applicationId =
            loadCandidateApplicationMessagesButton
              .closest("[data-candidate-application-messages]")
              ?.getAttribute("data-candidate-application-messages");
          if (applicationId) {
            await loadCandidateApplicationMessages(
              applicationId,
              Number(loadCandidateApplicationMessagesButton.dataset.page || 1),
            );
          }
          return;
        }
        const candidateDirectoryPage = event.target.closest(
          "[data-candidate-directory-page]",
        );
        const unlockCandidateResume = event.target.closest(
          "[data-unlock-candidate-resume]",
        );
        if (unlockCandidateResume) {
          unlockCandidateResume.disabled = true;
          try {
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/candidates/${encodeURIComponent(unlockCandidateResume.dataset.unlockCandidateResume)}/resume`,
                {
                  method: "GET",
                  headers: { Accept: "application/json" },
                },
              ),
            );
            const resumeUrl = new URL(result.resumeUrl);
            if (resumeUrl.protocol !== "https:")
              throw new Error("The resume service returned an unsafe link.");
            const link = document.createElement("a");
            link.href = resumeUrl.toString();
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = "Resume ready — open";
            unlockCandidateResume.replaceWith(link);
            showToast(
              result.newlyUnlocked
                ? "Resume unlocked; one monthly credit was used."
                : "This resume was already unlocked for this month.",
            );
          } catch (error) {
            showToast(`Resume access denied: ${displayAuthError(error)}`);
            unlockCandidateResume.disabled = false;
          }
          return;
        }
        const runCandidateSearch = event.target.closest(
          "[data-run-candidate-search]",
        );
        if (runCandidateSearch) {
          await loadEmployerCandidates(
            runCandidateSearch.dataset.runCandidateSearch || "",
            1,
          );
          return;
        }
        const editCandidateSearch = event.target.closest(
          "[data-edit-candidate-search]",
        );
        if (editCandidateSearch) {
          const form = profileContent.querySelector("#employer-candidate-search");
          form.elements.namedItem("name").value = editCandidateSearch.dataset.name;
          form.elements.namedItem("query").value = editCandidateSearch.dataset.query;
          form.elements.namedItem("shareWithTeam").checked =
            editCandidateSearch.dataset.shared === "true";
          form.dataset.editSearchId = editCandidateSearch.dataset.editCandidateSearch;
          form.querySelector('[value="update"]').hidden = false;
          form.querySelector("[data-cancel-candidate-search-edit]").hidden =
            false;
          form.scrollIntoView({ behavior: "smooth", block: "center" });
          form.elements.namedItem("name").focus();
          return;
        }
        if (
          event.target.closest("[data-cancel-candidate-search-edit]")
        ) {
          const form = profileContent.querySelector("#employer-candidate-search");
          delete form.dataset.editSearchId;
          form.reset();
          form.querySelector('[value="update"]').hidden = true;
          form.querySelector("[data-cancel-candidate-search-edit]").hidden =
            true;
          return;
        }
        const deleteCandidateSearch = event.target.closest(
          "[data-delete-candidate-search]",
        );
        if (deleteCandidateSearch) {
          deleteCandidateSearch.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/candidate-searches/${encodeURIComponent(deleteCandidateSearch.dataset.deleteCandidateSearch)}`,
                { method: "DELETE" },
              ),
            );
            await loadEmployerCandidates();
            showToast("Saved candidate search deleted.");
          } catch (error) {
            showToast(
              `Saved search could not be deleted: ${displayAuthError(error)}`,
            );
            deleteCandidateSearch.disabled = false;
          }
          return;
        }
        if (candidateDirectoryPage) {
          await loadEmployerCandidates(
            state.employerCandidateQuery,
            Number(candidateDirectoryPage.dataset.candidateDirectoryPage),
          );
          return;
        }
        const removeTag = event.target.closest("[data-remove-application-tag]");
        if (removeTag) {
          removeTag.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(removeTag.dataset.applicationId)}/tags/${encodeURIComponent(removeTag.dataset.removeApplicationTag)}`,
                { method: "DELETE" },
              ),
            );
            await loadEmployerApplicants();
          } catch (error) {
            showToast(`Tag could not be removed: ${displayAuthError(error)}`);
            removeTag.disabled = false;
          }
          return;
        }
        const saveApplicantView = event.target.closest(
          "[data-save-applicant-view]",
        );
        if (saveApplicantView) {
          const form = saveApplicantView.closest("#employer-applicant-filter");
          const name = String(new FormData(form).get("viewName") || "").trim();
          if (!name) {
            showToast("Enter a name for this applicant view.");
            form.elements.viewName.focus();
            return;
          }
          saveApplicantView.disabled = true;
          try {
            const values = Object.fromEntries(
              new FormData(form).entries(),
            );
            delete values.viewName;
            await readAuthResponse(
              await employerRequest("/api/employer/candidate-searches", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  name,
                  query: "applicant pipeline",
                  shareWithTeam: false,
                  filters: values,
                  viewType: "applicant",
                }),
              }),
            );
            showToast("Applicant filter view saved.");
          } catch (error) {
            showToast(`Applicant view could not be saved: ${displayAuthError(error)}`);
          } finally {
            saveApplicantView.disabled = false;
          }
          return;
        }
        const editNote = event.target.closest(
          "[data-edit-application-note]",
        );
        if (editNote) {
          const noteElement = editNote.closest("p");
          const currentNote = noteElement?.childNodes[0]?.textContent || "";
          const nextNote = window.prompt("Edit internal note", currentNote);
          if (nextNote === null) return;
          const note = nextNote.trim();
          if (!note) {
            showToast("A note cannot be blank.");
            return;
          }
          editNote.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(editNote.dataset.applicationId)}/notes/${encodeURIComponent(editNote.dataset.editApplicationNote)}`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ note }),
                },
              ),
            );
            await loadEmployerApplicants();
            showToast("Internal note updated.");
          } catch (error) {
            showToast(`Note could not be updated: ${displayAuthError(error)}`);
            editNote.disabled = false;
          }
          return;
        }
        const deleteNote = event.target.closest(
          "[data-delete-application-note]",
        );
        if (deleteNote) {
          if (!window.confirm("Delete this internal note?"))
            return;
          deleteNote.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(deleteNote.dataset.applicationId)}/notes/${encodeURIComponent(deleteNote.dataset.deleteApplicationNote)}`,
                { method: "DELETE" },
              ),
            );
            await loadEmployerApplicants();
            showToast("Internal note deleted.");
          } catch (error) {
            showToast(`Note could not be deleted: ${displayAuthError(error)}`);
            deleteNote.disabled = false;
          }
          return;
        }
        const acceptInvite = event.target.closest("[data-accept-team-invite]");
        if (acceptInvite) {
          acceptInvite.disabled = true;
          try {
            const response = await authenticatedFetch(
              "/api/employer/team/accept",
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  token: acceptInvite.dataset.acceptTeamInvite,
                }),
              },
            );
            const accepted = await readAuthResponse(response);
            state.employerOrganizations = [];
            state.employerOrganizationId = accepted.organizationId;
            localStorage.setItem(
              "esllp-employer-organization-id",
              String(accepted.organizationId),
            );
            navigate("#dashboard");
            showToast(`You joined ${accepted.organizationName}.`);
          } catch (error) {
            showToast(
              `Invitation could not be accepted: ${displayAuthError(error)}`,
            );
            acceptInvite.disabled = false;
          }
          return;
        }
        const revokeInvite = event.target.closest(
          "[data-revoke-team-invite]",
        );
        if (revokeInvite) {
          if (
            !window.confirm(
              "Revoke this invitation? The existing invitation link will stop working.",
            )
          )
            return;
          revokeInvite.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/team/${encodeURIComponent(revokeInvite.dataset.revokeTeamInvite)}`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ role: "removed" }),
                },
              ),
            );
            await loadEmployerTeam();
            showToast("Team invitation revoked.");
          } catch (error) {
            showToast(
              `Invitation could not be revoked: ${displayAuthError(error)}`,
            );
            revokeInvite.disabled = false;
          }
          return;
        }
        const resendInvite = event.target.closest("[data-resend-team-invite]");
        if (resendInvite) {
          resendInvite.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/team/${encodeURIComponent(resendInvite.dataset.resendTeamInvite)}/resend`,
                { method: "POST" },
              ),
            );
            await loadEmployerTeam();
            showToast(
              "A new 30-day invitation link was queued for email delivery.",
            );
          } catch (error) {
            showToast(
              `Invitation could not be resent: ${displayAuthError(error)}`,
            );
            resendInvite.disabled = false;
          }
          return;
        }
        const interviewPage = event.target.closest(
          "[data-employer-interviews-page]",
        );
        if (interviewPage) {
          await loadEmployerInterviews(
            Number(interviewPage.dataset.employerInterviewsPage),
          );
          return;
        }
        const completeInterview = event.target.closest(
          "[data-complete-interview]",
        );
        if (completeInterview) {
          completeInterview.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/interviews/${encodeURIComponent(completeInterview.dataset.completeInterview)}/complete`,
                { method: "POST" },
              ),
            );
            await loadEmployerInterviews();
            showToast("Interview marked complete. Evaluators can now submit feedback.");
          } catch (error) {
            showToast(`Interview could not be completed: ${displayAuthError(error)}`);
            completeInterview.disabled = false;
          }
          return;
        }
        const openInterviewReschedule = event.target.closest(
          "[data-open-interview-reschedule]",
        );
        if (openInterviewReschedule) {
          const form = openInterviewReschedule
            .closest(".workspace-action")
            ?.querySelector(".candidate-interview-reschedule-form");
          if (form) {
            form.hidden = false;
            openInterviewReschedule.setAttribute("aria-expanded", "true");
            form.querySelector('[name="date"]')?.focus();
          }
          return;
        }
        const cancelInterviewReschedule = event.target.closest(
          "[data-cancel-interview-reschedule]",
        );
        if (cancelInterviewReschedule) {
          const form = cancelInterviewReschedule.closest(
            ".candidate-interview-reschedule-form",
          );
          if (form) {
            form.reset();
            form.hidden = true;
            form
              .closest(".workspace-action")
              ?.querySelector("[data-open-interview-reschedule]")
              ?.focus();
          }
          return;
        }
        const candidateInterviewResponse = event.target.closest(
          "[data-candidate-interview-response]",
        );
        if (candidateInterviewResponse) {
          const response = candidateInterviewResponse.dataset.response;
          if (
            response === "declined" &&
            !window.confirm("Decline this interview invitation?")
          )
            return;
          candidateInterviewResponse.disabled = true;
          try {
            await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/interviews/${encodeURIComponent(candidateInterviewResponse.dataset.candidateInterviewResponse)}/response`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    response,
                  }),
                },
              ),
            );
            await loadCandidateInterviews();
            showToast(
              `Interview ${response}.`,
            );
          } catch (error) {
            showToast(`Your response could not be saved: ${displayAuthError(error)}`);
            candidateInterviewResponse.disabled = false;
          }
          return;
        }
        const cancelInterview = event.target.closest("[data-cancel-interview]");
        if (cancelInterview) {
          if (
            !window.confirm("Cancel this interview and notify the candidate?")
          )
            return;
          cancelInterview.disabled = true;
          try {
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/interviews/${encodeURIComponent(cancelInterview.dataset.cancelInterview)}/cancel`,
                { method: "POST" },
              ),
            );
            await loadEmployerInterviews();
            const notices = [
              result.notificationStatus === "failed"
                ? "The candidate email could not be queued."
                : result.notificationStatus === "disabled"
                  ? "Candidate email updates are disabled."
                  : "Candidate email queued for delivery.",
            ];
            if (result.calendarStatus === "failed")
              notices.push("The Google Calendar event could not be removed.");
            if (result.inAppNotificationStatus === "failed")
              notices.push("The candidate's in-app notification could not be created.");
            showToast(`Interview cancelled. ${notices.join(" ")}`);
          } catch (error) {
            showToast(
              `Interview could not be cancelled: ${displayAuthError(error)}`,
            );
            cancelInterview.disabled = false;
          }
          return;
        }
        const readNotification = event.target.closest(
          "[data-read-notification]",
        );
        if (readNotification) {
          readNotification.disabled = true;
          try {
            await readAuthResponse(
              await authenticatedFetch(
                `/api/employer/notifications/${encodeURIComponent(readNotification.dataset.readNotification)}/read`,
                { method: "PATCH" },
              ),
            );
            await loadEmployerNotifications();
          } catch (error) {
            showToast(
              `Notification could not be updated: ${displayAuthError(error)}`,
            );
            readNotification.disabled = false;
          }
          return;
        }
        const readCandidateNotification = event.target.closest(
          "[data-candidate-read-notification]",
        );
        if (readCandidateNotification) {
          readCandidateNotification.disabled = true;
          try {
            await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/notifications/${encodeURIComponent(readCandidateNotification.dataset.candidateReadNotification)}/read`,
                { method: "PATCH" },
              ),
            );
            await loadCandidateNotifications();
          } catch (error) {
            showToast(
              `Notification could not be updated: ${displayAuthError(error)}`,
            );
            readCandidateNotification.disabled = false;
          }
          return;
        }
        const markAllCandidateNotifications = event.target.closest(
          "[data-candidate-mark-all-read]",
        );
        if (markAllCandidateNotifications) {
          markAllCandidateNotifications.disabled = true;
          try {
            await readAuthResponse(
              await authenticatedFetch(
                "/api/candidate/notifications/read-all",
                { method: "PATCH" },
              ),
            );
            await loadCandidateNotifications();
          } catch (error) {
            showToast(
              `Notifications could not be marked as read: ${displayAuthError(error)}`,
            );
            markAllCandidateNotifications.disabled = false;
          }
          return;
        }
        const startSubscription = event.target.closest(
          "[data-start-subscription]",
        );
        if (startSubscription) {
          startSubscription.disabled = true;
          try {
            await loadRazorpayCheckout();
            const subscription = await readAuthResponse(
              await employerRequest("/api/employer/billing/subscribe", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  planKey: startSubscription.dataset.startSubscription,
                }),
              }),
            );
            if (typeof window.Razorpay !== "function")
              throw new Error("Razorpay checkout is unavailable.");
            const checkout = new window.Razorpay({
              key: subscription.keyId,
              subscription_id: subscription.subscriptionId,
              name: "esllp",
              description: `${subscription.planKey} employer subscription`,
              prefill: {
                name: subscription.companyName,
                email: subscription.email,
              },
              theme: { color: "#087f8c" },
              handler: async (payment) => {
                try {
                  const verified = await readAuthResponse(
                    await employerRequest("/api/employer/billing/verify", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(payment),
                    }),
                  );
                  showToast(
                    verified.active
                      ? "Subscription verified. Your plan limits are updated."
                      : "Payment received. Razorpay is finishing subscription activation; limits will update after confirmation.",
                  );
                  await loadEmployerBilling();
                } catch (error) {
                  showToast(
                    `Payment completed but subscription verification failed: ${displayAuthError(error)}`,
                  );
                }
              },
            });
            checkout.on("payment.failed", (failure) => {
              showToast(
                failure.error?.description ||
                  "Razorpay could not complete the payment.",
              );
            });
            checkout.open();
          } catch (error) {
            showToast(
              `Subscription could not be started: ${displayAuthError(error)}`,
            );
          } finally {
            if (startSubscription.isConnected)
              startSubscription.disabled = false;
          }
          return;
        }
        if (event.target.closest("[data-cancel-subscription]")) {
          const button = event.target.closest("[data-cancel-subscription]");
          if (
            !window.confirm(
              "Cancel this subscription at the end of the current billing period?",
            )
          )
            return;
          button.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest("/api/employer/billing/cancel", {
                method: "POST",
              }),
            );
            await loadEmployerBilling();
            showToast(
              "Subscription cancellation is scheduled for the renewal date.",
            );
          } catch (error) {
            showToast(
              `Subscription could not be cancelled: ${displayAuthError(error)}`,
            );
            button.disabled = false;
          }
          return;
        }
        const reviewButton = event.target.closest("[data-review-application]");
        if (reviewButton) {
          const form = reviewButton.closest("#candidate-application-form");
          if (!form?.reportValidity()) return;
          const missingDocuments = [
            ...form.querySelectorAll(
              '[data-application-document-required="true"]',
            ),
          ].filter((input) => {
            const status = [
              ...form.querySelectorAll("[data-application-document-status]"),
            ].find(
              (item) =>
                item.dataset.applicationDocumentStatus ===
                input.dataset.applicationDocument,
            );
            return status?.dataset.uploaded !== "true";
          });
          if (missingDocuments.length) {
            const status = form.querySelector(
              '[role="status"][aria-live="polite"]',
            );
            status.textContent =
              "Upload each required application document before continuing.";
            return;
          }
          const user = authState.user;
          const shareProfile = form.querySelector('[name="shareProfile"]').checked;
          const shareContact =
            form.dataset.allowContact === "true" && shareProfile;
          form.querySelector("#application-review-name").textContent =
            `${user.displayName} (your account name is always shared with this employer)`;
          form.querySelector("#application-review-email").textContent =
            shareContact
              ? user.email
              : shareProfile
                ? "Not shared (your contact setting does not allow employer contact details)."
                : "Not shared (enable profile sharing to include contact details).";
          form.querySelector("#application-review-note").textContent =
            form.querySelector("#application-cover-letter").value.trim() ||
            "No note included.";
          form.querySelector("#application-review-answers").innerHTML = [
            ...form.querySelectorAll("[data-application-question]"),
          ]
            .filter((field) => field.value.trim())
            .map(
              (field) =>
                `<p><strong>${escapeHtml(
                  field.closest("label").childNodes[0].textContent.trim(),
                )}:</strong> ${escapeHtml(field.value.trim())}</p>`,
            )
            .join("");
          form.querySelector("#application-review-resume").textContent =
            form.querySelector('[name="includeResume"]').checked
              ? "Included"
              : "Not included";
          form.querySelector("#application-review-profile").textContent =
            form.querySelector('[name="shareProfile"]').checked
              ? "Shared"
              : "Not shared";
          form.querySelector("#application-review").hidden = false;
          form.querySelector("[data-review-application]").hidden = true;
          form.querySelector("[data-confirm-application]").hidden = false;
          form.querySelector("[data-edit-application]").hidden = false;
          form.dataset.reviewed = "true";
        }
        const editButton = event.target.closest("[data-edit-application]");
        if (editButton) {
          const form = editButton.closest("#candidate-application-form");
          form.querySelector("#application-review").hidden = true;
          form.querySelector("[data-review-application]").hidden = false;
          form.querySelector("[data-confirm-application]").hidden = true;
          form.querySelector("[data-edit-application]").hidden = true;
          form.dataset.reviewed = "false";
        }
        const withdrawButton = event.target.closest(
          "[data-withdraw-application]",
        );
        if (withdrawButton) {
          if (
            !window.confirm(
              "Send a withdrawal request to the employer? You can reapply if the employer confirms and the job remains open.",
            )
          )
            return;
          withdrawButton.disabled = true;
          try {
            const response = await authenticatedFetch(
              `/api/candidate/applications/records/${encodeURIComponent(withdrawButton.dataset.withdrawApplication)}/withdraw`,
              {
                method: "POST",
              },
            );
            await readAuthResponse(response);
            await loadWorkspaceApplications(state.candidateApplicationsPage);
            showToast("Withdrawal request sent to the employer.");
          } catch (error) {
            showToast(
              `Withdrawal request could not be sent: ${displayAuthError(error)}`,
            );
            withdrawButton.disabled = false;
          }
          return;
        }
        const offerResponseButton = event.target.closest(
          "[data-offer-response]",
        );
        if (offerResponseButton) {
          const decision = offerResponseButton.dataset.offerResponse;
          if (
            !window.confirm(
              `Are you sure you want to ${decision} this offer? This response cannot be changed.`,
            )
          )
            return;
          offerResponseButton.disabled = true;
          try {
            await readAuthResponse(
              await authenticatedFetch(
                `/api/candidate/applications/records/${encodeURIComponent(offerResponseButton.dataset.applicationId)}/offer-response`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ decision }),
                },
              ),
            );
            await loadWorkspaceApplications(state.candidateApplicationsPage);
            showToast(`Offer ${decision}.`);
          } catch (error) {
            const message = displayAuthError(error);
            await loadWorkspaceApplications(state.candidateApplicationsPage);
            showToast(`Offer response could not be saved: ${message}`);
          }
          return;
        }
        const hiredButton = event.target.closest("[data-mark-hired]");
        if (hiredButton) {
          if (
            !window.confirm(
              "Confirm that this candidate has been hired? This records an employer-reported hiring outcome.",
            )
          )
            return;
          hiredButton.disabled = true;
          try {
            const result = await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(hiredButton.dataset.applicationId)}/status`,
                {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    status: "hired",
                    note: "Employer confirmed the candidate was hired.",
                  }),
                },
              ),
            );
            await loadEmployerApplicants(
              state.employerApplicantsPage,
              state.employerApplicantFilters,
            );
            if (result.notificationStatus === "failed") {
              showToast(
                "Hire recorded, but the candidate email could not be queued. Check server logs.",
              );
            } else {
              showToast("Employer-reported hire recorded.");
            }
          } catch (error) {
            showToast(
              `Hire could not be recorded: ${displayAuthError(error)}`,
            );
            hiredButton.disabled = false;
          }
          return;
        }
        const withdrawalDecision = event.target.closest(
          "[data-resolve-withdrawal]",
        );
        if (withdrawalDecision) {
          const decision = withdrawalDecision.dataset.resolveWithdrawal;
          const label =
            decision === "approve"
              ? "confirm the withdrawal"
              : "decline the withdrawal request";
          if (!window.confirm(`Are you sure you want to ${label}?`)) return;
          withdrawalDecision.disabled = true;
          try {
            await readAuthResponse(
              await employerRequest(
                `/api/employer/applications/${encodeURIComponent(withdrawalDecision.dataset.applicationId)}/withdrawal`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ decision }),
                },
              ),
            );
            await loadEmployerApplicants(
              state.employerApplicantsPage,
              state.employerApplicantFilters,
            );
            showToast(
              decision === "approve"
                ? "Withdrawal confirmed."
                : "Withdrawal request declined.",
            );
          } catch (error) {
            showToast(
              `Withdrawal request could not be resolved: ${displayAuthError(error)}`,
            );
            withdrawalDecision.disabled = false;
          }
          return;
        }
        if (event.target.closest("[data-retry-workspace-jobs]")) {
          void fetchWorkspaceJobs(
            state.workspaceJobQuery,
            state.workspaceJobLocation,
            state.workspaceJobPage,
          );
        }
        if (event.target.closest("[data-retry-saved-jobs]")) {
          void loadWorkspaceSavedJobs();
        }
        if (event.target.closest("[data-retry-applications]")) {
          void loadWorkspaceApplications();
        }
        if (event.target.closest("[data-retry-candidate-notifications]")) {
          void loadCandidateNotifications();
        }
        if (event.target.closest("[data-retry-candidate-interviews]")) {
          void loadCandidateInterviews();
        }
        const candidateJobsPage = event.target.closest(
          "[data-candidate-jobs-page]",
        );
        if (candidateJobsPage && !candidateJobsPage.disabled) {
          void fetchWorkspaceJobs(
            state.workspaceJobQuery,
            state.workspaceJobLocation,
            Number(candidateJobsPage.dataset.candidateJobsPage),
          );
        }
        const candidateApplicationsPage = event.target.closest(
          "[data-candidate-applications-page]",
        );
        if (candidateApplicationsPage && !candidateApplicationsPage.disabled) {
          void loadWorkspaceApplications(
            Number(candidateApplicationsPage.dataset.candidateApplicationsPage),
          );
        }
        const candidateNotificationsPage = event.target.closest(
          "[data-candidate-notifications-page]",
        );
        if (
          candidateNotificationsPage &&
          !candidateNotificationsPage.disabled
        ) {
          void loadCandidateNotifications(
            Number(
              candidateNotificationsPage.dataset.candidateNotificationsPage,
            ),
          );
        }
        const candidateInterviewsPage = event.target.closest(
          "[data-candidate-interviews-page]",
        );
        if (candidateInterviewsPage && !candidateInterviewsPage.disabled) {
          void loadCandidateInterviews(
            Number(candidateInterviewsPage.dataset.candidateInterviewsPage),
          );
        }
        if (event.target.closest("[data-retry-employer-applications]")) {
          void loadEmployerApplicants();
        }
        const jobLink = event.target.closest(
          '#workspace-job-results a[href^="#dashboard/job/"], #workspace-saved-jobs a[href^="#dashboard/job/"], #candidate-applications-list a[href^="#dashboard/job/"]',
        );
        if (jobLink) {
          state.dashboardJobReturn = jobLink.closest("#workspace-saved-jobs")
            ? "#dashboard/saved"
            : jobLink.closest("#candidate-applications-list")
              ? "#dashboard/applications"
              : "#dashboard/jobs";
          sessionStorage.setItem(
            "esllp-dashboard-job-return",
            state.dashboardJobReturn,
          );
        }
      });

      profileContent.addEventListener("input", (event) => {
        const form = event.target.closest("#candidate-application-form");
        if (!form || form.dataset.reviewed !== "true") return;
        form.dataset.reviewed = "false";
        form.querySelector("#application-review").hidden = true;
        form.querySelector("[data-review-application]").hidden = false;
        form.querySelector("[data-confirm-application]").hidden = true;
        form.querySelector("[data-edit-application]").hidden = true;
      });

      workspaceNav.addEventListener("click", (event) => {
        const disabledLink = event.target.closest('a[aria-disabled="true"]');
        if (disabledLink) event.preventDefault();
      });

      function showSearch(hash) {
        hideViews();
        searchView.hidden = false;
        document.body.classList.add("search-mode");
        setMainNavigationCurrent("#search");
        state.searchHash = hash;
        renderSavedSearchEditMode();
        const { query, location: place, page } = parseSearchHash(hash);
        const searchParams = new URLSearchParams(
          hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "",
        );
        [
          ["workplaceType", "#filter-workplace", "all"],
          ["employmentType", "#filter-employment", "all"],
          ["category", "#filter-category", "all"],
          ["industry", "#filter-industry", "all"],
          ["experience", "#filter-experience", "all"],
          ["company", "#filter-company", "all"],
          ["minimumSalary", "#filter-salary", "0"],
          ["maximumSalary", "#filter-salary-maximum", ""],
          ["salaryCurrency", "#filter-salary-currency", "all"],
          ["salaryPeriod", "#filter-salary-period", "all"],
          ["freshnessDays", "#filter-freshness", "all"],
          ["skill", "#filter-skill", ""],
          ["sort", "#sort-jobs", "newest"],
        ].forEach(([key, selector, defaultValue]) => {
          const value = searchParams.get(key);
          if (value) document.querySelector(selector).value = value;
          else document.querySelector(selector).value = defaultValue;
        });
        keywordInput.value = query;
        locationInput.value = place;
        document.querySelector("#results-keyword").value = query;
        document.querySelector("#results-location").value = place;
        setFilterPanelExpanded(Object.keys(currentSearchFilters()).length > 0);
        setPageMetadata("Find jobs — esllp", "", null, true);
        searchJobs(query, place, page);
      }

      function route() {
        contentRouteRequest += 1;
        const hash = currentRouteHash || "#home";
        const infoPage = hash.slice(1).split("?")[0];
        if (infoPage === "faqs" || infoPage === "blog") {
          void renderContentCollection(infoPage === "faqs" ? "faq" : "blog");
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const contentMatch = hash.match(/^#content\/([^/?]+)/);
        if (contentMatch) {
          void renderPublishedContent(decodeURIComponent(contentMatch[1]));
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (
          [
            "careers",
            "how-it-works-page",
            "employer-solutions",
            "about",
            "help",
            "contact",
            "privacy",
            "terms",
          ].includes(infoPage)
        ) {
          if (["about", "contact", "privacy", "terms"].includes(infoPage)) {
            void renderPublishedContent(infoPage, infoPage);
          } else {
            hideViews();
            renderInformationPage(infoPage);
          }
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (
          [
            "#sign-in",
            "#sign-up",
            "#employer-sign-up",
            "#forgot-password",
            "#reset-password",
            "#verify-email",
            "#resend-verification",
            "#registration-verification",
            "#registration-phone-change",
          ].some((route) => hash === route || hash.startsWith(`${route}?`))
        ) {
          hideViews();
          setMainNavigationCurrent("");
          setPageMetadata("Account access — esllp", "", null, true);
          renderAuth();
          window.scrollTo({ top: 0, behavior: "instant" });
          return;
        }
        if (hash === "#profile") {
          navigate("#dashboard/profile");
          return;
        }
        if (hash === "#dashboard" || hash.startsWith("#dashboard/")) {
          const dashboardMatch = hash.match(
            /^#dashboard(?:\/([^/]+))?(?:\/([^/]+))?/,
          );
          const page = dashboardMatch?.[1] || "overview";
          const jobId = dashboardMatch?.[2] || "";
          hideViews();
          setMainNavigationCurrent("");
          profileView.hidden = false;
          document.body.classList.add("auth-mode");
          setPageMetadata(
            `${page === "overview" ? "Overview" : page[0].toUpperCase() + page.slice(1)} — esllp`,
            "",
            null,
            true,
          );
          profileContent.innerHTML =
            '<div class="workspace-panel" role="status">Checking your sign-in and loading your workspace…</div>';
          void loadWorkspacePage(page, jobId);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        const detailMatch = hash.match(/^#job\/([^?]+)/);
        if (detailMatch) {
          if (
            currentRouteHash.startsWith("#job/") &&
            state.searchHash.startsWith("#search")
          ) {
            document.querySelector("#back-to-results").href = state.searchHash;
          }
          hideViews();
          setMainNavigationCurrent("#search");
          detailView.hidden = false;
          document.body.classList.add("detail-mode");
          setPageMetadata("Job details — esllp", "", null, true);
          void showJobDetail(decodeURIComponent(detailMatch[1]));
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        if (hash.startsWith("#search")) {
          showSearch(hash);
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        hideViews();
        setMainNavigationCurrent("");
        setPageMetadata(
          "esllp — Find work that moves you forward | Ocean edition",
          defaultPageDescription,
          "/",
        );
        if (hash !== "#home" && hash !== "#") {
          requestAnimationFrame(() =>
            document
              .querySelector(hash)
              ?.scrollIntoView({ behavior: "smooth" }),
          );
        } else {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }

      searchForm.addEventListener("submit", (event) => {
        event.preventDefault();
        navigate(makeSearchHash(keywordInput.value, locationInput.value));
      });
      document
        .querySelector("#filter-panel-toggle")
        .addEventListener("click", () => {
          const toggle = document.querySelector("#filter-panel-toggle");
          setFilterPanelExpanded(
            toggle.getAttribute("aria-expanded") !== "true",
          );
        });
      document
        .querySelector("#results-search-form")
        .addEventListener("submit", (event) => {
          event.preventDefault();
          navigate(
            makeSearchHash(
              document.querySelector("#results-keyword").value,
              document.querySelector("#results-location").value,
              currentSearchFilters(),
            ),
          );
        });

      const saveSearchDialog = document.querySelector("#save-search-dialog");
      document
        .querySelector("#save-search-open")
        .addEventListener("click", () => {
          if (authState.user?.role !== "candidate") {
            showToast("Sign in with a candidate account to save searches.");
            navigate("#sign-in");
            return;
          }
          const editing = state.editingSavedSearch;
          const terms = parseSearchHash(state.searchHash);
          const parts = [terms.query, terms.location].filter(Boolean);
          document.querySelector("#save-search-title").textContent = editing
            ? "Update saved search"
            : "Save this job search";
          document.querySelector("#save-search-submit").textContent = editing
            ? "Update search"
            : "Save search";
          document.querySelector("#saved-search-name").value =
            editing?.name || parts.join(" · ") || "My job search";
          document.querySelector(
            '#save-search-form [name="emailAlerts"]',
          ).checked = editing?.emailAlerts ?? false;
          document.querySelector("#saved-search-form-status").textContent = "";
          saveSearchDialog.showModal();
          document.querySelector("#saved-search-name").focus();
        });
      document
        .querySelector("#cancel-saved-search-edit")
        .addEventListener("click", () => {
          state.editingSavedSearch = null;
          renderSavedSearchEditMode();
        });
      document
        .querySelector("[data-close-save-search]")
        .addEventListener("click", () => saveSearchDialog.close());
      document
        .querySelector("#save-search-form")
        .addEventListener("submit", async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          if (!form.reportValidity()) return;
          const status = document.querySelector("#saved-search-form-status");
          const submit = form.querySelector('[type="submit"]');
          const terms = parseSearchHash(state.searchHash);
          const readFilter = (selector, defaultValue) => {
            const value = document.querySelector(selector).value;
            return value === defaultValue ? null : value;
          };
          const minimumSalary = readFilter("#filter-salary", "0");
          const maximumSalary = readFilter(
            "#filter-salary-maximum",
            "",
          );
          const freshnessDays = readFilter(
            "#filter-freshness",
            "all",
          );
          const body = {
            name: form.elements.name.value.trim(),
            query: terms.query,
            location: terms.location,
            workplaceType: readFilter("#filter-workplace", "all"),
            employmentType: readFilter("#filter-employment", "all"),
            category: readFilter("#filter-category", "all"),
            industry: readFilter("#filter-industry", "all"),
            skill: readFilter("#filter-skill", ""),
            experience: readFilter("#filter-experience", "all"),
            company: readFilter("#filter-company", "all"),
            minimumSalary:
              minimumSalary === null ? null : Number(minimumSalary),
            maximumSalary:
              maximumSalary === null ? null : Number(maximumSalary),
            salaryCurrency: readFilter("#filter-salary-currency", "all"),
            salaryPeriod: readFilter("#filter-salary-period", "all"),
            freshnessDays:
              freshnessDays === null ? null : Number(freshnessDays),
            sort: readFilter("#sort-jobs", "newest"),
            emailAlerts: form.elements.emailAlerts.checked,
          };
          Object.keys(body).forEach(
            (key) => body[key] === undefined && delete body[key],
          );
          submit.disabled = true;
          status.textContent = state.editingSavedSearch
            ? "Updating…"
            : "Saving…";
          try {
            const editing = state.editingSavedSearch;
            const response = await authenticatedFetch(
              editing
                ? `/api/candidate/saved-searches/${encodeURIComponent(editing.id)}`
                : "/api/candidate/saved-searches",
              {
                method: editing ? "PATCH" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              },
            );
            await readAuthResponse(response);
            saveSearchDialog.close();
            state.editingSavedSearch = null;
            renderSavedSearchEditMode();
            showToast(
              editing
                ? "Saved search updated."
                : "Search saved to your candidate workspace.",
            );
          } catch (error) {
            status.textContent = displayAuthError(error);
          } finally {
            submit.disabled = false;
          }
        });

      document.querySelectorAll("[data-search]").forEach((link) => {
        link.addEventListener("click", (event) => {
          event.preventDefault();
          navigate(makeSearchHash(link.dataset.search || "", ""));
        });
      });

      document
        .querySelectorAll(
          "#filter-workplace, #filter-employment, #filter-category, #filter-industry, #filter-skill, #filter-experience, #filter-company, #filter-salary, #filter-salary-maximum, #filter-salary-currency, #filter-salary-period, #filter-freshness, #sort-jobs",
        )
        .forEach((control) => {
          control.addEventListener("change", () => {
            const terms = parseSearchHash(state.searchHash);
            state.searchHash = makeSearchHash(
              terms.query,
              terms.location,
              currentSearchFilters(),
            );
            replaceRoute(state.searchHash);
            void searchJobs(terms.query, terms.location, 1);
          });
        });
      document.querySelector("#reset-filters").addEventListener("click", () => {
        document.querySelector("#filter-workplace").value = "all";
        document.querySelector("#filter-employment").value = "all";
        document.querySelector("#filter-category").value = "all";
        document.querySelector("#filter-industry").value = "all";
        document.querySelector("#filter-skill").value = "";
        document.querySelector("#filter-experience").value = "all";
        document.querySelector("#filter-company").value = "all";
        document.querySelector("#filter-salary").value = "0";
        document.querySelector("#filter-salary-maximum").value = "";
        document.querySelector("#filter-salary-currency").value = "all";
        document.querySelector("#filter-salary-period").value = "all";
        document.querySelector("#filter-freshness").value = "all";
        document.querySelector("#sort-jobs").value = "newest";
        setFilterPanelExpanded(false);
        const terms = parseSearchHash(state.searchHash);
        state.searchHash = makeSearchHash(terms.query, terms.location);
        replaceRoute(state.searchHash);
        void searchJobs(terms.query, terms.location, 1);
      });
      document.querySelector("#previous-page").addEventListener("click", () => {
        if (state.page > 1) {
          const terms = parseSearchHash(state.searchHash);
          const page = state.page - 1;
          state.searchHash = makeSearchHash(
            terms.query,
            terms.location,
            currentSearchFilters(),
            page,
          );
          replaceRoute(state.searchHash);
          void searchJobs(terms.query, terms.location, page);
        }
      });
      document.querySelector("#next-page").addEventListener("click", () => {
        const terms = parseSearchHash(state.searchHash);
        const pageCount = Math.ceil(state.searchTotal / state.searchLimit);
        if (state.page < pageCount) {
          const page = state.page + 1;
          state.searchHash = makeSearchHash(
            terms.query,
            terms.location,
            currentSearchFilters(),
            page,
          );
          replaceRoute(state.searchHash);
          void searchJobs(terms.query, terms.location, page);
        }
      });

      document.addEventListener("click", async (event) => {
        const shareButton = event.target.closest("[data-share-job]");
        if (shareButton) {
          const shareUrl = new URL(
            `/share/jobs/${encodeURIComponent(shareButton.dataset.shareJob)}`,
            location.origin,
          ).href;
          try {
            if (navigator.share) {
              await navigator.share({
                title:
                  document.querySelector("#detail-title")?.textContent ||
                  "Job opportunity",
                url: shareUrl,
              });
            } else if (navigator.clipboard?.writeText) {
              await navigator.clipboard.writeText(shareUrl);
              showToast("Shareable job link copied.");
            } else {
              showToast(
                "Use “Open shareable job page” to copy the job link from your browser.",
              );
            }
          } catch (error) {
            if (error?.name !== "AbortError")
              showToast(`Could not share this job: ${displayAuthError(error)}`);
          }
          return;
        }
        const editSavedSearchLink = event.target.closest(
          "[data-edit-saved-search]",
        );
        if (editSavedSearchLink) {
          event.preventDefault();
          const savedSearch = state.savedSearches.get(
            String(editSavedSearchLink.dataset.editSavedSearch),
          );
          if (!savedSearch) {
            showToast("That saved search is no longer available. Reload the list and try again.");
            return;
          }
          state.editingSavedSearch = savedSearch;
          navigate(savedSearchHash(savedSearch));
          return;
        }
        const deleteSearchButton = event.target.closest(
          "[data-delete-saved-search]",
        );
        if (deleteSearchButton) {
          deleteSearchButton.disabled = true;
          try {
            const response = await authenticatedFetch(
              `/api/candidate/saved-searches/${encodeURIComponent(deleteSearchButton.dataset.deleteSavedSearch)}`,
              { method: "DELETE" },
            );
            await readAuthResponse(response);
            await loadWorkspaceSavedSearches();
            showToast("Saved search deleted.");
          } catch (error) {
            deleteSearchButton.disabled = false;
            showToast(
              `Saved search could not be deleted: ${displayAuthError(error)}`,
            );
          }
          return;
        }
        const retrySearches = event.target.closest(
          "[data-retry-saved-searches]",
        );
        if (retrySearches) {
          await loadWorkspaceSavedSearches();
          return;
        }
        const saveButton = event.target.closest("[data-save-job]");
        if (!saveButton) return;
        const jobId = String(saveButton.dataset.saveJob);
        const ids = savedJobIds();
        const isSaved = ids.includes(jobId);
        saveButton.disabled = true;
        try {
          if (authState.user?.role === "candidate" && /^\d+$/.test(jobId)) {
            const serverHasJob = state.serverSavedJobs.has(jobId);
            const localIds = savedJobIdsFromStorage();
            if (isSaved && !serverHasJob) {
              setLocalSavedJobIds(localIds.filter((id) => id !== jobId));
            } else {
              const response = await authenticatedFetch(
                `/api/candidate/saved-jobs/${encodeURIComponent(jobId)}`,
                {
                  method: serverHasJob ? "DELETE" : "POST",
                },
              );
              await readAuthResponse(response);
              setLocalSavedJobIds(localIds.filter((id) => id !== jobId));
              await refreshCandidateSavedJobs();
            }
            if (currentRouteHash === "#dashboard/saved") {
              await loadWorkspaceSavedJobs();
            } else {
              updateSavedJobButtons();
            }
            showToast(
              isSaved
                ? "Job removed from your saved list."
                : "Job saved to your account.",
            );
          } else {
            const localIds = savedJobIdsFromStorage();
            const updated = isSaved
              ? localIds.filter((id) => id !== jobId)
              : [...localIds, jobId];
            setLocalSavedJobIds(updated);
            updateSavedJobButtons();
            if (currentRouteHash === "#dashboard/saved")
              await loadWorkspaceSavedJobs();
            showToast(
              isSaved
                ? "Job removed from this device's saved list."
                : "Job saved on this device. Sign in to sync published jobs to your account.",
            );
          }
        } catch (error) {
          showToast(
            `The job could not be ${isSaved ? "removed" : "saved"}: ${displayAuthError(error)}`,
          );
        } finally {
          if (saveButton.isConnected) saveButton.disabled = false;
        }
      });

      profileContent.addEventListener("change", async (event) => {
        if (event.target.id === "employer-job-csv-file") {
          const input = event.target;
          const form = input.closest("#employer-job-import-form");
          const preview = form.querySelector("#employer-job-import-preview");
          const button = form.querySelector('[type="submit"]');
          button.disabled = true;
          preview.textContent = "";
          const file = input.files[0];
          state.employerImportJobs = null;
          state.employerImportValidation = null;
          if (!file) return;
          if (file.size > 1_000_000) {
            preview.textContent = "Choose a CSV file no larger than 1 MB.";
            return;
          }
          try {
            const jobs = parseEmployerJobCsv(await file.text());
            const validation = await readAuthResponse(
              await employerRequest("/api/employer/jobs/bulk/validate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jobs }),
              }),
            );
            state.employerImportJobs = jobs;
            state.employerImportValidation = validation;
            const rows = validation.rows || [];
            preview.innerHTML = `<p>${validation.valid ? `${rows.length} row(s) passed server validation and are ready as private drafts.` : `${rows.filter((row) => row.valid).length} of ${rows.length} row(s) are valid. Resolve the errors before importing.`}</p><div class="table-wrap"><table class="employer-table"><thead><tr><th>CSV row</th><th>Job</th><th>Location</th><th>Validation</th></tr></thead><tbody>${rows.map((row, index) => {
              const job = jobs[index] || {};
              const errors = Array.isArray(row.errors) ? row.errors : [];
              return `<tr><td>${row.row}</td><td>${escapeHtml(job.title || "—")}</td><td>${escapeHtml(job.location || "—")}</td><td>${row.valid ? '<span class="employer-pill">Ready</span>' : `<ul>${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul>`}<details><summary>View row data</summary><dl>${Object.entries(job).map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(Array.isArray(value) ? value.join(" | ") : value)}</dd>`).join("")}</dl></details></td></tr>`;
            }).join("")}</tbody></table></div>${validation.valid ? "" : '<button class="button" type="button" data-download-import-errors>Download row errors</button>'}`;
            button.disabled = !validation.valid;
          } catch (error) {
            preview.textContent = displayAuthError(error);
            state.employerImportJobs = null;
            state.employerImportValidation = null;
          }
          return;
        }
        const selectedApplications = event.target.closest(
          "[data-bulk-application]",
        );
        if (selectedApplications) {
          const selected = [
            ...profileContent.querySelectorAll(
              "[data-bulk-application]:checked",
            ),
          ];
          const form = profileContent.querySelector(
            "#employer-bulk-status-form",
          );
          const button = form?.querySelector('[type="submit"]');
          const targetStatus = form?.elements.status.value;
          const eligibleCount = selected.filter((checkbox) =>
            state.employerApplicationStages
              ?.find((stage) => stage.key === checkbox.dataset.currentStatus)
              ?.transitions.includes(targetStatus),
          ).length;
          if (button) button.disabled = eligibleCount === 0;
          const status = profileContent.querySelector("#bulk-status-selection");
          if (status)
            status.textContent = `${selected.length} selected · ${eligibleCount} can move to ${applicationStatusLabel(targetStatus)}`;
          return;
        }
        if (
          event.target.matches(
            "#employer-bulk-status-form select[name='status']",
          )
        ) {
          profileContent
            .querySelector("[data-bulk-application]")
            ?.dispatchEvent(new Event("change", { bubbles: true }));
          return;
        }
        const alertToggle = event.target.closest("[data-saved-search-alert]");
        if (!alertToggle) return;
        alertToggle.disabled = true;
        try {
          const response = await authenticatedFetch(
            `/api/candidate/saved-searches/${encodeURIComponent(alertToggle.dataset.savedSearchAlert)}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ emailAlerts: alertToggle.checked }),
            },
          );
          await readAuthResponse(response);
          showToast(
            alertToggle.checked
              ? "Instant alerts enabled."
              : "Instant alerts paused.",
          );
        } catch (error) {
          alertToggle.checked = !alertToggle.checked;
          showToast(
            `Alert preference could not be saved: ${displayAuthError(error)}`,
          );
        } finally {
          alertToggle.disabled = false;
        }
      });

      const menuButton = document.querySelector(".mobile-toggle");
      const mainNav = document.querySelector("#main-nav");
      const closeMobileNav = (restoreFocus = false) => {
        mainNav.classList.remove("open");
        menuButton.setAttribute("aria-expanded", "false");
        menuButton.setAttribute("aria-label", "Open navigation");
        menuButton.textContent = "☰";
        if (restoreFocus) menuButton.focus();
      };
      menuButton.addEventListener("click", () => {
        const isOpen = menuButton.getAttribute("aria-expanded") === "true";
        if (isOpen) {
          closeMobileNav();
          return;
        }
        menuButton.setAttribute("aria-expanded", "true");
        menuButton.setAttribute("aria-label", "Close navigation");
        menuButton.textContent = "×";
        mainNav.classList.add("open");
      });
      document.addEventListener("keydown", (event) => {
        if (
          event.key === "Escape" &&
          menuButton.getAttribute("aria-expanded") === "true"
        ) {
          closeMobileNav(true);
        }
      });
      document.addEventListener("click", (event) => {
        if (
          menuButton.getAttribute("aria-expanded") === "true" &&
          !mainNav.contains(event.target) &&
          !menuButton.contains(event.target)
        ) {
          closeMobileNav();
        }
      });
      mainNav.querySelectorAll("a").forEach((link) =>
        link.addEventListener("click", () => {
          closeMobileNav();
        }),
      );
      document.querySelectorAll(".brand").forEach((link) =>
        link.addEventListener("click", (event) => {
          event.preventDefault();
          navigate("#home");
        }),
      );

      updateAuthNavigation();
      sessionReady = restoreSession();
      void loadJobTaxonomiesWithStatus();
      void loadHomepageDiscovery();
      void loadHomepageEmployers();
      document.addEventListener("click", (event) => {
        if (event.defaultPrevented || !(event.target instanceof Element)) return;
        const applicationLink = event.target.closest(
          "[data-return-job-application]",
        );
        if (applicationLink) {
          sessionStorage.setItem(
            "esllp-pending-application-job",
            applicationLink.dataset.returnJobApplication,
          );
        }
        const jobLink = event.target.closest(
          'a.result-open[href^="/share/jobs/"]',
        );
        if (
          jobLink &&
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        ) {
          const jobId = jobLink.pathname.match(/^\/share\/jobs\/(\d+)$/)?.[1];
          if (jobId) {
            event.preventDefault();
            navigate(`#job/${encodeURIComponent(jobId)}`);
            return;
          }
        }
        const link = event.target.closest('a[href^="#"]');
        const hash = link?.getAttribute("href");
        if (!hash || hash === "#" || hash === "#main-content") return;
        event.preventDefault();
        navigate(hash);
      });
      window.addEventListener("popstate", () => {
        currentRouteHash = routeHashFromLocation();
        route();
      });
      route();
      void loadAnnouncementBanner().catch(() => {
        showToast("The published announcement could not be loaded.");
      });
      void loadFeaturedJobs();
