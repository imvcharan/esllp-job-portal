import { Worker } from "node:worker_threads";

const maximumConcurrentParses = 2;
const parseTimeoutMs = 15_000;
let activeParses = 0;

const workerSource = `
const { parentPort, workerData } = require("node:worker_threads");
(async () => {
  let parser;
  try {
    if (workerData.mimeType === "application/pdf") {
      parser = require("pdf-parse");
    } else {
      parser = require("mammoth");
    }
  } catch (error) {
    parentPort.postMessage({
      executionError: true,
      error: error instanceof Error ? error.message : "Unknown parser error",
    });
    return;
  }
  try {
    const buffer = Buffer.from(workerData.file);
    const text = workerData.mimeType === "application/pdf"
      ? (await parser(buffer, { max: 50 })).text
      : (await parser.extractRawText({ buffer })).value;
    parentPort.postMessage({ text });
  } catch (error) {
    parentPort.postMessage({
      error: error instanceof Error ? error.message : "Unknown parser error",
    });
  }
})();
`;

export class ResumeParserBusyError extends Error {
  constructor() {
    super("Resume parsing is busy. Please try again shortly.");
    this.name = "ResumeParserBusyError";
  }
}

export class ResumeParserTimeoutError extends Error {
  constructor() {
    super("Resume parsing exceeded its time limit.");
    this.name = "ResumeParserTimeoutError";
  }
}

export class ResumeDocumentParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeDocumentParseError";
  }
}

export class ResumeParserExecutionError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ResumeParserExecutionError";
  }
}

export async function parseResumeInWorker(
  file: Uint8Array,
  mimeType: string,
): Promise<string> {
  if (activeParses >= maximumConcurrentParses) {
    throw new ResumeParserBusyError();
  }

  activeParses += 1;
  try {
    const transferableFile = Uint8Array.from(file);
    return await new Promise<string>((resolve, reject) => {
      const worker = new Worker(workerSource, {
        eval: true,
        workerData: { file: transferableFile, mimeType },
        transferList: [transferableFile.buffer],
        resourceLimits: {
          maxOldGenerationSizeMb: 128,
          maxYoungGenerationSizeMb: 32,
          stackSizeMb: 4,
        },
      });
      let settled = false;
      const finish = (error?: Error, text?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error) reject(error);
        else if (text !== undefined) resolve(text);
        else reject(new Error("Resume parser returned no text."));
      };
      const timeout = setTimeout(() => {
        finish(new ResumeParserTimeoutError());
        void worker.terminate();
      }, parseTimeoutMs);

      worker.once(
        "message",
        (result: {
          text?: string;
          error?: string;
          executionError?: boolean;
        }) => {
        if (typeof result.text === "string") {
          finish(undefined, result.text);
        } else if (result.executionError) {
          finish(
            new ResumeParserExecutionError(
              "The resume parser could not be initialized.",
              { cause: new Error(result.error || "Parser dependency unavailable.") },
            ),
          );
        } else {
          finish(
            new ResumeDocumentParseError(
              result.error || "The resume document could not be parsed.",
            ),
          );
        }
        },
      );
      worker.once(
        "error",
        (error) =>
          finish(
            new ResumeParserExecutionError(
              "The resume parser could not run.",
              { cause: error },
            ),
          ),
      );
      worker.once("exit", (code) => {
        if (!settled) {
          finish(
            new ResumeParserExecutionError(
              `Resume parser exited unexpectedly (${code}).`,
            ),
          );
        }
      });
    });
  } finally {
    activeParses -= 1;
  }
}
