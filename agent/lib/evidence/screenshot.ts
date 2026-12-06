import { randomBytes } from "node:crypto";
import { put } from "@vercel/blob";
import type { EvidenceScreenshot } from "../factory/types.js";

/**
 * Runtime-side visual verification screenshot upload.
 *
 * Reads PNG bytes directly from the reviewer sandbox via `readBinaryFile` and
 * uploads them to Vercel Blob from the app runtime so Blob credentials never
 * enter any sandbox environment.
 */

export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;

const PNG_MAGIC = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const SAFE_PATH = /^\/(?:tmp|workspace)\/[A-Za-z0-9._/-]+\.png$/;

export interface ScreenshotSandboxReader {
  readonly readBinaryFile: (options: {
    readonly path: string;
    readonly signal?: AbortSignal;
  }) => PromiseLike<Uint8Array | null>;
}

export interface ScreenshotUploadDependencies {
  readonly putBlob?: (
    pathname: string,
    body: Buffer,
    options: {
      readonly access: "public" | "private";
      readonly addRandomSuffix: false;
      readonly contentType: "image/png";
      readonly token?: string;
    }
  ) => Promise<{ readonly url: string }>;
}

/** Validate that a sandbox screenshot path stays inside `/tmp` or `/workspace` and ends in `.png`. */
export function isSafeScreenshotPath(path: string): boolean {
  return SAFE_PATH.test(path) && !path.includes("..");
}

/** Verify standard 8-byte PNG signature. */
export function isPngBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < PNG_MAGIC.byteLength) {
    return false;
  }
  return PNG_MAGIC.every((byte, index) => bytes[index] === byte);
}

/** Read a PNG screenshot from the reviewer sandbox and upload it to Vercel Blob. */
export async function uploadScreenshotEvidence(
  params: {
    readonly caption: string;
    readonly path: string;
    readonly rootSessionId: string;
    readonly route: string;
    readonly sandbox: ScreenshotSandboxReader;
    readonly signal?: AbortSignal;
  },
  deps: ScreenshotUploadDependencies = {}
): Promise<EvidenceScreenshot> {
  if (!isSafeScreenshotPath(params.path)) {
    throw new Error(
      `Invalid screenshot path '${params.path}'. Expected a .png file inside /tmp or /workspace with no traversal.`
    );
  }

  const bytes = await params.sandbox.readBinaryFile({
    path: params.path,
    signal: params.signal,
  });
  if (!bytes || bytes.byteLength === 0) {
    throw new Error(`Screenshot file not found or empty at '${params.path}'.`);
  }
  if (bytes.byteLength > MAX_SCREENSHOT_BYTES) {
    throw new Error(
      `Screenshot exceeds ${MAX_SCREENSHOT_BYTES} byte limit (${bytes.byteLength} bytes).`
    );
  }
  if (!isPngBytes(bytes)) {
    throw new Error(`File at '${params.path}' is not a valid PNG image.`);
  }

  const safeSession = params.rootSessionId.replace(/[^A-Za-z0-9_-]/g, "_");
  const slug =
    params.route
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "root";
  const suffix = randomBytes(6).toString("hex");
  const pathname = `evidence/${safeSession}/${slug}-${suffix}.png`;

  const upload =
    deps.putBlob ?? ((key, body, options) => put(key, body, options));

  const evidenceToken =
    process.env.EVIDENCE_READ_WRITE_TOKEN ??
    process.env.EVIDENCE_BLOB_READ_WRITE_TOKEN;
  const preferredAccess =
    process.env.FACTORY_EVIDENCE_BLOB_ACCESS === "private"
      ? "private"
      : "public";

  let stored: { readonly url: string };
  try {
    stored = await upload(pathname, Buffer.from(bytes), {
      access: preferredAccess,
      addRandomSuffix: false,
      contentType: "image/png",
      ...(evidenceToken ? { token: evidenceToken } : {}),
    });
  } catch (error) {
    if (preferredAccess === "private") {
      throw error;
    }
    stored = await upload(pathname, Buffer.from(bytes), {
      access: "private",
      addRandomSuffix: false,
      contentType: "image/png",
    });
  }

  return {
    caption: params.caption,
    route: params.route,
    url: stored.url,
  };
}
