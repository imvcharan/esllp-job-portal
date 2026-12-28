const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  InternalServerErrorException,
  ServiceUnavailableException,
} = require("@nestjs/common");
const {
  CandidateFileStorageService,
} = require("../dist/users/candidate-file-storage.service.js");

async function withStorageEnvironment(callback) {
  const previous = {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: process.env.SUPABASE_CANDIDATE_BUCKET,
    fetch: global.fetch,
  };
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test-key";
  process.env.SUPABASE_CANDIDATE_BUCKET = "candidate-private";
  try {
    await callback();
  } finally {
    if (previous.url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined)
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previous.key;
    if (previous.bucket === undefined)
      delete process.env.SUPABASE_CANDIDATE_BUCKET;
    else process.env.SUPABASE_CANDIDATE_BUCKET = previous.bucket;
    global.fetch = previous.fetch;
  }
}

function createStorage(status = "clean") {
  return new CandidateFileStorageService({
    query: async () =>
      status ? [{ status, contentType: "application/pdf" }] : [],
  });
}

test("private signed links require a clean scan and validate the provider URL", async () => {
  await withStorageEnvironment(async () => {
    global.fetch = async (url) => {
      if (String(url).endsWith("/bucket/candidate-private")) {
        return new Response(JSON.stringify({ public: false }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          signedURL:
            "/object/sign/candidate-private/42/resume/current.pdf?token=short-lived",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const url = await createStorage().createSignedUrl("42/resume/current.pdf");
    assert.equal(
      url,
      "https://project.supabase.co/storage/v1/object/sign/candidate-private/42/resume/current.pdf?token=short-lived",
    );

    global.fetch = async (url) => {
      if (String(url).endsWith("/bucket/candidate-private")) {
        return new Response(JSON.stringify({ public: false }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          signedURL:
            "https://attacker.example/storage/v1/object/sign/candidate-private/42/resume/current.pdf?token=stolen",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    await assert.rejects(
      createStorage().createSignedUrl("42/resume/current.pdf"),
      InternalServerErrorException,
    );
  });
});

test("pending and unknown scan states never produce a signed file link", async () => {
  await withStorageEnvironment(async () => {
    let signedLinkRequested = false;
    global.fetch = async (url) => {
      if (String(url).endsWith("/bucket/candidate-private")) {
        return new Response(JSON.stringify({ public: false }), {
          status: 200,
        });
      }
      signedLinkRequested = true;
      return new Response("{}", { status: 200 });
    };
    for (const scanStatus of ["pending", null]) {
      await assert.rejects(
        createStorage(scanStatus).createSignedUrl("42/resume/current.pdf"),
        ServiceUnavailableException,
      );
    }
    assert.equal(signedLinkRequested, false);
  });
});

test("uploads and signed links fail closed when the bucket is public", async () => {
  await withStorageEnvironment(async () => {
    let objectRequestMade = false;
    global.fetch = async (url) => {
      if (String(url).endsWith("/bucket/candidate-private")) {
        return new Response(JSON.stringify({ public: true }), {
          status: 200,
        });
      }
      objectRequestMade = true;
      return new Response("unexpected", { status: 200 });
    };

    await assert.rejects(
      createStorage().upload(
        "42/resume/new.pdf",
        "application/pdf",
        Buffer.from("%PDF-test"),
      ),
      ServiceUnavailableException,
    );
    await assert.rejects(
      createStorage().createSignedUrl("42/resume/current.pdf"),
      ServiceUnavailableException,
    );
    assert.equal(objectRequestMade, false);
  });
});

test("storage health reports a public candidate bucket as not ready", async () => {
  await withStorageEnvironment(async () => {
    global.fetch = async () =>
      new Response(JSON.stringify({ public: true }), { status: 200 });
    const status = await createStorage().operationalStatus();

    assert.equal(status.bucketPrivate, false);
    assert.equal(status.ready, false);
  });
});

test("account export reads only clean private files and returns their content type", async () => {
  await withStorageEnvironment(async () => {
    global.fetch = async (url) => {
      assert.match(
        String(url),
        /\/storage\/v1\/object\/candidate-private\/42\/resume\/current\.pdf$/,
      );
      return new Response(Buffer.from("resume contents"), {
        status: 200,
        headers: { "Content-Length": "15" },
      });
    };
    const result = await createStorage().downloadForExport(
      "42/resume/current.pdf",
    );

    assert.equal(result.data.toString(), "resume contents");
    assert.equal(result.contentType, "application/pdf");
  });
});

test("account export refuses files until the security scan is clean", async () => {
  await withStorageEnvironment(async () => {
    let downloadRequested = false;
    global.fetch = async () => {
      downloadRequested = true;
      return new Response("not scanned", { status: 200 });
    };

    await assert.rejects(
      createStorage("pending").downloadForExport("42/resume/current.pdf"),
      ServiceUnavailableException,
    );
    assert.equal(downloadRequested, false);
  });
});
