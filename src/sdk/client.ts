import { HttpClient } from "./http.js";
import { Workspace } from "./workspace.js";
import { Repository } from "./repository.js";
import { previewUrlMatches, toPreviewLookupUrl } from "./url-matching.js";
import type {
  CreateWorkspaceParams,
  ListRepositoriesParams,
  ListWorkspacesParams,
  PolyscopeConfig,
  PromptResult,
  RepositoryData,
  WorkspaceData,
} from "./types.js";

export class Polyscope {
  private http: HttpClient | null = null;
  private apiToken: string | null;
  private baseUrl: string | undefined;
  private timeout: number | undefined;

  constructor(config: PolyscopeConfig = {}) {
    this.apiToken = config.apiToken ?? null;
    this.baseUrl = config.baseUrl;
    this.timeout = config.timeout;
  }

  private getHttp(): HttpClient {
    if (this.http) {
      return this.http;
    }

    if (!this.apiToken) {
      throw new Error(
        "No Polyscope API token provided. Pass it to the constructor.",
      );
    }

    this.http = new HttpClient(this.apiToken, this.baseUrl, this.timeout);
    return this.http;
  }

  setApiToken(token: string): void {
    this.apiToken = token;
    this.http = null;
  }

  getApiToken(): string | null {
    return this.apiToken;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url;
    if (this.http) {
      this.http.setBaseUrl(url);
    }
  }

  getBaseUrl(): string | undefined {
    return this.baseUrl;
  }

  setTimeout(ms: number): void {
    this.timeout = ms;
    if (this.http) {
      this.http.setTimeout(ms);
    }
  }

  getTimeout(): number | undefined {
    return this.timeout;
  }

  /**
   * List workspaces, optionally filtered by server, repository, status,
   * or preview URL.
   */
  async workspaces(params?: ListWorkspacesParams): Promise<Workspace[]> {
    const http = this.getHttp();
    const query: Record<string, string> = {};
    if (params?.serverId) query.server_id = params.serverId;
    if (params?.repositoryId) query.repository_id = params.repositoryId;
    if (params?.status) query.status = params.status;
    if (params?.previewUrl) query.preview_url = params.previewUrl;

    const response = await http.get<{ data: WorkspaceData[] }>(
      "workspaces",
      query,
    );
    return response.data.map((w) => new Workspace(w));
  }

  /**
   * List repositories connected to your account, optionally filtered by server.
   */
  async repositories(params?: ListRepositoriesParams): Promise<Repository[]> {
    const http = this.getHttp();
    const query: Record<string, string> = {};
    if (params?.serverId) query.server_id = params.serverId;

    const response = await http.get<{ data: RepositoryData[] }>(
      "repositories",
      query,
    );
    return response.data.map((r) => new Repository(r));
  }

  /**
   * Create a new workspace for a repository.
   */
  async createWorkspace(params: CreateWorkspaceParams): Promise<Workspace> {
    const http = this.getHttp();
    const prompt =
      params.prompt != null && params.prompt.trim() !== ""
        ? params.prompt
        : "Workspace opened from the Polyscope browser extension.";

    const body: Record<string, unknown> = {
      repository_id: params.repositoryId,
      prompt,
    };
    if (params.serverId != null && params.serverId !== "") {
      body.server_id = params.serverId;
    }
    if (params.previewUrl != null && params.previewUrl !== "") {
      body.preview_url = params.previewUrl;
    }

    const response = await http.post<{ data: WorkspaceData }>(
      "workspaces",
      body,
    );
    return new Workspace(response.data);
  }

  /**
   * Send a prompt to a workspace.
   */
  async prompt(workspaceId: string, content: string): Promise<PromptResult> {
    const http = this.getHttp();
    const response = await http.post<{ data: PromptResult }>(
      `workspaces/${workspaceId}/messages`,
      { content },
    );
    return response.data;
  }

  /**
   * Find workspaces whose preview URL matches the given URL.
   *
   * Normalizes `url` to the site base (origin + `/`, query string preserved)
   * before calling the API and matching, so e.g. `https://app.test/dashboard`
   * matches a workspace preview `https://app.test`.
   *
   * Sends the normalized URL to the server for efficient server-side filtering.
   * Falls back to client-side matching if the server returns unfiltered results
   * (for backward compatibility with servers that don't support the
   * preview_url filter yet).
   */
  async findWorkspacesByPreviewUrl(url: string): Promise<Workspace[]> {
    const lookup = toPreviewLookupUrl(url) ?? url;
    const allWorkspaces = await this.workspaces({ previewUrl: lookup });

    // If the server supports preview_url filtering, the results are already
    // filtered. But for backward compatibility with older servers that ignore
    // the preview_url param, apply client-side filtering as well.
    return allWorkspaces.filter(
      (ws) => ws.previewUrl != null && previewUrlMatches(ws.previewUrl, lookup),
    );
  }
}
