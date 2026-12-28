export type SalaryPreferenceMatch = "not-set" | "overlap" | "unknown" | "incompatible";

type SalaryPreferences = {
  minimum?: number;
  maximum?: number;
  currency?: string;
  period?: string;
};

type JobSalary = {
  salaryMin?: number | null;
  salaryMax?: number | null;
  salaryCurrency?: string | null;
  salaryPeriod?: string | null;
};

export function matchSalaryPreference(
  job: JobSalary,
  preferences: SalaryPreferences = {},
): SalaryPreferenceMatch {
  const hasPreference =
    typeof preferences.minimum === "number" ||
    typeof preferences.maximum === "number";
  if (!hasPreference) return "not-set";

  const hasDisclosedSalary =
    job.salaryMin !== null &&
    job.salaryMin !== undefined ||
    job.salaryMax !== null &&
    job.salaryMax !== undefined;
  if (!hasDisclosedSalary) return "unknown";

  if (
    (preferences.currency && preferences.currency !== job.salaryCurrency) ||
    (preferences.period && preferences.period !== job.salaryPeriod)
  ) {
    return "incompatible";
  }

  if (
    typeof preferences.minimum === "number" &&
    typeof job.salaryMax === "number" &&
    job.salaryMax < preferences.minimum
  ) {
    return "incompatible";
  }
  if (
    typeof preferences.maximum === "number" &&
    typeof job.salaryMin === "number" &&
    job.salaryMin > preferences.maximum
  ) {
    return "incompatible";
  }

  return typeof job.salaryMin === "number" &&
    typeof job.salaryMax === "number"
    ? "overlap"
    : "unknown";
}

function normalizeLocation(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function locationParts(value: string): string[] {
  return value
    .split(/[,;|/]+/)
    .map(normalizeLocation)
    .filter(Boolean);
}

export function matchesCandidateLocation(
  jobLocation: string,
  workplaceType: string,
  preferredLocations: string[],
  currentLocation: string,
): boolean {
  const preferences = preferredLocations.length
    ? preferredLocations
    : [currentLocation];
  if (!preferences.some((value) => value.trim())) return true;

  const jobParts = new Set(locationParts(jobLocation));
  return preferences.some((preference) => {
    const normalized = normalizeLocation(preference);
    if (!normalized) return false;
    if (normalized === "remote") return workplaceType === "remote";
    return jobParts.has(normalized);
  });
}
