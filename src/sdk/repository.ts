import type { RepositoryData } from "./types.js";

export class Repository {
  readonly id: string;
  readonly name: string;
  readonly fullName: string;
  readonly path: string;
  readonly serverId: string | null;
  readonly baseBranch: string | null;
  readonly hasRemote: boolean;

  constructor(data: RepositoryData) {
    this.id = data.id;
    this.name = data.name;
    this.fullName = data.full_name;
    this.path = data.path;
    this.serverId = data.server_id;
    this.baseBranch = data.base_branch ?? null;
    this.hasRemote = data.has_remote ?? false;
  }
}
