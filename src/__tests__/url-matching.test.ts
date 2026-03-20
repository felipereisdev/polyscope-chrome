import { describe, it, expect } from "vitest";
import {
  previewUrlMatches,
  toPreviewLookupUrl,
} from "@polyscope/sdk";

describe("previewUrlMatches", () => {
  it("matches identical URLs", () => {
    expect(
      previewUrlMatches(
        "http://localhost:5173",
        "http://localhost:5173",
      ),
    ).toBe(true);
  });

  it("matches URLs with same origin and path", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/sleek-koala",
        "http://localhost:3000/sleek-koala",
      ),
    ).toBe(true);
  });

  it("matches when target has extra query params", () => {
    expect(
      previewUrlMatches(
        "http://localhost:5173?workspace=sleek-koala",
        "http://localhost:5173?workspace=sleek-koala&debug=true",
      ),
    ).toBe(true);
  });

  it("matches with trailing slash normalization", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/app/",
        "http://localhost:3000/app",
      ),
    ).toBe(true);
  });

  it("matches root path with and without trailing slash", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/",
        "http://localhost:3000",
      ),
    ).toBe(true);
  });

  it("does not match different origins", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/sleek-koala",
        "http://localhost:5173/sleek-koala",
      ),
    ).toBe(false);
  });

  it("does not match different hosts", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/app",
        "http://example.com:3000/app",
      ),
    ).toBe(false);
  });

  it("does not match different paths", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/sleek-koala",
        "http://localhost:3000/frosty-cobra",
      ),
    ).toBe(false);
  });

  it("does not match when preview query param is missing from target", () => {
    expect(
      previewUrlMatches(
        "http://localhost:5173?workspace=sleek-koala",
        "http://localhost:5173",
      ),
    ).toBe(false);
  });

  it("does not match when query param values differ", () => {
    expect(
      previewUrlMatches(
        "http://localhost:5173?workspace=sleek-koala",
        "http://localhost:5173?workspace=frosty-cobra",
      ),
    ).toBe(false);
  });

  it("does not match different protocols", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/app",
        "https://localhost:3000/app",
      ),
    ).toBe(false);
  });

  it("returns false for invalid preview URL", () => {
    expect(
      previewUrlMatches("not-a-url", "http://localhost:3000"),
    ).toBe(false);
  });

  it("returns false for invalid target URL", () => {
    expect(
      previewUrlMatches("http://localhost:3000", "not-a-url"),
    ).toBe(false);
  });

  it("matches workspace query param pattern (typical polyscope usage)", () => {
    expect(
      previewUrlMatches(
        "http://localhost:5173?workspace=sleek-koala",
        "http://localhost:5173?workspace=sleek-koala",
      ),
    ).toBe(true);
  });

  it("matches path-based workspace pattern (typical polyscope usage)", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000/sleek-koala",
        "http://localhost:3000/sleek-koala",
      ),
    ).toBe(true);
  });

  it("handles URLs with multiple query parameters in preview", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000?workspace=test&env=dev",
        "http://localhost:3000?workspace=test&env=dev&extra=yes",
      ),
    ).toBe(true);
  });

  it("does not match when one of multiple preview query params is wrong", () => {
    expect(
      previewUrlMatches(
        "http://localhost:3000?workspace=test&env=dev",
        "http://localhost:3000?workspace=test&env=prod",
      ),
    ).toBe(false);
  });
});

describe("toPreviewLookupUrl", () => {
  it("drops path and hash, keeps origin and query", () => {
    expect(toPreviewLookupUrl("https://lively-gorilla.test/dashboard")).toBe(
      "https://lively-gorilla.test/",
    );
    expect(
      toPreviewLookupUrl("https://lively-gorilla.test/foo?x=1#frag"),
    ).toBe("https://lively-gorilla.test/?x=1");
  });

  it("returns null for invalid URL", () => {
    expect(toPreviewLookupUrl("not-a-url")).toBe(null);
  });
});
