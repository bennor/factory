import { describe, expect, test, vi } from "vitest";
import {
  isPngBytes,
  isSafeScreenshotPath,
  MAX_SCREENSHOT_BYTES,
  uploadScreenshotEvidence,
} from "#lib/evidence/screenshot.js";

const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

describe("screenshot evidence validation", () => {
  test("accepts .png paths inside /tmp and /workspace and rejects traversal", () => {
    expect(isSafeScreenshotPath("/tmp/home.png")).toBe(true);
    expect(isSafeScreenshotPath("/workspace/repo/out/check.png")).toBe(true);
    expect(isSafeScreenshotPath("/tmp/../etc/passwd.png")).toBe(false);
    expect(isSafeScreenshotPath("/etc/shadow.png")).toBe(false);
    expect(isSafeScreenshotPath("/tmp/script.sh")).toBe(false);
  });

  test("validates PNG header bytes", () => {
    expect(isPngBytes(VALID_PNG)).toBe(true);
    expect(isPngBytes(new TextEncoder().encode("not a png"))).toBe(false);
  });

  test("uploads valid PNG bytes via app runtime and returns metadata", async () => {
    const putBlob = vi.fn(async (pathname: string) => ({
      url: `https://blob.vercel-storage.com/${pathname}`,
    }));
    const result = await uploadScreenshotEvidence(
      {
        caption: "Updated repayment calculator",
        path: "/tmp/repayments.png",
        rootSessionId: "sess_123",
        route: "/calculators/repayments",
        sandbox: { readBinaryFile: async () => VALID_PNG },
      },
      { putBlob }
    );

    expect(putBlob).toHaveBeenCalledTimes(1);
    expect(result.caption).toBe("Updated repayment calculator");
    expect(result.route).toBe("/calculators/repayments");
    expect(result.url).toMatch(
      /^https:\/\/blob\.vercel-storage\.com\/evidence\/sess_123\/calculators-repayments-[0-9a-f]{12}\.png$/
    );
  });

  test("falls back to private Blob access when public upload is rejected by a private store", async () => {
    const accesses: string[] = [];
    const putBlob = vi.fn(
      async (
        pathname: string,
        _body: Buffer,
        options: { readonly access: "public" | "private" }
      ) => {
        accesses.push(options.access);
        if (options.access === "public") {
          throw new Error("Cannot use public access on a private store");
        }
        return { url: `https://private.blob.vercel-storage.com/${pathname}` };
      }
    );

    const result = await uploadScreenshotEvidence(
      {
        caption: "Private store screenshot",
        path: "/tmp/home.png",
        rootSessionId: "sess_private",
        route: "/",
        sandbox: { readBinaryFile: async () => VALID_PNG },
      },
      { putBlob }
    );

    expect(accesses).toEqual(["public", "private"]);
    expect(result.url).toContain("evidence/sess_private/root-");
  });

  test("uses dedicated EVIDENCE_READ_WRITE_TOKEN for public PR screenshots when configured", async () => {
    const previous = process.env.EVIDENCE_READ_WRITE_TOKEN;
    process.env.EVIDENCE_READ_WRITE_TOKEN = "vercel_blob_rw_public_evidence";
    try {
      const seenOptions: { access: string; token?: string }[] = [];
      const putBlob = vi.fn(
        async (
          pathname: string,
          _body: Buffer,
          options: {
            readonly access: "public" | "private";
            readonly token?: string;
          }
        ) => {
          seenOptions.push({ access: options.access, token: options.token });
          return { url: `https://public.blob.vercel-storage.com/${pathname}` };
        }
      );

      const result = await uploadScreenshotEvidence(
        {
          caption: "Public PR screenshot",
          path: "/tmp/home.png",
          rootSessionId: "sess_public",
          route: "/",
          sandbox: { readBinaryFile: async () => VALID_PNG },
        },
        { putBlob }
      );

      expect(seenOptions).toEqual([
        { access: "public", token: "vercel_blob_rw_public_evidence" },
      ]);
      expect(result.url).toContain("https://public.blob.vercel-storage.com/");
    } finally {
      if (previous === undefined) {
        delete process.env.EVIDENCE_READ_WRITE_TOKEN;
      } else {
        process.env.EVIDENCE_READ_WRITE_TOKEN = previous;
      }
    }
  });

  test("rejects oversized or non-PNG files", async () => {
    const big = new Uint8Array(MAX_SCREENSHOT_BYTES + 1);
    big.set(VALID_PNG, 0);
    await expect(
      uploadScreenshotEvidence({
        caption: "Too big",
        path: "/tmp/big.png",
        rootSessionId: "sess_1",
        route: "/",
        sandbox: { readBinaryFile: async () => big },
      })
    ).rejects.toThrow(/exceeds/);

    await expect(
      uploadScreenshotEvidence({
        caption: "Fake",
        path: "/tmp/fake.png",
        rootSessionId: "sess_1",
        route: "/",
        sandbox: {
          readBinaryFile: async () => new TextEncoder().encode("hello"),
        },
      })
    ).rejects.toThrow(/not a valid PNG/);
  });
});
