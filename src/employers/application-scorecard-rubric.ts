export const APPLICATION_SCORECARD_CRITERIA = [
  "Skills",
  "Experience",
  "Communication",
  "Role fit",
] as const;

export function normalizeScorecardScores(
  scores: Record<string, number>,
): Record<string, number> | null {
  const keys = Object.keys(scores);
  if (
    keys.length !== APPLICATION_SCORECARD_CRITERIA.length ||
    APPLICATION_SCORECARD_CRITERIA.some(
      (criterion) =>
        !Object.prototype.hasOwnProperty.call(scores, criterion) ||
        !Number.isInteger(scores[criterion]) ||
        scores[criterion] < 1 ||
        scores[criterion] > 5,
    )
  ) {
    return null;
  }
  return Object.fromEntries(
    APPLICATION_SCORECARD_CRITERIA.map((criterion) => [
      criterion,
      scores[criterion],
    ]),
  );
}
