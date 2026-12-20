import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { del, head, put } from '@vercel/blob';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { EnvConfig } from '../../config/env.schema';

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client | null = null;
  private readonly blobToken: string;
  private readonly enabled: boolean;
  private readonly bucket: string;
  private readonly localBaseDir: string;

  constructor(private readonly configService: ConfigService<EnvConfig, true>) {
    this.blobToken = this.configService.get('BLOB_READ_WRITE_TOKEN', { infer: true }) || '';
    this.enabled = this.configService.get('STORAGE_ENABLED', { infer: true });
    this.bucket = this.configService.get('S3_BUCKET', { infer: true });
    this.localBaseDir =
      process.env.VERCEL === '1'
        ? resolve('/tmp', 'storage')
        : resolve(process.cwd(), 'tmp', 'storage');

    if (this.blobToken) {
      this.logger.log('Vercel Blob habilitado (BLOB_READ_WRITE_TOKEN detectado).');
    } else if (this.enabled) {
      this.client = new S3Client({
        endpoint: this.configService.get('S3_ENDPOINT', { infer: true }),
        region: this.configService.get('S3_REGION', { infer: true }),
        forcePathStyle: this.configService.get('S3_FORCE_PATH_STYLE', { infer: true }),
        credentials: {
          accessKeyId: this.configService.get('S3_ACCESS_KEY', { infer: true }),
          secretAccessKey: this.configService.get('S3_SECRET_KEY', { infer: true }),
        },
      });
    } else {
      this.logger.log(
        `Storage S3/MinIO desabilitado (STORAGE_ENABLED=false). Usando fallback local em ${this.localBaseDir}.`,
      );
    }
  }

  isS3Enabled(): boolean {
    return this.enabled && this.client !== null;
  }

  getBucket(): string {
    return this.bucket;
  }

  async uploadBuffer(key: string, buffer: Buffer, contentType: string): Promise<void> {
    if (this.blobToken) {
      await put(key, buffer, {
        access: 'public',
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType,
        token: this.blobToken,
      });
      return;
    }

    if (this.enabled && this.client) {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: buffer,
          ContentType: contentType,
        }),
      );
      return;
    }

    const filePath = this.resolveSafeLocalPath(key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, buffer);
  }

  async getBuffer(key: string): Promise<Buffer> {
    if (this.blobToken) {
      const info = await head(key, { token: this.blobToken });
      const res = await fetch(info.url);
      if (!res.ok) {
        throw new Error(`Falha ao ler objeto "${key}" no Vercel Blob (HTTP ${res.status}).`);
      }
      return Buffer.from(await res.arrayBuffer());
    }

    if (this.enabled && this.client) {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      if (!response.Body) {
        throw new Error(`Objeto "${key}" sem conteúdo no storage.`);
      }
      const chunks: Uint8Array[] = [];
      for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }

    const filePath = this.resolveSafeLocalPath(key);
    return readFile(filePath);
  }

  async getSignedDownloadUrl(key: string, expiresInSeconds = 900): Promise<string> {
    if (this.blobToken) {
      try {
        const info = await head(key, { token: this.blobToken });
        return info.url;
      } catch {
        const apiPrefix = this.configService.get('API_PREFIX', { infer: true });
        return `/${apiPrefix}/files/raw/${encodeURIComponent(key)}`;
      }
    }

    if (this.enabled && this.client) {
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      });
      return getSignedUrl(this.client, command, { expiresIn: expiresInSeconds });
    }

    const apiPrefix = this.configService.get('API_PREFIX', { infer: true });
    return `/${apiPrefix}/files/raw/${encodeURIComponent(key)}`;
  }

  async deleteObject(key: string): Promise<void> {
    if (this.blobToken) {
      try {
        const info = await head(key, { token: this.blobToken });
        await del(info.url, { token: this.blobToken });
      } catch {
        await del(key, { token: this.blobToken }).catch(() => undefined);
      }
      return;
    }

    if (this.enabled && this.client) {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
      return;
    }

    const filePath = this.resolveSafeLocalPath(key);
    await unlink(filePath).catch(() => undefined);
  }

  async isHealthy(): Promise<{ status: 'up' | 'down' | 'disabled'; latencyMs?: number; error?: string }> {
    if (this.blobToken) {
      return { status: 'up', latencyMs: 0 };
    }
    if (!this.enabled || !this.client) {
      return { status: 'disabled' };
    }
    const start = Date.now();
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return { status: 'up', latencyMs: Date.now() - start };
    } catch (err) {
      return {
        status: 'down',
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : 'Storage error',
      };
    }
  }

  private resolveSafeLocalPath(key: string): string {
    const normalized = key.replace(/^\/+/, '').replace(/\.\./g, '');
    const fullPath = resolve(join(this.localBaseDir, normalized));
    if (!fullPath.startsWith(this.localBaseDir)) {
      throw new Error('Caminho de storage inválido.');
    }
    return fullPath;
  }
}
