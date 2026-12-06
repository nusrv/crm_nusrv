import { Body, Controller, Get, Header, HttpCode, Ip, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { ACCESS_COOKIE, REFRESH_COOKIE } from './auth.constants';
import type { AuthenticatedRequest } from './auth-user';
import { AuthService } from './auth.service';
import { LoginDto } from './login.dto';
import { Public } from './public.decorator';
import { LoginRateLimitGuard } from './auth-rate-limit.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Public()
  @Get('login-config')
  @Header('Cache-Control', 'no-store')
  loginConfig() {
    const provider = this.config.getOrThrow<string>('CAPTCHA_PROVIDER');
    return { provider, siteKey: ['turnstile', 'recaptcha'].includes(provider) ? this.config.getOrThrow<string>('CAPTCHA_SITE_KEY') : null };
  }

  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() input: LoginDto,
    @Ip() remoteAddress: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(input, remoteAddress);
    if (!('accessToken' in result)) return result;
    response.cookie(ACCESS_COOKIE, result.accessToken, this.accessCookieOptions());
    response.cookie(REFRESH_COOKIE, result.refreshToken, {
      ...this.baseCookieOptions(),
      expires: result.refreshExpiresAt,
      maxAge: Math.max(0, result.refreshExpiresAt.getTime() - Date.now()),
      path: '/api/v1/auth',
    });
    return { mfaRequired: false, user: result.user };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = (request.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    const result = await this.auth.refresh(refreshToken ?? '');
    response.cookie(ACCESS_COOKIE, result.accessToken, this.accessCookieOptions());
    return { user: result.user };
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = (request.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
    await this.auth.logout(refreshToken);
    response.clearCookie(ACCESS_COOKIE, this.accessCookieOptions());
    response.clearCookie(REFRESH_COOKIE, { ...this.baseCookieOptions(), path: '/api/v1/auth' });
  }

  @Get('me')
  @Header('Cache-Control', 'no-store')
  currentUser(@Req() request: AuthenticatedRequest) {
    return { user: request.user };
  }

  private baseCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'lax',
    };
  }

  private accessCookieOptions(): CookieOptions {
    return { ...this.baseCookieOptions(), path: '/' };
  }
}
