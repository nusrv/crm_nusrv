import { readFileSync } from 'node:fs';
import { join } from 'node:path';
describe('production login UI contract', () => {
  it('loads public provider config and resets the single-use challenge after submission', () => {
    const source = readFileSync(join(process.cwd(), '..', 'web', 'components', 'login-form.tsx'), 'utf8');
    expect(source).toContain('/auth/login-config');
    expect(source).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
    expect(source).toContain("action: 'login'");
    expect(source).toContain('captchaToken: token');
    expect(source).toContain('widget.current.api.reset');
    expect(source).not.toContain('CAPTCHA_SECRET');
    expect(source).toContain("config?.provider === 'mock'");
  });
});
