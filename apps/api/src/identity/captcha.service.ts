import { isIP } from 'node:net';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface CaptchaProviderResponse {
  success?: boolean;
  hostname?: string;
  action?: string;
}

@Injectable()
export class CaptchaService {
  constructor(private readonly config: ConfigService) {}

  async verify(token: string | undefined, remoteAddress?: string): Promise<boolean> {
    const provider = this.config.getOrThrow<string>('CAPTCHA_PROVIDER');
    if (provider === 'none') return true;
    if (!token) return false;
    if (provider === 'mock') {
      return (
        this.config.get<string>('NODE_ENV') !== 'production' &&
        token === this.config.getOrThrow<string>('CAPTCHA_TEST_TOKEN')
      );
    }

    const endpoint =
      provider === 'turnstile'
        ? 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
        : 'https://www.google.com/recaptcha/api/siteverify';
    const body = new URLSearchParams({
      secret: this.config.getOrThrow<string>('CAPTCHA_SECRET'),
      response: token,
    });
    if (remoteAddress && isIP(remoteAddress) && !remoteAddress.startsWith('127.') && remoteAddress !== '::1' && !remoteAddress.startsWith('::ffff:127.')) body.set('remoteip', remoteAddress);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return false;
      const result = (await response.json()) as CaptchaProviderResponse;
      const expectedHost = new URL(this.config.getOrThrow<string>('WEB_URL')).hostname;
      return result.success === true && result.hostname === expectedHost && (provider !== 'turnstile' || result.action === 'login');
    } catch {
      return false;
    }
  }
}
