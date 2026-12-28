import { BadRequestException } from "@nestjs/common";

export const candidateDocumentMaximumBytes = 8 * 1024 * 1024;
export const candidatePdfMimeType = "application/pdf";
export const candidateDocxMimeType =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export interface ValidatedCandidateDocument {
  mimeType: typeof candidatePdfMimeType | typeof candidateDocxMimeType;
  extension: "pdf" | "docx";
}

export function validateCandidateDocument(
  file: Uint8Array,
  mimeType: string,
  originalName: string,
): ValidatedCandidateDocument {
  if (file.byteLength > candidateDocumentMaximumBytes) {
    throw new BadRequestException("Documents must be no larger than 8 MB.");
  }

  const buffer = Buffer.from(file);
  const normalizedName = originalName.toLowerCase();
  const isPdf =
    buffer.subarray(0, 5).toString("ascii") === "%PDF-" &&
    (mimeType === candidatePdfMimeType || normalizedName.endsWith(".pdf"));
  const isDocx =
    buffer.subarray(0, 4).toString("ascii") === "PK\u0003\u0004" &&
    (mimeType === candidateDocxMimeType || normalizedName.endsWith(".docx"));

  if (isPdf) return { mimeType: candidatePdfMimeType, extension: "pdf" };
  if (isDocx) {
    validateDocxArchive(buffer);
    return { mimeType: candidateDocxMimeType, extension: "docx" };
  }

  throw new BadRequestException("Documents must be valid PDF or DOCX files.");
}

export function validateDocxArchive(buffer: Buffer): void {
  const endSignature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const minimumEndOffset = Math.max(0, buffer.length - 65_557);
  const endOffset = buffer.lastIndexOf(
    endSignature,
    Math.max(0, buffer.length - 22),
  );
  if (
    endOffset < minimumEndOffset ||
    endOffset + 22 > buffer.length
  ) {
    throw new BadRequestException("The DOCX archive is invalid.");
  }

  const diskNumber = buffer.readUInt16LE(endOffset + 4);
  const directoryDiskNumber = buffer.readUInt16LE(endOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(endOffset + 8);
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const directorySize = buffer.readUInt32LE(endOffset + 12);
  const directoryOffset = buffer.readUInt32LE(endOffset + 16);
  const commentLength = buffer.readUInt16LE(endOffset + 20);
  if (
    diskNumber !== 0 ||
    directoryDiskNumber !== 0 ||
    entriesOnDisk !== entryCount ||
    entryCount === 0 ||
    entryCount > 500 ||
    directorySize === 0xffffffff ||
    directoryOffset === 0xffffffff ||
    directoryOffset + directorySize > endOffset ||
    endOffset + 22 + commentLength > buffer.length
  ) {
    throw new BadRequestException(
      "The DOCX archive is too large or uses an unsupported format.",
    );
  }

  let offset = directoryOffset;
  let expandedBytes = 0;
  let foundDocument = false;
  for (let index = 0; index < entryCount; index += 1) {
    if (
      offset + 46 > directoryOffset + directorySize ||
      buffer.readUInt32LE(offset) !== 0x02014b50
    ) {
      throw new BadRequestException("The DOCX archive is invalid.");
    }

    const flags = buffer.readUInt16LE(offset + 8);
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const entryCommentLength = buffer.readUInt16LE(offset + 32);
    const startDisk = buffer.readUInt16LE(offset + 34);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nextOffset =
      offset + 46 + nameLength + extraLength + entryCommentLength;
    if (
      flags & 1 ||
      ![0, 8].includes(compressionMethod) ||
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localHeaderOffset === 0xffffffff ||
      startDisk !== 0 ||
      nextOffset > directoryOffset + directorySize ||
      uncompressedSize > 8 * 1024 * 1024 ||
      compressedSize > buffer.length ||
      localHeaderOffset + 30 > directoryOffset ||
      buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new BadRequestException(
        "The DOCX archive is encrypted, oversized, or invalid.",
      );
    }

    const name = buffer
      .subarray(offset + 46, offset + 46 + nameLength)
      .toString("utf8");
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const localNameStart = localHeaderOffset + 30;
    const dataStart = localNameStart + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (
      name.split(/[\\/]/).includes("..") ||
      localNameLength !== nameLength ||
      !buffer
        .subarray(localNameStart, localNameStart + localNameLength)
        .equals(buffer.subarray(offset + 46, offset + 46 + nameLength)) ||
      dataEnd > directoryOffset
    ) {
      throw new BadRequestException("The DOCX archive contains an invalid path.");
    }

    expandedBytes += uncompressedSize;
    if (expandedBytes > 24 * 1024 * 1024) {
      throw new BadRequestException(
        "The DOCX expands beyond the supported size limit.",
      );
    }
    if (name === "word/document.xml") foundDocument = true;
    offset = nextOffset;
  }

  if (offset !== directoryOffset + directorySize || !foundDocument) {
    throw new BadRequestException("The DOCX archive has no valid document body.");
  }
}
