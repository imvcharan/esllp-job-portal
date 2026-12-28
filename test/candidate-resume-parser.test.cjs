const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  ResumeDocumentParseError,
  ResumeParserExecutionError,
  parseResumeInWorker,
} = require("../dist/users/candidate-resume-parser.js");
const {
  ServiceUnavailableException,
  BadRequestException,
} = require("@nestjs/common");
const parser = require("../dist/users/candidate-resume-parser.js");
const {
  CandidateProfileService,
} = require("../dist/users/candidate-profile.service.js");
const JSZip = require("jszip");

const docxMimeType =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

test("resume parser isolates and rejects a malformed PDF", async () => {
  await assert.rejects(
    parseResumeInWorker(Buffer.from("%PDF-invalid"), "application/pdf"),
    ResumeDocumentParseError,
  );
});

test("resume parser extracts selectable text from a DOCX", async () => {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Resume parser test</w:t></w:r></w:p></w:body></w:document>',
  );
  const document = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });

  assert.match(await parseResumeInWorker(document, docxMimeType), /Resume parser test/);
});

test("resume parser execution failures are reported as temporary service errors", async () => {
  const originalParser = parser.parseResumeInWorker;
  parser.parseResumeInWorker = async () => {
    throw new ResumeParserExecutionError("Worker startup failed.");
  };
  try {
    const service = new CandidateProfileService({}, {}, {}, {}, {}, {}, {});
    await assert.rejects(
      service.extractResumeText(Buffer.from("%PDF-test"), "application/pdf"),
      ServiceUnavailableException,
    );
  } finally {
    parser.parseResumeInWorker = originalParser;
  }
});

test("unparseable documents remain client errors", async () => {
  const originalParser = parser.parseResumeInWorker;
  parser.parseResumeInWorker = async () => {
    throw new ResumeDocumentParseError("Invalid document structure.");
  };
  try {
    const service = new CandidateProfileService({}, {}, {}, {}, {}, {}, {});
    await assert.rejects(
      service.extractResumeText(Buffer.from("%PDF-test"), "application/pdf"),
      BadRequestException,
    );
  } finally {
    parser.parseResumeInWorker = originalParser;
  }
});
