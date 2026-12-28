export interface SkillGapAnalysis {
  requiredSkills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  coveragePercent: number | null;
  preferredSkills: string[];
  matchedPreferredSkills: string[];
  missingPreferredSkills: string[];
  preferredCoveragePercent: number | null;
}

export interface InterviewQuestionDraft {
  criterion: string;
  question: string;
  rubric: string;
}

export interface JobDescriptionInput {
  title: string;
  description?: string | null;
  skills?: string[];
  preferredSkills?: string[];
  salaryMin?: number | null;
  salaryMax?: number | null;
}

export interface AssistanceSuggestion {
  code: string;
  message: string;
}

const skillAliases = new Map<string, string>([
  ["js", "javascript"],
  ["javascript", "javascript"],
  ["ts", "typescript"],
  ["typescript", "typescript"],
  ["node js", "node.js"],
  ["nodejs", "node.js"],
  ["node.js", "node.js"],
  ["postgres", "postgresql"],
  ["postgresql", "postgresql"],
  ["react js", "react"],
  ["reactjs", "react"],
  ["react.js", "react"],
]);

const relatedRoleTitles = new Map<string, string[]>([
  ["software engineer", ["Software Developer"]],
  ["software developer", ["Software Engineer"]],
  ["backend engineer", ["Backend Developer", "API Engineer"]],
  ["backend developer", ["Backend Engineer", "API Engineer"]],
  ["frontend engineer", ["Frontend Developer", "UI Engineer"]],
  ["frontend developer", ["Frontend Engineer", "UI Engineer"]],
  ["data engineer", ["Analytics Engineer"]],
  ["product designer", ["UX Designer"]],
  ["ux designer", ["Product Designer"]],
]);

function normalizedSkill(value: string): string {
  const normalized = value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
  return skillAliases.get(normalized) ?? normalized;
}

export function skillMatchVariants(value: string): string[] {
  const canonical = normalizedSkill(value);
  return Array.from(
    new Set([
      canonical,
      ...Array.from(skillAliases.entries())
        .filter(([, target]) => target === canonical)
        .map(([alias]) => alias),
    ]),
  );
}

function uniqueSkills(skills: string[]): string[] {
  const unique = new Map<string, string>();
  for (const skill of skills.map((value) => value.trim()).filter(Boolean)) {
    const key = normalizedSkill(skill);
    if (!unique.has(key)) unique.set(key, skill);
  }
  return Array.from(unique.values());
}

export function analyzeSkillGap(
  candidateSkills: string[],
  requiredSkills: string[],
  preferredSkills: string[] = [],
): SkillGapAnalysis {
  const required = uniqueSkills(requiredSkills);
  const requiredKeys = new Set(required.map(normalizedSkill));
  const preferred = uniqueSkills(preferredSkills).filter(
    (skill) => !requiredKeys.has(normalizedSkill(skill)),
  );
  const candidateSkillKeys = new Set(
    candidateSkills.map(normalizedSkill).filter(Boolean),
  );
  const matchedSkills = required.filter((skill) =>
    candidateSkillKeys.has(normalizedSkill(skill)),
  );
  const missingSkills = required.filter(
    (skill) => !candidateSkillKeys.has(normalizedSkill(skill)),
  );
  const matchedPreferredSkills = preferred.filter((skill) =>
    candidateSkillKeys.has(normalizedSkill(skill)),
  );
  const missingPreferredSkills = preferred.filter(
    (skill) => !candidateSkillKeys.has(normalizedSkill(skill)),
  );
  return {
    requiredSkills: required,
    matchedSkills,
    missingSkills,
    coveragePercent:
      required.length === 0
        ? null
        : Math.round((matchedSkills.length / required.length) * 100),
    preferredSkills: preferred,
    matchedPreferredSkills,
    missingPreferredSkills,
    preferredCoveragePercent:
      preferred.length === 0
        ? null
        : Math.round((matchedPreferredSkills.length / preferred.length) * 100),
  };
}

export function resumeImprovementSuggestions(profile: {
  headline?: string;
  summary?: string;
  skills?: string[];
  experience?: Array<{ title?: string; description?: string }>;
  education?: Array<{ qualification?: string; institution?: string }>;
}): AssistanceSuggestion[] {
  const suggestions: AssistanceSuggestion[] = [];
  if (!profile.headline?.trim()) {
    suggestions.push({
      code: "headline",
      message: "Add a concise role headline that reflects your current goals.",
    });
  }
  if ((profile.summary?.trim().length ?? 0) < 80) {
    suggestions.push({
      code: "summary",
      message:
        "Consider adding a short professional summary. Include only experience and achievements you can support.",
    });
  }
  if (!profile.skills?.length) {
    suggestions.push({
      code: "skills",
      message:
        "Add skills you can demonstrate; review extracted resume skills before adding them.",
    });
  }
  if (
    profile.experience?.some(
      (entry) => entry.title?.trim() && !entry.description?.trim(),
    )
  ) {
    suggestions.push({
      code: "experience-details",
      message:
        "Where accurate, add a brief description of your contribution to each role.",
    });
  }
  if (
    profile.education?.some(
      (entry) =>
        Boolean(entry.qualification?.trim()) !==
        Boolean(entry.institution?.trim()),
    )
  ) {
    suggestions.push({
      code: "education-details",
      message:
        "Complete both the qualification and institution where that information is available.",
    });
  }
  return suggestions;
}

