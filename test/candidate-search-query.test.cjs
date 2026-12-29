const assert = require("node:assert/strict");
const { test } = require("node:test");
const { BadRequestException } = require("@nestjs/common");
const {
  compileCandidateSearchQuery,
} = require("../dist/employers/candidate-search-query.js");

test("candidate Boolean search compiles terms into parameterized SQL", () => {
  const compiled = compileCandidateSearchQuery(
    'Python AND ("data engineer" OR analyst) NOT junior',
  );
  assert.ok(compiled);
  assert.match(compiled.expression, / AND /);
  assert.match(compiled.expression, / OR /);
  assert.match(compiled.expression, /NOT/);
  assert.match(compiled.expression, /current_resume\.parsed_text/);
  assert.match(
    compiled.expression,
    /profile\.allow_recruiter_resume_access = true/,
  );
  assert.match(compiled.rankExpression, /CASE WHEN/);
  assert.doesNotMatch(compiled.expression, /Python|analyst|junior/);
  assert.deepEqual(Object.values(compiled.parameters), [
    "%Python%",
    "%data engineer%",
    "%analyst%",
    "%junior%",
  ]);
});

test("candidate Boolean search treats adjacent terms as AND and escapes wildcards", () => {
  const compiled = compileCandidateSearchQuery("Java data_analyst");
  assert.ok(compiled);
  assert.match(compiled.expression, / AND /);
  assert.deepEqual(Object.values(compiled.parameters), [
    "%Java%",
    "%data\\_analyst%",
  ]);
});

test("candidate Boolean search rejects malformed expressions", () => {
  for (const query of ["AND Python", "Python OR", "(Python AND Java"]) {
    assert.throws(
      () => compileCandidateSearchQuery(query),
      BadRequestException,
    );
  }
  assert.equal(compileCandidateSearchQuery("   "), null);
});

test("candidate Boolean search rejects unmatched quotes", () => {
  assert.throws(
    () => compileCandidateSearchQuery('Python AND "data engineer'),
    /Close each quoted search phrase/,
  );
});

test("candidate Boolean search supports escaped quotes", () => {
  const compiled = compileCandidateSearchQuery(
    'Python AND "data \\"engineer\\""',
  );
  assert.ok(compiled);
  assert.deepEqual(Object.values(compiled.parameters), [
    "%Python%",
    '%data "engineer"%',
  ]);
});

test("candidate Boolean search rejects excessive nesting", () => {
  assert.throws(
    () =>
      compileCandidateSearchQuery(
        `${"(".repeat(11)}Python${")".repeat(11)}`,
      ),
    /nested more than 10/,
  );
});
