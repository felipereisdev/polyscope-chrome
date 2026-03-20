export interface WorkspaceData {
  id: string;
  repo_id: string;
  server_id: string | null;
  branch: string;
  branch_renamed: boolean;
  path: string;
  preview_url: string | null;
  status: string;
  pr_number: number | null;
  pr_url: string | null;
  pr_title: string | null;
  pr_body: string | null;
  pr_is_draft: boolean;
  issue_number: number | null;
  issue_title: string | null;
  issue_url: string | null;
  base_branch: string;
  base_commit: string;
  linked_worktree_ids: string[];
  created_at: string;
  repository: {
    id: string;
    name: string;
    full_name: string;
    path: string;
  } | null;
  agent: { status: string } | null;
  stats: DiffStatsData | null;
}

export interface DiffStatsData {
  filesChanged: number;
  additions: number;
  deletions: number;
}

export interface ListWorkspacesParams {
  serverId?: string | null;
  repositoryId?: string | null;
  status?: string | null;
  previewUrl?: string | null;
}

export interface RepositoryData {
  id: string;
  name: string;
  full_name: string;
  path: string;
  server_id: string | null;
  base_branch?: string | null;
  has_remote?: boolean;
}

export interface ListRepositoriesParams {
  serverId?: string | null;
}

export interface CreateWorkspaceParams {
  repositoryId: string;
  prompt?: string;
  serverId?: string | null;
  previewUrl?: string | null;
}

export interface PolyscopeConfig {
  apiToken?: string;
  baseUrl?: string;
  timeout?: number;
}

export interface PromptResult {
  workspace_id: string | null;
  agent: { status: string } | null;
}

export interface ApiErrorResponse {
  message?: string;
  error?: {
    code: string;
    message: string;
  };
  errors?: Record<string, string[]>;
}
