import { openSecret, sealSecret } from './secret-box.util';

describe('secret box', () => {
  const original = process.env.JWT_SECRET;
  beforeEach(() => (process.env.JWT_SECRET = 'one'));
  afterAll(() => (process.env.JWT_SECRET = original));

  it('gives back what was sealed, and never the same bytes twice', () => {
    const sealed = sealSecret('IGAA-token');
    expect(sealed).not.toContain('IGAA-token');
    expect(sealSecret('IGAA-token')).not.toBe(sealed);
    expect(openSecret(sealed)).toBe('IGAA-token');
  });

  it('refuses a changed value and another JWT_SECRET', () => {
    const sealed = sealSecret('IGAA-token');
    const [v, iv, tag] = sealed.split('.');
    expect(() => openSecret([v, iv, tag, 'AAAA'].join('.'))).toThrow();
    process.env.JWT_SECRET = 'two';
    expect(() => openSecret(sealed)).toThrow();
  });
});
