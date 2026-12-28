const assert = require("node:assert/strict");
const { test } = require("node:test");
const { BadRequestException } = require("@nestjs/common");
const {
  candidatePdfMimeType,
  candidateDocxMimeType,
  validateCandidateDocument,
} = require("../dist/users/candidate-document-validation.js");

test("candidate documents accept a PDF signature and normalize its MIME type", () => {
  const result = validateCandidateDocument(
    Buffer.from("%PDF-1.7\nfixture"),
    "application/octet-stream",
    "resume.pdf",
  );

  assert.deepEqual(result, {
    mimeType: candidatePdfMimeType,
    extension: "pdf",
  });
});

test("candidate document validation rejects mismatched and oversized files", () => {
  assert.throws(
    () =>
      validateCandidateDocument(
        Buffer.from("not a PDF"),
        candidatePdfMimeType,
        "resume.pdf",
      ),
    BadRequestException,
  );
  assert.throws(
    () =>
      validateCandidateDocument(
        Buffer.alloc(8 * 1024 * 1024 + 1),
        candidatePdfMimeType,
        "resume.pdf",
      ),
    BadRequestException,
  );
});

test("candidate document validation rejects DOCX files without a valid archive", () => {
  assert.throws(
    () =>
      validateCandidateDocument(
        Buffer.from("PK\u0003\u0004not a zip archive"),
        candidateDocxMimeType,
        "resume.docx",
      ),
    BadRequestException,
  );
});
