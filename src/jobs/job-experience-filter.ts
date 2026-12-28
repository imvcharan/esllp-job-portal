export type JobExperienceLevel = "early" | "mid" | "senior";

const maximumYearsExpression = (column: string) =>
  `COALESCE((substring(${column} from '\\d+\\D+(\\d+)'))::int, CASE WHEN ${column} ILIKE '%+%' THEN 2147483647 ELSE (substring(${column} from '\\d+'))::int END)`;

export function jobExperienceFilterSql(
  column: string,
  level: JobExperienceLevel,
): string {
  const maximumYears = maximumYearsExpression(column);
  if (level === "early") return `${maximumYears} <= 2`;
  if (level === "mid") return `${maximumYears} >= 3 AND ${maximumYears} <= 4`;
  return `${maximumYears} >= 5`;
}

export function matchesJobExperienceLevel(
  experience: string | null | undefined,
  level: JobExperienceLevel,
): boolean {
  if (!experience) return false;
  const range = experience.match(/\d+\D+(\d+)/);
  const single = experience.match(/\d+/);
  const maximumYears = range
    ? Number(range[1])
    : experience.includes("+")
      ? Number.POSITIVE_INFINITY
      : single
        ? Number(single[0])
        : null;

  if (maximumYears === null) return false;
  if (level === "early") return maximumYears <= 2;
  if (level === "mid") return maximumYears >= 3 && maximumYears <= 4;
  return maximumYears >= 5;
}
