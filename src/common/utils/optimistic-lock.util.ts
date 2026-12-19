import { ConflictException } from '@nestjs/common';

export function throwVersionConflict(
  entityName: string,
  expectedVersion: number,
  currentRecord?: Record<string, unknown> | null,
): never {
  throw new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'VERSION_CONFLICT',
    message: `Conflito de edição em ${entityName}: sua versão (${expectedVersion}) está desatualizada.`,
    currentVersion:
      currentRecord && typeof currentRecord.version === 'number'
        ? currentRecord.version
        : undefined,
    currentState: currentRecord ?? undefined,
  });
}
