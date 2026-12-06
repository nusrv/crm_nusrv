import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import { CaptchaService } from './captcha.service';
describe('CAPTCHA validation binding', () => {
  it('requires success, exact configured hostname and login action for Turnstile', async () => {
    const service = new CaptchaService(new ConfigService({ CAPTCHA_PROVIDER: 'turnstile', CAPTCHA_SECRET: 'fixture-secret', WEB_URL: 'https://crm.example.test' }));
    const result = (hostname: string, action: string) => new Response(JSON.stringify({ success: true, hostname, action }), { status: 200 });
    const spy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(result('crm.example.test', 'login')).mockResolvedValueOnce(result('wrong.example.test', 'login')).mockResolvedValueOnce(result('crm.example.test', 'other'));
    try {
      await expect(service.verify('token')).resolves.toBe(true);
      await expect(service.verify('token')).resolves.toBe(false);
      await expect(service.verify('token')).resolves.toBe(false);
    } finally { spy.mockRestore(); }
  });
});
