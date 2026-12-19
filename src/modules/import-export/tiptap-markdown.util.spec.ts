import { tiptapToMarkdown } from './tiptap-markdown.util';

describe('tiptapToMarkdown', () => {
  it('converte headings, parágrafos, negrito, listas e wikiLinks para Markdown', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'A Guerra Antiga' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Rei ', marks: [{ type: 'bold' }] },
            {
              type: 'wikiLink',
              attrs: { targetType: 'ENTITY', targetId: 'id-1', label: 'Tharion' },
            },
            { type: 'text', text: ' venceu a batalha.' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 1' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item 2' }] }] },
          ],
        },
      ],
    };

    const md = tiptapToMarkdown(doc);
    expect(md).toContain('## A Guerra Antiga');
    expect(md).toContain('**Rei **[[Tharion]] venceu a batalha.');
    expect(md).toContain('- Item 1\n- Item 2');
  });
});
