import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';
import type {
  UpdateNotificationRuleDto,
  UpdateReminderRuleDto,
  UpdateRenewalTemplateDto,
} from './renewal-cases.dto';
import { RenewalTemplateRenderer } from './renewal-template.renderer';

@Injectable()
export class RenewalConfigurationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly renderer: RenewalTemplateRenderer,
  ) {}

  async removeReminderRule(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM reminder_rules WHERE id = ${id} FOR UPDATE`;
        const record = await tx.reminderRule.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Reminder rule not found.');
        const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
          SELECT id, status FROM communication_outbox WHERE reminder_rule_id = ${id} FOR UPDATE`;
        if (rows.some(row => row.status === 'PROCESSING')) {
          throw new ConflictException('A message is currently being sent. Retry after the send attempt finishes.');
        }
        // Cancel only queued messages with a safe replay state; uncertain attempts remain
        // available to the established quarantine/evidence workflow. Keep all historical rows.
        const cancelled = await tx.communicationOutbox.updateMany({
          where: { reminderRuleId: id, status: 'QUEUED', smtpUncertain: false,
            OR: [{ attempts: 0 }, { smtpRetrySafe: true }] },
          data: { status: 'CANCELLED', smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Rule deleted by administrator.' },
        });
        const detached = await tx.communicationOutbox.updateMany({
          where: { reminderRuleId: id }, data: { reminderRuleId: null },
        });
        await tx.reminderRule.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.reminder_rule.deleted',
          subjectType: 'ReminderRule', subjectId: id, oldState: record, newState: { deleted: true },
          metadata: { detachedMessages: detached.count, cancelledMessages: cancelled.count },
          ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async removeTemplate(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM renewal_templates WHERE id = ${id} FOR UPDATE`;
        const record = await tx.renewalTemplate.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Reminder template not found.');
        const rules = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM reminder_rules WHERE template_id = ${id} FOR UPDATE`;
        const ruleIds = rules.map(rule => rule.id);
        if (ruleIds.length) {
          const outbox = await tx.$queryRaw<Array<{ status: string }>>`
            SELECT o.status FROM communication_outbox o JOIN reminder_rules r ON r.id = o.reminder_rule_id
            WHERE r.template_id = ${id} FOR UPDATE`;
          if (outbox.some(row => row.status === 'PROCESSING')) {
            throw new ConflictException('A message is currently being sent. Retry after the send attempt finishes.');
          }
          await tx.communicationOutbox.updateMany({
            where: { reminderRuleId: { in: ruleIds }, status: 'QUEUED', smtpUncertain: false,
              OR: [{ attempts: 0 }, { smtpRetrySafe: true }] },
            data: { status: 'CANCELLED', smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Template deleted by administrator.' },
          });
          await tx.reminderRule.updateMany({ where: { id: { in: ruleIds }, templateId: id },
            data: { templateId: null, enabled: false } });
        }
        await tx.renewalTemplate.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.template.deleted',
          subjectType: 'RenewalTemplate', subjectId: id, oldState: record, newState: { deleted: true },
          metadata: { disabledRuleIds: ruleIds }, ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async removeNotificationRule(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM notification_rules WHERE id = ${id} FOR UPDATE`;
        const record = await tx.notificationRule.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Notification rule not found.');
        const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
          SELECT id, status FROM communication_outbox WHERE notification_rule_id = ${id} FOR UPDATE`;
        if (rows.some(row => row.status === 'PROCESSING')) {
          throw new ConflictException('A message is currently being sent. Retry after the send attempt finishes.');
        }
        // Cancel only queued messages with a safe replay state; uncertain attempts remain
        // available to the established quarantine/evidence workflow. Keep all historical rows.
        const cancelled = await tx.communicationOutbox.updateMany({
          where: { notificationRuleId: id, status: 'QUEUED', smtpUncertain: false,
            OR: [{ attempts: 0 }, { smtpRetrySafe: true }] },
          data: { status: 'CANCELLED', smtpRetrySafe: false, nextAttemptAt: null, lastError: 'Rule deleted by administrator.' },
        });
        const detached = await tx.communicationOutbox.updateMany({
          where: { notificationRuleId: id }, data: { notificationRuleId: null },
        });
        await tx.notificationRule.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.notification_rule.deleted',
          subjectType: 'NotificationRule', subjectId: id, oldState: record, newState: { deleted: true },
          metadata: { detachedMessages: detached.count, cancelledMessages: cancelled.count },
          ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async getConfiguration() {
    const [templates, reminderRules, notificationRules] = await Promise.all([
      this.prisma.renewalTemplate.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.reminderRule.findMany({
        include: { template: true },
        orderBy: { daysBeforeDue: 'desc' },
      }),
      this.prisma.notificationRule.findMany({ orderBy: { daysBeforeDue: 'desc' } }),
    ]);
    return { templates, reminderRules, notificationRules };
  }

  async updateReminderRule(id: string, input: UpdateReminderRuleDto, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      // Serialize with template deletion, including a change of the selected template.
      if (input.templateId) {
        await tx.$queryRaw`SELECT id FROM renewal_templates WHERE id = ${input.templateId} FOR UPDATE`;
        if (!(await tx.renewalTemplate.findUnique({ where: { id: input.templateId }, select: { id: true } }))) {
          throw new BadRequestException('Renewal template does not exist.');
        }
      }
      await tx.$queryRaw`SELECT id FROM reminder_rules WHERE id = ${id} FOR UPDATE`;
      const oldState = await tx.reminderRule.findUnique({ where: { id } });
      if (!oldState) throw new NotFoundException('Reminder Rule not found.');
      const templateId = input.templateId === undefined ? oldState.templateId : input.templateId;
      const enabled = input.enabled ?? oldState.enabled;
      if (enabled && !templateId) throw new BadRequestException('Select a template before enabling this rule.');
      const rule = await tx.reminderRule.update({ where: { id }, data: input });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'renewal.reminder_rule.updated',
          subjectType: 'ReminderRule',
          subjectId: id,
          oldState,
          newState: rule,
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return rule;
    });
  }

  async updateTemplate(id: string, input: UpdateRenewalTemplateDto, context: MutationContext) {
    const oldState = await this.prisma.renewalTemplate.findUnique({ where: { id } });
    if (!oldState) throw new NotFoundException('Renewal template not found.');
    this.renderer.validate(input.subjectTemplate ?? oldState.subjectTemplate);
    this.renderer.validate(input.bodyTemplate ?? oldState.bodyTemplate);
    return this.prisma.$transaction(async (tx) => {
      const template = await tx.renewalTemplate.update({ where: { id }, data: input });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'renewal.template.updated',
          subjectType: 'RenewalTemplate',
          subjectId: id,
          oldState,
          newState: template,
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return template;
    });
  }

  async updateNotificationRule(
    id: string,
    input: UpdateNotificationRuleDto,
    context: MutationContext,
  ) {
    const oldState = await this.prisma.notificationRule.findUnique({ where: { id } });
    if (!oldState) throw new NotFoundException('Notification Rule not found.');
    this.renderer.validate(input.subjectTemplate ?? oldState.subjectTemplate);
    this.renderer.validate(input.bodyTemplate ?? oldState.bodyTemplate);
    const data = {
      ...input,
      recipientRoles: input.recipientRoles ? asJson(input.recipientRoles) : undefined,
      recipientEmails: input.recipientEmails
        ? asJson(input.recipientEmails.map((email) => email.trim().toLowerCase()))
        : undefined,
    };
    return this.prisma.$transaction(async (tx) => {
      const rule = await tx.notificationRule.update({ where: { id }, data });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'renewal.notification_rule.updated',
          subjectType: 'NotificationRule',
          subjectId: id,
          oldState,
          newState: rule,
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return rule;
    });
  }
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