export function reviewJobDescription(
  job: JobDescriptionInput,
): AssistanceSuggestion[] {
  const description = job.description?.trim() ?? "";
  const sections: Array<[string, RegExp, string]> = [
    [
      "responsibilities",
      /\b(responsibilities|what you(?:'|’)ll do|duties)\b/i,
      "Describe the role's day-to-day responsibilities.",
    ],
    [
      "requirements",
      /\b(requirements|qualifications|what you(?:'|’)ll bring|must.have)\b/i,
      "Separate essential qualifications from preferred ones.",
    ],
    [
      "conditions",
      /\b(benefits|compensation|what we offer|work environment)\b/i,
      "Explain compensation, benefits, or working conditions that apply.",
    ],
  ];
  const suggestions = sections
    .filter(([, pattern]) => !pattern.test(description))
    .map(([code, , message]) => ({ code, message }));
  if (description.length < 300) {
    suggestions.push({
      code: "specificity",
      message:
        "Add enough role-specific detail for candidates to assess the opportunity.",
    });
  }
  if (!job.skills?.length) {
    suggestions.push({
      code: "skills",
      message:
        "List only skills that are genuinely needed for this role, and distinguish required from preferred skills in the description.",
    });
  }
  if (job.salaryMin == null && job.salaryMax == null) {
    suggestions.push({
      code: "compensation",
      message:
        "Consider adding a salary range and pay period so candidates can assess fit.",
    });
  }
  return suggestions;
}

export function interviewQuestionDrafts(
  title: string,
  requiredSkills: string[],
  preferredSkills: string[] = [],
): InterviewQuestionDraft[] {
  const role = title.trim() || "this role";
  const questions: InterviewQuestionDraft[] = [
    {
      criterion: "Role motivation and relevant experience",
      question: `What interests you about ${role}, and which parts of your experience are most relevant?`,
      rubric:
        "Look for a specific connection to the role and concrete, relevant examples; do not score personal circumstances.",
    },
    {
      criterion: "Problem solving",
      question: `Describe a work challenge relevant to ${role}. What options did you consider, and what did you learn?`,
      rubric:
        "Look for clear reasoning, alternatives considered, and reflection; assess the answer against the same standard for every candidate.",
    },
  ];
  const skills = [
    ...requiredSkills.map((value) => ({ value, type: "Required" })),
    ...preferredSkills.map((value) => ({ value, type: "Preferred" })),
  ];
  for (const { value, type } of skills) {
    const skill = value.trim();
    if (!skill) continue;
    questions.push({
      criterion: `${type}: ${skill}`,
      question: `Tell us about a project where you used ${skill}. What was your contribution, and what tradeoffs did you consider?`,
      rubric:
        `Look for a specific example of applying ${skill}, the candidate's own contribution, and evidence of the outcome; do not infer proficiency from job title alone.`,
    });
    if (questions.length >= 5) break;
  }
  return questions;
}

export function jobDescriptionOutline(title: string): string {
  const role = title.trim() || "[Job title]";
  return [
    `${role}`,
    "",
    "Role overview",
    "[Explain why this role exists and what success looks like.]",
    "",
    "Responsibilities",
    "[List the main duties and outcomes. Use clear, specific language.]",
    "",
    "Required qualifications",
    "[List only essential skills and experience.]",
    "",
    "Preferred qualifications",
    "[List optional qualifications separately, or remove this section.]",
    "",
    "Compensation and working conditions",
    "[Add the salary range, pay period, location/workplace arrangement, and benefits that apply.]",
  ].join("\n");
}

export function candidateSearchSuggestions(profile: {
  desiredJobTitles?: string[];
  skills?: string[];
}): Array<{ label: string; query: string }> {
  const roleSuggestions = (profile.desiredJobTitles ?? []).flatMap((title) => {
    const normalized = title.trim().toLocaleLowerCase().replace(/\s+/g, " ");
    return [title, ...(relatedRoleTitles.get(normalized) ?? [])];
  });
  const canonicalSkillSuggestions = (profile.skills ?? []).map((skill) => {
    const canonical = normalizedSkill(skill);
    const display = new Map([
      ["javascript", "JavaScript"],
      ["typescript", "TypeScript"],
      ["node.js", "Node.js"],
      ["postgresql", "PostgreSQL"],
      ["react", "React"],
    ]).get(canonical);
    return display && display.toLocaleLowerCase() !== skill.trim().toLocaleLowerCase()
      ? display
      : skill;
  });
  const values = [...roleSuggestions, ...canonicalSkillSuggestions]
    .map((value) => value.trim())
    .filter(Boolean);
  const unique = new Map<string, string>();
  for (const value of values) {
    const key = normalizedSkill(value);
    if (!unique.has(key)) unique.set(key, value);
  }
  return Array.from(unique.values())
    .slice(0, 8)
    .map((value) => ({ label: value, query: value }));
}
