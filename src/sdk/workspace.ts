import type { WorkspaceData, DiffStatsData } from "./types.js";

export class DiffStats {
  readonly filesChanged: number;
  readonly additions: number;
  readonly deletions: number;

  constructor(data: DiffStatsData) {
    this.filesChanged = data.filesChanged;
    this.additions = data.additions;
    this.deletions = data.deletions;
  }
}

export class Workspace {
  readonly id: string;
  readonly repoId: string;
  readonly serverId: string | null;
  readonly branch: string;
  readonly branchRenamed: boolean;
  readonly path: string;
  readonly previewUrl: string | null;
  readonly status: string;
  readonly prNumber: number | null;
  readonly prUrl: string | null;
  readonly prTitle: string | null;
  readonly prBody: string | null;
  readonly prIsDraft: boolean;
  readonly issueNumber: number | null;
  readonly issueTitle: string | null;
  readonly issueUrl: string | null;
  readonly baseBranch: string;
  readonly baseCommit: string;
  readonly linkedWorktreeIds: string[];
  readonly createdAt: string;
  readonly repository: {
    id: string;
    name: string;
    fullName: string;
    path: string;
  } | null;
  readonly agent: { status: string } | null;
  readonly stats: DiffStats | null;

  constructor(data: WorkspaceData) {
    this.id = data.id;
    this.repoId = data.repo_id;
    this.serverId = data.server_id;
    this.branch = data.branch;
    this.branchRenamed = data.branch_renamed;
    this.path = data.path;
    this.previewUrl = data.preview_url;
    this.status = data.status;
    this.prNumber = data.pr_number;
    this.prUrl = data.pr_url;
    this.prTitle = data.pr_title;
    this.prBody = data.pr_body;
    this.prIsDraft = data.pr_is_draft;
    this.issueNumber = data.issue_number;
    this.issueTitle = data.issue_title;
    this.issueUrl = data.issue_url;
    this.baseBranch = data.base_branch;
    this.baseCommit = data.base_commit;
    this.linkedWorktreeIds = data.linked_worktree_ids;
    this.createdAt = data.created_at;
    this.repository = data.repository
      ? {
          id: data.repository.id,
          name: data.repository.name,
          fullName: data.repository.full_name,
          path: data.repository.path,
        }
      : null;
    this.agent = data.agent;
    this.stats = data.stats ? new DiffStats(data.stats) : null;
  }
}
