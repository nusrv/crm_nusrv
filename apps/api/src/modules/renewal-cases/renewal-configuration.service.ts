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
        const record = await tx.reminderRule.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Reminder rule not found.');
        if (await tx.communicationOutbox.count({ where: { reminderRuleId: id } })) {
          throw new ConflictException('This rule is linked to recorded messages. Disable it to preserve their history.');
        }
        await tx.reminderRule.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.reminder_rule.deleted',
          subjectType: 'ReminderRule', subjectId: id, oldState: record, newState: { deleted: true },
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
        const record = await tx.renewalTemplate.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Reminder template not found.');
        if (await tx.reminderRule.count({ where: { templateId: id } })) {
          throw new ConflictException('Reassign reminder rules that use this template before deleting it.');
        }
        await tx.renewalTemplate.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.template.deleted',
          subjectType: 'RenewalTemplate', subjectId: id, oldState: record, newState: { deleted: true },
          ipAddress: context.ipAddress,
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
        const record = await tx.notificationRule.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Notification rule not found.');
        if (await tx.communicationOutbox.count({ where: { notificationRuleId: id } })) {
          throw new ConflictException('This rule is linked to recorded messages. Disable it to preserve their history.');
        }
        await tx.notificationRule.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'renewal.notification_rule.deleted',
          subjectType: 'NotificationRule', subjectId: id, oldState: record, newState: { deleted: true },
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
    const oldState = await this.prisma.reminderRule.findUnique({ where: { id } });
    if (!oldState) throw new NotFoundException('Reminder Rule not found.');
    if (input.templateId) {
      const template = await this.prisma.renewalTemplate.findUnique({
        where: { id: input.templateId },
        select: { id: true },
      });
      if (!template) throw new BadRequestException('Renewal template does not exist.');
    }
    return this.prisma.$transaction(async (tx) => {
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
