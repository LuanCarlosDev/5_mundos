import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { IncomingMessage, Server as HttpServer } from 'http';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { JwtPayload } from '../../common/interfaces/auth-user.interface';
import { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../infra/prisma/prisma.service';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const PERSIST_DEBOUNCE_MS = 2000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CollabConnection {
  ws: WebSocket;
  userId: string;
  canEdit: boolean;
  awarenessClientIds: Set<number>;
}

interface CollabRoom {
  documentId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  connections: Set<CollabConnection>;
  persistTimer: NodeJS.Timeout | null;
  dirty: boolean;
}

@Injectable()
export class YjsCollabService implements OnModuleDestroy {
  private readonly logger = new Logger(YjsCollabService.name);
  private readonly rooms = new Map<string, CollabRoom>();
  private wss: WebSocketServer | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly accessControl: AccessControlService,
  ) {}

  /**
   * Anexa o handler WebSocket de colaboração Yjs ao servidor HTTP do Fastify em `/yjs/:documentId`.
   */
  attachToServer(httpServer: HttpServer): void {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const match = /^\/yjs\/([^/]+)$/.exec(url.pathname);
      if (!match) {
        return; // Outros upgrades (ex.: Socket.IO) seguem normalmente
      }

      const documentId = match[1];
      void this.handleUpgrade(request, socket, head, documentId, url);
    });

    this.logger.log('Servidor colaborativo Yjs (CRDT + Awareness) anexado em /yjs/:documentId');
  }

  async onModuleDestroy(): Promise<void> {
    for (const room of this.rooms.values()) {
      if (room.persistTimer) {
        clearTimeout(room.persistTimer);
      }
      if (room.dirty) {
        await this.persistRoom(room).catch(() => undefined);
      }
      for (const conn of room.connections) {
        conn.ws.close(1001, 'Server shutting down');
      }
      room.doc.destroy();
    }
    this.rooms.clear();
    this.wss?.close();
  }

  private async handleUpgrade(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    documentId: string,
    url: URL,
  ): Promise<void> {
    if (!UUID_REGEX.test(documentId)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const token =
      url.searchParams.get('token') ??
      request.headers.authorization?.replace(/^Bearer\s+/i, '');

    if (!token) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    let userId: string;
    let canEdit: boolean;

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });
      if (payload.type !== 'access' || !payload.sub) {
        throw new Error('Invalid token type');
      }
      userId = payload.sub;

      const docRecord = await this.prisma.document.findFirst({
        where: { id: documentId, deletedAt: null },
        select: { id: true, worldId: true, visibility: true, createdById: true },
      });
      if (!docRecord) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const ctx = await this.accessControl.requireWorldAccessByWorldId(docRecord.worldId, userId);
      this.accessControl.assertCanReadItem(ctx, docRecord);
      canEdit = this.accessControl.canWriteItem(ctx, docRecord);
    } catch {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    this.wss?.handleUpgrade(request, socket, head, (ws) => {
      void this.onConnection(ws, documentId, userId, canEdit);
    });
  }

  private async onConnection(
    ws: WebSocket,
    documentId: string,
    userId: string,
    canEdit: boolean,
  ): Promise<void> {
    const room = await this.getOrLoadRoom(documentId);
    const conn: CollabConnection = {
      ws,
      userId,
      canEdit,
      awarenessClientIds: new Set<number>(),
    };
    room.connections.add(conn);

    // Envia Sync Step 1 inicial
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, room.doc);
    this.safeSend(ws, encoding.toUint8Array(syncEncoder));

    // Envia estado atual de cursores/awareness
    const awarenessStates = room.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awarenessEncoder = encoding.createEncoder();
      encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awarenessEncoder,
        awarenessProtocol.encodeAwarenessUpdate(
          room.awareness,
          Array.from(awarenessStates.keys()),
        ),
      );
      this.safeSend(ws, encoding.toUint8Array(awarenessEncoder));
    }

    ws.on('message', (raw: Buffer) => {
      this.handleMessage(room, conn, new Uint8Array(raw));
    });

    ws.on('close', () => {
      room.connections.delete(conn);
      if (conn.awarenessClientIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          room.awareness,
          Array.from(conn.awarenessClientIds),
          null,
        );
      }

      if (room.connections.size === 0) {
        void this.closeRoom(room);
      }
    });
  }

  private handleMessage(room: CollabRoom, conn: CollabConnection, message: Uint8Array): void {
    try {
      const decoder = decoding.createDecoder(message);
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        const syncMessageType = decoding.peekVarUint(decoder);

        // Bloqueia escritas CRDT de usuários somente leitura (VIEWER/PLAYER)
        if (!conn.canEdit && syncMessageType === syncProtocol.messageYjsUpdate) {
          return;
        }

        syncProtocol.readSyncMessage(decoder, encoder, room.doc, conn);
        if (encoding.length(encoder) > 1) {
          this.safeSend(conn.ws, encoding.toUint8Array(encoder));
        }
        return;
      }

      if (messageType === MESSAGE_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, conn);
      }
    } catch (err) {
      this.logger.warn(
        `Mensagem Yjs malformada na sala ${room.documentId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async getOrLoadRoom(documentId: string): Promise<CollabRoom> {
    const existing = this.rooms.get(documentId);
    if (existing) {
      return existing;
    }

    const doc = new Y.Doc();
    const persisted = await this.prisma.documentYjsState.findUnique({
      where: { documentId },
    });
    if (persisted?.state) {
      Y.applyUpdate(doc, new Uint8Array(persisted.state));
    }

    const awareness = new awarenessProtocol.Awareness(doc);
    const room: CollabRoom = {
      documentId,
      doc,
      awareness,
      connections: new Set(),
      persistTimer: null,
      dirty: false,
    };

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const payload = encoding.toUint8Array(encoder);

      for (const conn of room.connections) {
        if (conn !== origin) {
          this.safeSend(conn.ws, payload);
        }
      }

      room.dirty = true;
      this.schedulePersist(room);
    });

    awareness.on(
      'update',
      (
        changes: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changedClients = [...changes.added, ...changes.updated, ...changes.removed];
        if (origin && typeof origin === 'object' && 'awarenessClientIds' in origin) {
          const conn = origin as CollabConnection;
          changes.added.forEach((id) => conn.awarenessClientIds.add(id));
          changes.removed.forEach((id) => conn.awarenessClientIds.delete(id));
        }

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients),
        );
        const payload = encoding.toUint8Array(encoder);

        for (const conn of room.connections) {
          this.safeSend(conn.ws, payload);
        }
      },
    );

    this.rooms.set(documentId, room);
    return room;
  }

  private schedulePersist(room: CollabRoom): void {
    if (room.persistTimer) {
      return;
    }
    room.persistTimer = setTimeout(() => {
      room.persistTimer = null;
      if (room.dirty) {
        void this.persistRoom(room).catch((err) => {
          this.logger.error(
            `Erro ao persistir Yjs do documento ${room.documentId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      }
    }, PERSIST_DEBOUNCE_MS);
  }

  private async persistRoom(room: CollabRoom): Promise<void> {
    const state = Buffer.from(Y.encodeStateAsUpdate(room.doc));
    await this.prisma.documentYjsState.upsert({
      where: { documentId: room.documentId },
      create: { documentId: room.documentId, state },
      update: { state },
    });
    room.dirty = false;
  }

  private async closeRoom(room: CollabRoom): Promise<void> {
    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
      room.persistTimer = null;
    }
    if (room.dirty) {
      await this.persistRoom(room).catch(() => undefined);
    }
    room.doc.destroy();
    this.rooms.delete(room.documentId);
  }

  private safeSend(ws: WebSocket, payload: Uint8Array): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}
