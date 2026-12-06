import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CaptchaService } from './captcha.service';
import { JwtStrategy } from './jwt.strategy';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { LoginRateLimitGuard, IdentityMutationRateGuard } from './auth-rate-limit.guard';

@Module({
  imports: [PassportModule, JwtModule.register({})],
  controllers: [AuthController],
  providers: [AuthService, CaptchaService, JwtStrategy, AuthRateLimitService, LoginRateLimitGuard, IdentityMutationRateGuard],
  exports: [AuthService],
})
export class IdentityModule {}
