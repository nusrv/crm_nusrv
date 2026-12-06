import { Body, Controller, Delete, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Roles } from './roles.decorator';
import type { AuthenticatedRequest } from './auth-user';
import { IdentityMutationRateGuard } from './auth-rate-limit.guard';
import { StaffService } from './staff.service';
import { ChangePasswordDto, ConfirmMfaDto, CreateStaffDto, ReauthenticateDto, StaffActiveDto } from './staff.dto';

@Controller('staff')
@Roles('ADMIN')
@UseGuards(IdentityMutationRateGuard)
export class StaffController {
  constructor(private readonly staff: StaffService) {}
  @Get() @Header('Cache-Control', 'no-store') list() { return this.staff.list(); }
  @Post() @Header('Cache-Control', 'no-store') create(@Req() req: AuthenticatedRequest, @Body() input: CreateStaffDto) { return this.staff.create(req.user, input); }
  @Post(':id/active') @Header('Cache-Control', 'no-store') active(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() input: StaffActiveDto) { return this.staff.setActive(req.user, id, input); }
  @Delete(':id') @Header('Cache-Control', 'no-store') remove(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() input: ReauthenticateDto) { return this.staff.remove(req.user, id, input); }
  @Post(':id/reset') @Header('Cache-Control', 'no-store') reset(@Req() req: AuthenticatedRequest, @Param('id') id: string, @Body() input: ReauthenticateDto) { return this.staff.reset(req.user, id, input); }
  @Post('self/password') @Header('Cache-Control', 'no-store') password(@Req() req: AuthenticatedRequest, @Body() input: ChangePasswordDto) { return this.staff.changePassword(req.user, input); }
  @Post('self/mfa/start') @Header('Cache-Control', 'no-store') start(@Req() req: AuthenticatedRequest, @Body() input: ReauthenticateDto) { return this.staff.startMfa(req.user, input); }
  @Post('self/mfa/confirm') @Header('Cache-Control', 'no-store') confirm(@Req() req: AuthenticatedRequest, @Body() input: ConfirmMfaDto) { return this.staff.confirmMfa(req.user, input); }
  @Post('self/mfa/disable') @Header('Cache-Control', 'no-store') disable(@Req() req: AuthenticatedRequest, @Body() input: ReauthenticateDto) { return this.staff.disableMfa(req.user, input); }
}
