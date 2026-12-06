import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CaptchaService } from './captcha.service';
import { JwtStrategy } from './jwt.strategy';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { LoginRateLimitGuard, IdentityMutationRateGuard } from './auth-rate-limit.guard';

import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';
import { MfaService } from './mfa.service';

@Module({
  imports: [PassportModule, JwtModule.register({})],
  controllers: [AuthController, StaffController],
  providers: [AuthService, CaptchaService, JwtStrategy, AuthRateLimitService, LoginRateLimitGuard, IdentityMutationRateGuard, StaffService, MfaService],
  exports: [AuthService],
})
export class IdentityModule {}
