import { Injectable } from '@nestjs/common';
import { Prisma, ProjectRole } from '@prisma/client';
import { AccessControlService } from '../../common/access-control/access-control.service';
import { ProjectAccessContext } from '../../common/access-control/access-control.types';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { GlobalSearchQueryDto } from './dto/search-query.dto';

export interface SearchHit {
  type: 'DOCUMENT' | 'ENTITY' | 'TIMELINE_EVENT' | 'MAP' | 'MARKER';
  id: string;
  worldId: string;
  worldName: string;
  title: string;
  subtitle: string | null;
  snippet: string | null;
  rank: number;
  updatedAt: Date;
}

const ALL_SEARCH_TYPES = new Set([
  'DOCUMENT',
  'ENTITY',
  'TIMELINE_EVENT',
  'MAP',
  'MARKER',
]);

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessControl: AccessControlService,
  ) {}

  async search(ctx: ProjectAccessContext, query: GlobalSearchQueryDto): Promise<{
    query: string;
    total: number;
    results: SearchHit[];
  }> {
    const term = query.q.trim();
    const limit = query.limit ?? 20;

    if (query.worldId) {
      await this.accessControl.requireWorldAccess(ctx.projectId, query.worldId, ctx.userId);
    }

    const requestedTypes = query.types
      ? new Set(
          query.types
            .split(',')
            .map((t) => t.trim().toUpperCase())
            .filter((t) => ALL_SEARCH_TYPES.has(t)),
        )
      : ALL_SEARCH_TYPES;

    const isPlayer = ctx.role === ProjectRole.PLAYER;
    const likePattern = `%${term}%`;

    const visibilitySql = (alias: string) =>
      isPlayer
        ? Prisma.sql`(${Prisma.raw(alias)}.visibility = 'REVEALED' OR (${Prisma.raw(alias)}.visibility = 'PRIVATE' AND ${Prisma.raw(alias)}.created_by_id = ${ctx.userId}::uuid))`
        : Prisma.sql`(${Prisma.raw(alias)}.visibility IN ('REVEALED', 'TEAM') OR (${Prisma.raw(alias)}.visibility = 'PRIVATE' AND ${Prisma.raw(alias)}.created_by_id = ${ctx.userId}::uuid))`;

    const worldFilterSql = (alias: string) =>
      query.worldId
        ? Prisma.sql`AND ${Prisma.raw(alias)}.world_id = ${query.worldId}::uuid`
        : Prisma.empty;

    const tagFilterSql = (alias: string) =>
      query.tag
        ? Prisma.sql`AND ${query.tag.trim().toLowerCase()} = ANY(${Prisma.raw(alias)}.tags)`
        : Prisma.empty;

    const tasks: Promise<SearchHit[]>[] = [];

    if (requestedTypes.has('DOCUMENT')) {
      tasks.push(
        this.prisma.$queryRaw<SearchHit[]>(Prisma.sql`
          SELECT
            'DOCUMENT'::text AS type,
            d.id,
            d.world_id AS "worldId",
            w.name AS "worldName",
            d.title,
            d.category::text AS subtitle,
            ts_headline('portuguese', coalesce(d.plain_text, ''), websearch_to_tsquery('portuguese', ${term}), 'MaxWords=24, MinWords=8') AS snippet,
            GREATEST(
              coalesce(ts_rank(d.search_vector, websearch_to_tsquery('portuguese', ${term})), 0),
              coalesce(ts_rank(d.search_vector, plainto_tsquery('simple', ${term})), 0),
              CASE WHEN d.title ILIKE ${likePattern} THEN 0.6 ELSE 0 END
            )::float8 AS rank,
            d.updated_at AS "updatedAt"
          FROM public.documents d
          JOIN public.worlds w ON w.id = d.world_id
          WHERE w.project_id = ${ctx.projectId}::uuid
            AND d.deleted_at IS NULL
            AND ${visibilitySql('d')}
            ${worldFilterSql('d')}
            ${tagFilterSql('d')}
            AND (
              d.search_vector @@ websearch_to_tsquery('portuguese', ${term})
              OR d.search_vector @@ plainto_tsquery('simple', ${term})
              OR d.title ILIKE ${likePattern}
            )
          ORDER BY rank DESC, d.updated_at DESC
          LIMIT ${limit}
        `),
      );
    }

    if (requestedTypes.has('ENTITY')) {
      const entityTypeSql = query.entityType
        ? Prisma.sql`AND e.entity_type = ${query.entityType}::"EntityType"`
        : Prisma.empty;

      tasks.push(
        this.prisma.$queryRaw<SearchHit[]>(Prisma.sql`
          SELECT
            'ENTITY'::text AS type,
            e.id,
            e.world_id AS "worldId",
            w.name AS "worldName",
            e.name AS title,
            coalesce(e.custom_type_name, e.entity_type::text) AS subtitle,
            coalesce(e.summary, left(e.plain_text, 180)) AS snippet,
            GREATEST(
              coalesce(ts_rank(e.search_vector, websearch_to_tsquery('portuguese', ${term})), 0),
              coalesce(ts_rank(e.search_vector, plainto_tsquery('simple', ${term})), 0),
              CASE WHEN e.name ILIKE ${likePattern} THEN 0.8 ELSE 0 END
            )::float8 AS rank,
            e.updated_at AS "updatedAt"
          FROM public.world_entities e
          JOIN public.worlds w ON w.id = e.world_id
          WHERE w.project_id = ${ctx.projectId}::uuid
            AND e.deleted_at IS NULL
            AND ${visibilitySql('e')}
            ${worldFilterSql('e')}
            ${tagFilterSql('e')}
            ${entityTypeSql}
            AND (
              e.search_vector @@ websearch_to_tsquery('portuguese', ${term})
              OR e.search_vector @@ plainto_tsquery('simple', ${term})
              OR e.name ILIKE ${likePattern}
            )
          ORDER BY rank DESC, e.updated_at DESC
          LIMIT ${limit}
        `),
      );
    }

    if (requestedTypes.has('TIMELINE_EVENT')) {
      tasks.push(
        this.prisma.$queryRaw<SearchHit[]>(Prisma.sql`
          SELECT
            'TIMELINE_EVENT'::text AS type,
            t.id,
            t.world_id AS "worldId",
            w.name AS "worldName",
            t.title,
            (t.event_type::text || ' (' || t.start_year::text || ')') AS subtitle,
            coalesce(t.summary, left(t.plain_text, 180)) AS snippet,
            GREATEST(
              coalesce(ts_rank(t.search_vector, websearch_to_tsquery('portuguese', ${term})), 0),
              coalesce(ts_rank(t.search_vector, plainto_tsquery('simple', ${term})), 0),
              CASE WHEN t.title ILIKE ${likePattern} THEN 0.7 ELSE 0 END
            )::float8 AS rank,
            t.updated_at AS "updatedAt"
          FROM public.timeline_events t
          JOIN public.worlds w ON w.id = t.world_id
          WHERE w.project_id = ${ctx.projectId}::uuid
            AND t.deleted_at IS NULL
            AND ${visibilitySql('t')}
            ${worldFilterSql('t')}
            ${tagFilterSql('t')}
            AND (
              t.search_vector @@ websearch_to_tsquery('portuguese', ${term})
              OR t.search_vector @@ plainto_tsquery('simple', ${term})
              OR t.title ILIKE ${likePattern}
            )
          ORDER BY rank DESC, t.updated_at DESC
          LIMIT ${limit}
        `),
      );
    }

    if (requestedTypes.has('MAP') && !query.tag) {
      tasks.push(
        this.prisma.$queryRaw<SearchHit[]>(Prisma.sql`
          SELECT
            'MAP'::text AS type,
            m.id,
            m.world_id AS "worldId",
            w.name AS "worldName",
            m.name AS title,
            'MAP'::text AS subtitle,
            left(coalesce(m.description, ''), 180) AS snippet,
            0.5::float8 AS rank,
            m.updated_at AS "updatedAt"
          FROM public.maps m
          JOIN public.worlds w ON w.id = m.world_id
          WHERE w.project_id = ${ctx.projectId}::uuid
            AND m.deleted_at IS NULL
            AND ${visibilitySql('m')}
            ${worldFilterSql('m')}
            AND (m.name ILIKE ${likePattern} OR coalesce(m.description, '') ILIKE ${likePattern})
          ORDER BY m.updated_at DESC
          LIMIT ${limit}
        `),
      );
    }

    if (requestedTypes.has('MARKER') && !query.tag) {
      tasks.push(
        this.prisma.$queryRaw<SearchHit[]>(Prisma.sql`
          SELECT
            'MARKER'::text AS type,
            mk.id,
            mk.world_id AS "worldId",
            w.name AS "worldName",
            mk.label AS title,
            mk.kind::text AS subtitle,
            left(coalesce(mk.description, ''), 180) AS snippet,
            0.45::float8 AS rank,
            mk.updated_at AS "updatedAt"
          FROM public.map_markers mk
          JOIN public.worlds w ON w.id = mk.world_id
          WHERE w.project_id = ${ctx.projectId}::uuid
            AND mk.deleted_at IS NULL
            AND ${visibilitySql('mk')}
            ${worldFilterSql('mk')}
            AND (mk.label ILIKE ${likePattern} OR coalesce(mk.description, '') ILIKE ${likePattern})
          ORDER BY mk.updated_at DESC
          LIMIT ${limit}
        `),
      );
    }

    const batches = await Promise.all(tasks);
    const merged = batches
      .flat()
      .sort((a, b) => b.rank - a.rank || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, limit);

    return {
      query: term,
      total: merged.length,
      results: merged,
    };
  }
}
