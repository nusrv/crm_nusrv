import { z } from 'zod';
import { ManualRenewalService } from './manual-renewal.service';
import { BadRequestException, Body, Controller, Delete, Get, Ip, Param, Post, Query, Req } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../identity/auth-user';
import { Roles } from '../../identity/roles.decorator';
import { CreateRenewalHoldDto, RenewalCaseListQueryDto } from './renewal-cases.dto';
import { RenewalCasesService } from './renewal-cases.service';

const decisionInput = z.object({ messageId: z.uuid().optional(), expectedRevision: z.number().int().nonnegative().optional() }).strict();
function parseDecision(input: unknown) {
  const parsed = decisionInput.safeParse(input ?? {});
  if (!parsed.success || (parsed.data.messageId && parsed.data.expectedRevision === undefined))
    throw new BadRequestException('Select a valid reply and current renewal revision.');
  return parsed.data;
}

@Controller('renewal-cases')
export class RenewalCasesController {
  constructor(private readonly renewalCases: RenewalCasesService, private readonly manual: ManualRenewalService) {}

  @Roles('ADMIN')
  @Get(':id/reminder-preview')
  prepare(@Param('id') id: string) { return this.manual.prepare(id); }
  @Roles('ADMIN')
  @Post(':id/send-reminder')
  send(@Param('id') id: string, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.manual.send(id, input, req.user.id);
  }
  @Roles('ADMIN')
  @Get(':id/replies')
  replies(@Param('id') id: string) { return this.manual.replies(id); }
  @Roles('ADMIN')
  @Post(':id/replies/:messageId/read')
  read(@Param('id') id: string, @Param('messageId') messageId: string, @Req() req: AuthenticatedRequest) {
    return this.manual.markRead(id, messageId, req.user.id);
  }
  @Roles('ADMIN')
  @Post(':id/replies/:messageId/unread')
  unread(@Param('id') id: string, @Param('messageId') messageId: string, @Req() req: AuthenticatedRequest) {
    return this.manual.markRead(id, messageId, req.user.id, false);
  }
  @Roles('ADMIN')
  @Delete(':id/outbox/:outboxId')
  removeOutbox(@Param('id') id: string, @Param('outboxId') outboxId: string, @Req() req: AuthenticatedRequest) {
    return this.manual.removeOutbox(id, outboxId, req.user.id);
  }
  @Roles('ADMIN')
  @Get(':id/outbox/:outboxId/evidence')
  evidence(@Param('id') id: string, @Param('outboxId') outboxId: string) {
    return this.manual.evidence(id, outboxId);
  }
  @Roles('ADMIN')
  @Post(':id/outbox/:outboxId/resend')
  resend(@Param('id') id: string, @Param('outboxId') outboxId: string, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.manual.resend(id, outboxId, input, req.user.id);
  }

  @Get()
  list(@Query() query: RenewalCaseListQueryDto) {
    return this.renewalCases.list(query);
  }

  // Declared before ':id' so this literal segment is matched first — otherwise Nest would treat
  // "summary" as an :id value and route here to findOne() instead.
  @Get('summary')
  summary() {
    return this.renewalCases.summary();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.renewalCases.findOne(id);
  }

  @Roles('ADMIN')
  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Ip() ip: string) {
    return this.renewalCases.remove(id, { actorId: req.user.id, ipAddress: ip });
  }

  @Roles('ADMIN')
  @Post(':id/holds')
  createHold(
    @Param('id') id: string,
    @Body() input: CreateRenewalHoldDto,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.renewalCases.createHold(id, input, { actorId: req.user.id, ipAddress: ip });
  }

  @Roles('ADMIN')
  @Post(':id/holds/:holdId/release')
  releaseHold(
    @Param('id') id: string,
    @Param('holdId') holdId: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.renewalCases.releaseHold(id, holdId, {
      actorId: req.user.id,
      ipAddress: ip,
    });
  }

  @Roles('ADMIN')
  @Post(':id/mark-awaiting-customer')
  markAwaitingCustomer(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Ip() ip: string,
  ) {
    return this.renewalCases.markAwaitingCustomer(id, { actorId: req.user.id, ipAddress: ip });
  }

  @Roles('ADMIN')
  @Post(':id/mark-accepted')
  markAccepted(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Ip() ip: string, @Body() input?: unknown) {
    return this.renewalCases.markAccepted(id, { actorId: req.user.id, ipAddress: ip }, parseDecision(input));
  }

  @Roles('ADMIN')
  @Post(':id/mark-do-not-renew')
  markDoNotRenew(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Ip() ip: string, @Body() input?: unknown) {
    return this.renewalCases.markDoNotRenew(id, { actorId: req.user.id, ipAddress: ip }, parseDecision(input));
  }

  @Roles('ADMIN')
  @Post(':id/needs-clarification')
  clarify(@Param('id') id: string, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.manual.review(id, true, req.user.id, input);
  }

  @Roles('ADMIN')
  @Post(':id/keep-in-review')
  keepInReview(@Param('id') id: string, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.manual.review(id, false, req.user.id, input);
  }

  @Roles('ADMIN')
  @Post(':id/mark-fulfilled')
  markFulfilled(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Ip() ip: string) {
    return this.renewalCases.markFulfilled(id, { actorId: req.user.id, ipAddress: ip });
  }
}
