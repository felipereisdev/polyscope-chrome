import { describe, it, expect, vi, beforeEach } from "vitest";
import { Polyscope, type WorkspaceData } from "@polyscope/sdk";

function makeWorkspaceData(
  overrides: Partial<WorkspaceData> = {},
): WorkspaceData {
  return {
    id: "ws-1",
    repo_id: "repo-1",
    server_id: "server-1",
    branch: "sleek-koala",
    branch_renamed: false,
    path: "/clones/repo-1/sleek-koala",
    preview_url: null,
    status: "active",
    pr_number: null,
    pr_url: null,
    pr_title: null,
    pr_body: null,
    pr_is_draft: false,
    issue_number: null,
    issue_title: null,
    issue_url: null,
    base_branch: "main",
    base_commit: "abc123",
    linked_worktree_ids: [],
    created_at: "2025-01-01T00:00:00Z",
    repository: null,
    agent: null,
    stats: null,
    ...overrides,
  };
}

describe("Polyscope.findWorkspacesByPreviewUrl", () => {
  let client: Polyscope;

  beforeEach(() => {
    client = new Polyscope({ apiToken: "test-token" });
    vi.restoreAllMocks();
  });

  it("returns workspaces matching the preview URL", async () => {
    const workspaces = [
      makeWorkspaceData({
        id: "ws-1",
        preview_url: "http://localhost:5173?workspace=sleek-koala",
      }),
      makeWorkspaceData({
        id: "ws-2",
        preview_url: "http://localhost:5173?workspace=frosty-cobra",
      }),
      makeWorkspaceData({
        id: "ws-3",
        preview_url: null,
      }),
    ];

    // Mock the HTTP fetch
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "http://localhost:5173?workspace=sleek-koala",
    );

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("ws-1");
    expect(result[0].previewUrl).toBe(
      "http://localhost:5173?workspace=sleek-koala",
    );
  });

  it("returns empty array when no workspaces match", async () => {
    const workspaces = [
      makeWorkspaceData({
        id: "ws-1",
        preview_url: "http://localhost:5173?workspace=sleek-koala",
      }),
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "http://localhost:3000/different-app",
    );

    expect(result).toHaveLength(0);
  });

  it("passes preview_url as query parameter to the API", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await client.findWorkspacesByPreviewUrl(
      "http://localhost:5173?workspace=sleek-koala",
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(fetchSpy.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get("preview_url")).toBe(
      "http://localhost:5173/?workspace=sleek-koala",
    );
  });

  it("passes site base preview_url when tab URL has a path", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await client.findWorkspacesByPreviewUrl(
      "https://lively-gorilla.test/dashboard",
    );

    const calledUrl = new URL(fetchSpy.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get("preview_url")).toBe(
      "https://lively-gorilla.test/",
    );
  });

  it("matches workspaces with extra query params in target", async () => {
    const workspaces = [
      makeWorkspaceData({
        id: "ws-1",
        preview_url: "http://localhost:5173?workspace=sleek-koala",
      }),
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "http://localhost:5173?workspace=sleek-koala&debug=true",
    );

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("ws-1");
  });

  it("returns multiple matching workspaces", async () => {
    // Same site root preview (lookup normalizes any path to origin + /)
    const workspaces = [
      makeWorkspaceData({
        id: "ws-1",
        preview_url: "http://localhost:3000",
      }),
      makeWorkspaceData({
        id: "ws-2",
        preview_url: "http://localhost:3000/",
      }),
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "http://localhost:3000/app/deep",
    );

    expect(result).toHaveLength(2);
  });

  it("matches workspace with root preview URL when target is a subpath", async () => {
    const workspaces = [
      makeWorkspaceData({
        id: "ws-1",
        preview_url: "https://lively-gorilla.test",
      }),
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "https://lively-gorilla.test/dashboard",
    );

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("ws-1");
  });

  it("filters out workspaces with null preview_url", async () => {
    const workspaces = [
      makeWorkspaceData({ id: "ws-1", preview_url: null }),
      makeWorkspaceData({ id: "ws-2", preview_url: null }),
    ];

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ data: workspaces }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await client.findWorkspacesByPreviewUrl(
      "http://localhost:3000",
    );

    expect(result).toHaveLength(0);
  });
});

describe("Polyscope.workspaces", () => {
  it("passes previewUrl as preview_url query param", async () => {
    const client = new Polyscope({ apiToken: "test-token" });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await client.workspaces({ previewUrl: "http://localhost:3000" });

    const calledUrl = new URL(fetchSpy.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.get("preview_url")).toBe(
      "http://localhost:3000",
    );
  });

  it("does not include preview_url when not provided", async () => {
    const client = new Polyscope({ apiToken: "test-token" });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

    await client.workspaces();

    const calledUrl = new URL(fetchSpy.mock.calls[0][0] as string);
    expect(calledUrl.searchParams.has("preview_url")).toBe(false);
  });
});
