interface TipTapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: TipTapNode[];
}

export interface ExtractedWikiLink {
  targetType: 'DOCUMENT' | 'ENTITY' | 'TIMELINE_EVENT' | 'MAP' | 'MARKER';
  targetId: string;
  linkText?: string;
}

/**
 * Extrai texto plano de um documento JSON TipTap/ProseMirror para indexação FTS (tsvector).
 */
export function extractPlainTextFromTipTap(doc: unknown): string {
  if (!doc || typeof doc !== 'object') {
    return '';
  }

  const chunks: string[] = [];

  const walk = (node: TipTapNode): void => {
    if (typeof node.text === 'string') {
      chunks.push(node.text);
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (child && typeof child === 'object') {
          walk(child);
        }
      }
      if (
        node.type === 'paragraph' ||
        node.type === 'heading' ||
        node.type === 'listItem' ||
        node.type === 'blockquote'
      ) {
        chunks.push('\n');
      }
    }
  };

  walk(doc as TipTapNode);
  return chunks
    .join(' ')
    .replace(/\s+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const VALID_TARGET_TYPES = new Set([
  'DOCUMENT',
  'ENTITY',
  'TIMELINE_EVENT',
  'MAP',
  'MARKER',
]);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Extrai nós `wikiLink` de um documento JSON TipTap para alimentar a tabela de backlinks.
 */
export function extractWikiLinksFromTipTap(doc: unknown): ExtractedWikiLink[] {
  if (!doc || typeof doc !== 'object') {
    return [];
  }

  const links: ExtractedWikiLink[] = [];
  const seen = new Set<string>();

  const walk = (node: TipTapNode): void => {
    if (node.type === 'wikiLink' && node.attrs) {
      const targetType = String(node.attrs.targetType ?? '').toUpperCase();
      const targetId = String(node.attrs.targetId ?? '');
      const linkText =
        typeof node.attrs.label === 'string'
          ? node.attrs.label
          : typeof node.attrs.linkText === 'string'
            ? node.attrs.linkText
            : undefined;

      if (VALID_TARGET_TYPES.has(targetType) && UUID_REGEX.test(targetId)) {
        const key = `${targetType}:${targetId}`;
        if (!seen.has(key)) {
          seen.add(key);
          links.push({
            targetType: targetType as ExtractedWikiLink['targetType'],
            targetId,
            linkText: linkText?.slice(0, 200),
          });
        }
      }
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (child && typeof child === 'object') {
          walk(child);
        }
      }
    }
  };

  walk(doc as TipTapNode);
  return links;
}
