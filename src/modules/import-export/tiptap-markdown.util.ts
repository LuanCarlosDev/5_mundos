interface TipTapNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: TipTapNode[];
}

export function tiptapToMarkdown(doc: unknown): string {
  if (!doc || typeof doc !== 'object') {
    return '';
  }

  const renderInline = (nodes: TipTapNode[] = []): string =>
    nodes
      .map((node) => {
        if (node.type === 'wikiLink') {
          const label = String(node.attrs?.label ?? node.attrs?.targetId ?? '');
          return `[[${label}]]`;
        }
        if (node.type === 'hardBreak') {
          return '  \n';
        }
        let text = node.text ?? '';
        for (const mark of node.marks ?? []) {
          if (mark.type === 'bold') text = `**${text}**`;
          else if (mark.type === 'italic') text = `*${text}*`;
          else if (mark.type === 'code') text = `\`${text}\``;
          else if (mark.type === 'strike') text = `~~${text}~~`;
        }
        return text;
      })
      .join('');

  const renderBlock = (node: TipTapNode): string => {
    switch (node.type) {
      case 'doc':
        return (node.content ?? []).map(renderBlock).filter(Boolean).join('\n\n');
      case 'heading': {
        const level = Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6);
        return `${'#'.repeat(level)} ${renderInline(node.content)}`;
      }
      case 'paragraph':
        return renderInline(node.content);
      case 'bulletList':
        return (node.content ?? [])
          .map((item) => `- ${(item.content ?? []).map(renderBlock).join('\n  ')}`)
          .join('\n');
      case 'orderedList':
        return (node.content ?? [])
          .map((item, idx) => `${idx + 1}. ${(item.content ?? []).map(renderBlock).join('\n   ')}`)
          .join('\n');
      case 'blockquote':
        return (node.content ?? [])
          .map(renderBlock)
          .join('\n')
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
      case 'codeBlock': {
        const lang = String(node.attrs?.language ?? '');
        const code = (node.content ?? []).map((c) => c.text ?? '').join('');
        return `\`\`\`${lang}\n${code}\n\`\`\``;
      }
      case 'horizontalRule':
        return '---';
      default:
        return node.content ? node.content.map(renderBlock).join('\n') : renderInline([node]);
    }
  };

  return renderBlock(doc as TipTapNode).trim();
}
