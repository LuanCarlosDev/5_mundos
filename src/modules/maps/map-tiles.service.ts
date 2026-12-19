import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileCategory, TilesStatus } from '@prisma/client';
import { Queue, Worker } from 'bullmq';
import { createHash } from 'crypto';
import sharp from 'sharp';
import { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { StorageService } from '../../infra/storage/storage.service';

export interface MapTileJobData {
  mapId: string;
  projectId: string;
  worldId: string;
  imageStorageKey: string;
  uploadedById: string;
  maxZoom: number;
}

const MAP_TILES_QUEUE = 'map-tiles';
const TILE_SIZE = 256;

@Injectable()
export class MapTilesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MapTilesService.name);
  private queue: Queue<MapTileJobData> | null = null;
  private worker: Worker<MapTileJobData> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly redisService: RedisService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  onModuleInit(): void {
    if (!this.redisService.isEnabled()) {
      this.logger.log(
        'BullMQ (map-tiles) em modo local (REDIS_ENABLED=false): processamento assíncrono in-process.',
      );
      return;
    }

    const redisUrl = this.configService.get('REDIS_URL', { infer: true });
    const connection = { url: redisUrl };

    this.queue = new Queue<MapTileJobData>(MAP_TILES_QUEUE, { connection });
    this.worker = new Worker<MapTileJobData>(
      MAP_TILES_QUEUE,
      async (job) => {
        await this.processMapAssets(job.data);
      },
      { connection, concurrency: 2 },
    );

    this.worker.on('failed', (job, err) => {
      this.logger.error(`Falha ao gerar tiles do mapa ${job?.data.mapId}: ${err.message}`);
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }

  async enqueueProcessing(data: MapTileJobData): Promise<void> {
    if (this.queue) {
      await this.queue.add('generate-tiles', data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 50,
        removeOnFail: 100,
      });
      return;
    }

    setImmediate(() => {
      void this.processMapAssets(data).catch((err) => {
        this.logger.error(
          `Erro no processamento assíncrono local do mapa ${data.mapId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
    });
  }

  async processMapAssets(data: MapTileJobData): Promise<void> {
    await this.prisma.worldMap.update({
      where: { id: data.mapId },
      data: { tilesStatus: TilesStatus.PROCESSING },
    });

    try {
      const sourceBuffer = await this.storage.getBuffer(data.imageStorageKey);
      const image = sharp(sourceBuffer);
      const metadata = await image.metadata();
      const origWidth = metadata.width ?? 1024;
      const origHeight = metadata.height ?? 1024;

      // 1. Gerar thumbnail WebP (máx 600px de largura)
      const thumbBuffer = await sharp(sourceBuffer)
        .resize({ width: 600, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      const thumbMeta = await sharp(thumbBuffer).metadata();
      const thumbKey = `projects/${data.projectId}/worlds/${data.worldId}/maps/${data.mapId}/thumbnail.webp`;

      await this.storage.uploadBuffer(thumbKey, thumbBuffer, 'image/webp');

      const thumbFile = await this.prisma.file.create({
        data: {
          projectId: data.projectId,
          worldId: data.worldId,
          uploadedById: data.uploadedById,
          category: FileCategory.MAP_TILE,
          originalName: `thumbnail-${data.mapId}.webp`,
          storageKey: thumbKey,
          mimeType: 'image/webp',
          sizeBytes: BigInt(thumbBuffer.length),
          width: thumbMeta.width ?? null,
          height: thumbMeta.height ?? null,
          sha256: createHash('sha256').update(thumbBuffer).digest('hex'),
        },
      });

      // 2. Gerar pirâmide de tiles {z}/{x}/{y}.webp compatível com Leaflet CRS.Simple
      const maxDim = Math.max(origWidth, origHeight);
      const naturalMaxZoom = Math.max(0, Math.ceil(Math.log2(maxDim / TILE_SIZE)));
      const effectiveMaxZoom = Math.min(data.maxZoom, naturalMaxZoom, 4);
      const tilesBasePath = `projects/${data.projectId}/worlds/${data.worldId}/maps/${data.mapId}/tiles`;

      for (let z = 0; z <= effectiveMaxZoom; z++) {
        const scale = Math.pow(2, z - effectiveMaxZoom);
        const levelWidth = Math.max(1, Math.round(origWidth * scale));
        const levelHeight = Math.max(1, Math.round(origHeight * scale));

        const levelBuffer = await sharp(sourceBuffer)
          .resize(levelWidth, levelHeight, { fit: 'fill' })
          .toBuffer();

        const cols = Math.ceil(levelWidth / TILE_SIZE);
        const rows = Math.ceil(levelHeight / TILE_SIZE);

        for (let x = 0; x < cols; x++) {
          for (let y = 0; y < rows; y++) {
            const left = x * TILE_SIZE;
            const top = y * TILE_SIZE;
            const width = Math.min(TILE_SIZE, levelWidth - left);
            const height = Math.min(TILE_SIZE, levelHeight - top);

            const tileBuffer = await sharp(levelBuffer)
              .extract({ left, top, width, height })
              .webp({ quality: 82 })
              .toBuffer();

            const tileKey = `${tilesBasePath}/${z}/${x}/${y}.webp`;
            await this.storage.uploadBuffer(tileKey, tileBuffer, 'image/webp');
          }
        }
      }

      await this.prisma.worldMap.update({
        where: { id: data.mapId },
        data: {
          thumbnailFileId: thumbFile.id,
          tilesBasePath,
          tilesStatus: TilesStatus.READY,
        },
      });

      this.logger.log(`Tiles e thumbnail gerados com sucesso para o mapa ${data.mapId}.`);
    } catch (err) {
      await this.prisma.worldMap.update({
        where: { id: data.mapId },
        data: { tilesStatus: TilesStatus.FAILED },
      });
      throw err;
    }
  }
}
