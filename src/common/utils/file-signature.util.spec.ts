import { detectMimeTypeFromBuffer, sanitizeFilename } from './file-signature.util';

describe('file-signature.util', () => {
  it('detecta PNG, JPEG, WEBP e PDF por magic bytes', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const webp = Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'binary');
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
    const fake = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');

    expect(detectMimeTypeFromBuffer(png)).toBe('image/png');
    expect(detectMimeTypeFromBuffer(jpg)).toBe('image/jpeg');
    expect(detectMimeTypeFromBuffer(webp)).toBe('image/webp');
    expect(detectMimeTypeFromBuffer(pdf)).toBe('application/pdf');
    expect(detectMimeTypeFromBuffer(fake)).toBeNull();
  });

  it('sanitiza nomes de arquivo removendo caracteres perigosos', () => {
    expect(sanitizeFilename('../../mapa <norte>?.png')).toBe('.._.._mapa__norte__.png');
  });
});
