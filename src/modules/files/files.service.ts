import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FileCategory, ProjectRole } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import sharp from 'sharp';
import { AccessControlService } from '../../common/access-control/access-control.service';
import {
  AllowedMimeType,
  detectMimeTypeFromBuffer,
  sanitizeFilename,
} from '../../common/utils/file-signature.util';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';

interface CategoryRules {
  maxBytes: number;
  allowedMimes: AllowedMimeType[];
}

const IMAGE_MIMES: AllowedMimeType[] = ['image/png', 'image/jpeg', 'image/webp'];

const CATEGORY_RULES: Record<FileCategory, CategoryRules> = {
  AVATAR: { maxBytes: 5 * 1024 * 1024, allowedMimes: IMAGE_MIMES },
  COVER: { maxBytes: 10 * 1024 * 1024, allowedMimes: IMAGE_MIMES },
  ENTITY_IMAGE: { maxBytes: 10 * 1024 * 1024, allowedMimes: IMAGE_MIMES },
  MAP_IMAGE: { maxBytes: 50 * 1024 * 1024, allowedMimes: IMAGE_MIMES },
  MAP_TILE: { maxBytes: 5 * 1024 * 1024, allowedMimes: IMAGE_MIMES },
  ATTACHMENT: {
    maxBytes: 25 * 1024 * 1024,
    allowedMimes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'],
  },
};

const MIME_TO_EXT: Record<AllowedMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
};

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly accessControl: AccessControlService,
  ) {}

  async upload(params: {
    userId: string;
    buffer: Buffer;
    originalName: string;
    category: FileCategory;
    projectId?: string;
    worldId?: string;
  }) {
    const rules = CATEGORY_RULES[params.category];
    if (!rules) {
      throw new BadRequestException('Categoria de arquivo inválida.');
    }

    if (params.buffer.length === 0) {
      throw new BadRequestException('Arquivo vazio.');
    }
    if (params.buffer.length > rules.maxBytes) {
      throw new BadRequestException(
        `Arquivo excede o limite de ${Math.round(rules.maxBytes / (1024 * 1024))}MB para ${params.category}.`,
      );
    }

    const detectedMime = detectMimeTypeFromBuffer(params.buffer);
    if (!detectedMime || !rules.allowedMimes.includes(detectedMime)) {
      throw new BadRequestException(
        `Tipo de arquivo não permitido para ${params.category}. Permitidos: ${rules.allowedMimes.join(', ')}.`,
      );
    }

    if (params.worldId && !params.projectId) {
      throw new BadRequestException('projectId é obrigatório quando worldId é informado.');
    }

    if (params.projectId && params.worldId) {
      await this.accessControl.requireWorldAccess(
        params.projectId,
        params.worldId,
        params.userId,
        ProjectRole.EDITOR,
      );
    } else if (params.projectId) {
      await this.accessControl.requireProjectAccess(
        params.projectId,
        params.userId,
        ProjectRole.EDITOR,
      );
    }

    let width: number | null = null;
    let height: number | null = null;
    if (detectedMime.startsWith('image/')) {
      try {
        const meta = await sharp(params.buffer).metadata();
        width = meta.width ?? null;
        height = meta.height ?? null;
      } catch {
        throw new BadRequestException('Imagem corrompida ou ilegível.');
      }
    }

    const sha256 = createHash('sha256').update(params.buffer).digest('hex');
    const ext = MIME_TO_EXT[detectedMime];
    const scopePrefix = params.projectId
      ? params.worldId
        ? `projects/${params.projectId}/worlds/${params.worldId}`
        : `projects/${params.projectId}`
      : `users/${params.userId}`;
    const storageKey = `${scopePrefix}/${params.category.toLowerCase()}/${randomUUID()}.${ext}`;

    await this.storage.uploadBuffer(storageKey, params.buffer, detectedMime);

    const record = await this.prisma.file.create({
      data: {
        projectId: params.projectId ?? null,
        worldId: params.worldId ?? null,
        uploadedById: params.userId,
        category: params.category,
        originalName: sanitizeFilename(params.originalName),
        storageKey,
        mimeType: detectedMime,
        sizeBytes: BigInt(params.buffer.length),
        width,
        height,
        sha256,
      },
    });

    const downloadUrl = await this.storage.getSignedDownloadUrl(storageKey);

    return {
      ...record,
      sizeBytes: Number(record.sizeBytes),
      downloadUrl,
    };
  }

  async getFileMetadata(fileId: string, userId: string) {
    const file = await this.prisma.file.findFirst({
      where: { id: fileId, deletedAt: null },
    });
    if (!file) {
      throw new NotFoundException('Arquivo não encontrado.');
    }

    if (file.projectId) {
      await this.accessControl.requireProjectAccess(file.projectId, userId);
    } else if (file.uploadedById !== userId) {
      throw new ForbiddenException('Sem permissão para acessar este arquivo.');
    }

    const downloadUrl = await this.storage.getSignedDownloadUrl(file.storageKey);
    return {
      ...file,
      sizeBytes: Number(file.sizeBytes),
      downloadUrl,
    };
  }

  async softDelete(fileId: string, userId: string): Promise<{ message: string }> {
    const file = await this.prisma.file.findFirst({
      where: { id: fileId, deletedAt: null },
    });
    if (!file) {
      throw new NotFoundException('Arquivo não encontrado.');
    }

    if (file.projectId) {
      await this.accessControl.requireProjectAccess(file.projectId, userId, ProjectRole.EDITOR);
    } else if (file.uploadedById !== userId) {
      throw new ForbiddenException('Sem permissão para excluir este arquivo.');
    }

    await this.prisma.file.update({
      where: { id: fileId },
      data: { deletedAt: new Date() },
    });

    return { message: 'Arquivo movido para a lixeira.' };
  }
}
