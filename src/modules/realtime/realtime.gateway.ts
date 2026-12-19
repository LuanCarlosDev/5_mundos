import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { ProjectRole, Visibility } from '@prisma/client';
import { Server, Socket } from 'socket.io';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { AuthUser, JwtPayload } from '../../common/interfaces/auth-user.interface';
import { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';

export interface PresenceEntry {
  userId: string;
  name: string;
  cursorColor: string;
  projectId: string;
  worldId: string | null;
  screen: string;
  updatedAt: string;
}

interface AuthedSocket extends Socket {
  data: {
    user?: AuthUser;
    projectIds?: Set<string>;
  };
}

@Injectable()
@WebSocketGateway({
  namespace: '/realtime',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  // Fallback de presença em memória quando REDIS_ENABLED=false
  private readonly memoryPresence = new Map<string, Map<string, PresenceEntry>>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
    private readonly redisService: RedisService,
  ) {}

  async handleConnection(client: AuthedSocket): Promise<void> {
    try {
      const token = this.extractToken(client);
      if (!token) {
        client.disconnect(true);
        return;
      }

      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });

      if (payload.type !== 'access' || !payload.sub) {
        client.disconnect(true);
        return;
      }

      const user = await this.prisma.user.findFirst({
        where: { id: payload.sub, deletedAt: null },
        select: {
          id: true,
          email: true,
          name: true,
          cursorColor: true,
          emailVerifiedAt: true,
        },
      });

      if (!user) {
        client.disconnect(true);
        return;
      }

      client.data.user = user;
      client.data.projectIds = new Set<string>();
      await client.join(`user:${user.id}`);
    } catch {
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: AuthedSocket): Promise<void> {
    const user = client.data.user;
    const projectIds = client.data.projectIds;
    if (!user || !projectIds) return;

    for (const projectId of projectIds) {
      await this.removePresence(projectId, user.id);
      const list = await this.getProjectPresence(projectId);
      this.server?.to(`project:${projectId}`).emit('presence:updated', {
        projectId,
        users: list,
      });
    }
  }

  @SubscribeMessage('project:join')
  async handleJoinProject(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { projectId: string; screen?: string },
  ) {
    const user = client.data.user;
    if (!user || !body?.projectId) {
      return { ok: false, error: 'Payload inválido.' };
    }

    try {
      await this.accessControl.requireProjectAccess(body.projectId, user.id);
      await client.join(`project:${body.projectId}`);
      client.data.projectIds?.add(body.projectId);

      await this.upsertPresence({
        userId: user.id,
        name: user.name,
        cursorColor: user.cursorColor,
        projectId: body.projectId,
        worldId: null,
        screen: body.screen ?? 'project',
        updatedAt: new Date().toISOString(),
      });

      const users = await this.getProjectPresence(body.projectId);
      this.server.to(`project:${body.projectId}`).emit('presence:updated', {
        projectId: body.projectId,
        users,
      });

      return { ok: true, users };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Sem permissão.' };
    }
  }

  @SubscribeMessage('world:join')
  async handleJoinWorld(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { projectId: string; worldId: string; screen?: string },
  ) {
    const user = client.data.user;
    if (!user || !body?.projectId || !body?.worldId) {
      return { ok: false, error: 'Payload inválido.' };
    }

    try {
      const ctx = await this.accessControl.requireWorldAccess(
        body.projectId,
        body.worldId,
        user.id,
      );

      await client.join(`project:${body.projectId}`);
      await client.join(`world:${body.worldId}:revealed`);
      if (this.accessControl.hasMinRole(ctx.role, ProjectRole.VIEWER)) {
        await client.join(`world:${body.worldId}:team`);
      }

      client.data.projectIds?.add(body.projectId);

      await this.upsertPresence({
        userId: user.id,
        name: user.name,
        cursorColor: user.cursorColor,
        projectId: body.projectId,
        worldId: body.worldId,
        screen: body.screen ?? 'world',
        updatedAt: new Date().toISOString(),
      });

      const users = await this.getProjectPresence(body.projectId);
      this.server.to(`project:${body.projectId}`).emit('presence:updated', {
        projectId: body.projectId,
        users,
      });

      return { ok: true, role: ctx.role, users };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Sem permissão.' };
    }
  }

  @SubscribeMessage('presence:update')
  async handlePresenceUpdate(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: { projectId: string; worldId?: string | null; screen: string },
  ) {
    const user = client.data.user;
    if (!user || !body?.projectId || !client.data.projectIds?.has(body.projectId)) {
      return { ok: false };
    }

    await this.upsertPresence({
      userId: user.id,
      name: user.name,
      cursorColor: user.cursorColor,
      projectId: body.projectId,
      worldId: body.worldId ?? null,
      screen: body.screen,
      updatedAt: new Date().toISOString(),
    });

    const users = await this.getProjectPresence(body.projectId);
    this.server.to(`project:${body.projectId}`).emit('presence:updated', {
      projectId: body.projectId,
      users,
    });

    return { ok: true };
  }

  /**
   * Emite eventos em tempo real respeitando estritamente a visibilidade do item:
   * - PRIVATE  -> apenas para a sala do autor (`user:{createdById}`)
   * - TEAM     -> apenas para membros VIEWER+ (`world:{worldId}:team`)
   * - REVEALED -> para todos no mundo, incluindo PLAYER (`world:{worldId}:revealed`)
   */
  emitWorldEvent(params: {
    worldId: string;
    eventName: string;
    payload: Record<string, unknown>;
    visibility: Visibility;
    createdById: string;
  }): void {
    if (!this.server) return;

    try {
      if (params.visibility === Visibility.PRIVATE) {
        this.server.to(`user:${params.createdById}`).emit(params.eventName, params.payload);
        return;
      }

      if (params.visibility === Visibility.TEAM) {
        this.server.to(`world:${params.worldId}:team`).emit(params.eventName, params.payload);
        return;
      }

      this.server.to(`world:${params.worldId}:revealed`).emit(params.eventName, params.payload);
    } catch (err) {
      this.logger.warn(
        `Falha ao emitir evento WS ${params.eventName}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  emitUserNotification(userId: string, eventName: string, payload: Record<string, unknown>): void {
    if (!this.server) return;
    this.server.to(`user:${userId}`).emit(eventName, payload);
  }

  async getProjectPresence(projectId: string): Promise<PresenceEntry[]> {
    const redis = this.redisService.getClient();
    if (redis && this.redisService.isEnabled()) {
      const raw = await redis.hgetall(`presence:project:${projectId}`);
      return Object.values(raw)
        .map((v) => {
          try {
            return JSON.parse(v) as PresenceEntry;
          } catch {
            return null;
          }
        })
        .filter((e): e is PresenceEntry => e !== null);
    }

    const map = this.memoryPresence.get(projectId);
    return map ? Array.from(map.values()) : [];
  }

  private async upsertPresence(entry: PresenceEntry): Promise<void> {
    const redis = this.redisService.getClient();
    if (redis && this.redisService.isEnabled()) {
      const key = `presence:project:${entry.projectId}`;
      await redis.hset(key, entry.userId, JSON.stringify(entry));
      await redis.expire(key, 3600);
      return;
    }

    let map = this.memoryPresence.get(entry.projectId);
    if (!map) {
      map = new Map<string, PresenceEntry>();
      this.memoryPresence.set(entry.projectId, map);
    }
    map.set(entry.userId, entry);
  }

  private async removePresence(projectId: string, userId: string): Promise<void> {
    const redis = this.redisService.getClient();
    if (redis && this.redisService.isEnabled()) {
      await redis.hdel(`presence:project:${projectId}`, userId);
      return;
    }

    this.memoryPresence.get(projectId)?.delete(userId);
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === 'string' && authToken.length > 0) {
      return authToken.replace(/^Bearer\s+/i, '');
    }
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
      return header.slice(7).trim();
    }
    return null;
  }
}
