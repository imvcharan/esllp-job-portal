import { CandidateProfile } from "./candidate-profile.entity";

function normalizeCareerText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function matchesRoleTitle(candidateTitle: string, jobTitle: string): boolean {
  const candidate = ` ${normalizeCareerText(candidateTitle)} `;
  const job = ` ${normalizeCareerText(jobTitle)} `;
  return candidate.trim().length > 0 &&
    job.trim().length > 0 &&
    (candidate.includes(job) || job.includes(candidate));
}

export function matchesCareerEvidence(
  profile: Pick<CandidateProfile, "education" | "certifications">,
  jobDetails: string,
): boolean {
  const details = ` ${normalizeCareerText(jobDetails)} `;
  const evidence = [
    ...(profile.education ?? []).flatMap((entry) => [
      entry.qualification,
      entry.fieldOfStudy,
    ]),
    ...(profile.certifications ?? []).map((entry) => entry.name),
  ]
    .map(normalizeCareerText)
    .filter((value) => value.length >= 3);

  return evidence.some((value) => details.includes(` ${value} `));
}
