import { ProjectRole, Visibility, WorldType } from '@prisma/client';

export interface ProjectAccessContext {
  projectId: string;
  userId: string;
  role: ProjectRole;
}

export interface WorldAccessContext extends ProjectAccessContext {
  worldId: string;
  worldType: WorldType;
}

export interface VisibilityOwnedItem {
  visibility: Visibility;
  createdById: string;
}

export const ROLE_RANK: Record<ProjectRole, number> = {
  PLAYER: 10,
  VIEWER: 20,
  EDITOR: 30,
  ADMIN: 40,
  OWNER: 50,
};
