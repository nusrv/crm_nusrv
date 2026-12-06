import { Body, Controller, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Roles } from './roles.decorator';
import type { AuthenticatedRequest } from './auth-user';
import { IdentityMutationRateGuard } from './auth-rate-limit.guard';
import { StaffService } from './staff.service';
import { ChangePasswordDto, ConfirmMfaDto, CreateStaffDto, ReauthenticateDto, StaffActiveDto } from './staff.dto';

@Controller('staff')
@Roles('ADMIN')
@UseGuards(IdentityMutationRateGuard)
@Header('Cache-Control', 'no-store')
export class StaffController {
  constructor(private readonly staff: StaffService) {}
  @Get() list() { return this.staff.list(); }
  @Post() create(@Req() req: AuthenticatedRequest, @Body() input: CreateStaffDto) { return this.staff.create(req.user, input); }
  @Post(':id/active') active(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() input: StaffActiveDto) { return this.staff.setActive(req.user, id, input); }
  @Post(':id/reset') reset(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() input: ReauthenticateDto) { return this.staff.reset(req.user, id, input); }
  @Post('self/password') password(@Req() req: AuthenticatedRequest, @Body() input: ChangePasswordDto) { return this.staff.changePassword(req.user, input); }
  @Post('self/mfa/start') start(@Req() req: AuthenticatedRequest, @Body() input: ReauthenticateDto) { return this.staff.startMfa(req.user, input); }
  @Post('self/mfa/confirm') confirm(@Req() req: AuthenticatedRequest, @Body() input: ConfirmMfaDto) { return this.staff.confirmMfa(req.user, input); }
  @Post('self/mfa/disable') disable(@Req() req: AuthenticatedRequest, @Body() input: ReauthenticateDto) { return this.staff.disableMfa(req.user, input); }
}
