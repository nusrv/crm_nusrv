import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';
import { CustomerEmailResolutionService } from './customer-email-resolution.service';
import type {
  CreateCustomerEmailAddressDto,
  CreateCustomerPhoneNumberDto,
  UpdateCustomerEmailAddressDto,
  UpdateCustomerPhoneNumberDto,
} from './customers.dto';

@Injectable()
export class CustomerChannelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly emailResolution: CustomerEmailResolutionService,
  ) {}

  async list(customerId: string) {
    await this.requireCustomer(customerId);
    const [emailAddresses, phoneNumbers] = await Promise.all([
      this.prisma.customerEmailAddress.findMany({
        where: { customerId },
        orderBy: [{ primary: 'desc' }, { createdAt: 'asc' }],
      }),
      this.prisma.customerPhoneNumber.findMany({
        where: { customerId },
        orderBy: [{ primary: 'desc' }, { createdAt: 'asc' }],
      }),
    ]);
    return { emailAddresses, phoneNumbers };
  }

  async createEmail(
    customerId: string,
    input: CreateCustomerEmailAddressDto,
    context: MutationContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const customer = await tx.customer.findUnique({ where: { id: customerId } });
      if (!customer) throw new NotFoundException('Customer not found.');
      if (input.primary) {
        await tx.customerEmailAddress.updateMany({
          where: { customerId, primary: true },
          data: { primary: false },
        });
      }
      const emailAddress = await tx.customerEmailAddress.create({
        data: { ...input, customerId },
      });
      await this.syncPrimaryEmailScalar(tx, customerId);
      if (!input.primary && !customer.secondaryEmail) {
        await tx.customer.update({
          where: { id: customerId },
          data: { secondaryEmail: input.email },
        });
      }
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.email_address_created',
          subjectType: 'CustomerEmailAddress',
          subjectId: emailAddress.id,
          newState: emailAddress,
          metadata: { customerId },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return emailAddress;
    });
  }

  async updateEmail(
    customerId: string,
    emailId: string,
    input: UpdateCustomerEmailAddressDto,
    context: MutationContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const oldState = await tx.customerEmailAddress.findFirst({ where: { id: emailId, customerId } });
      if (!oldState) throw new NotFoundException('Customer email address not found.');
      if (input.primary) {
        await tx.customerEmailAddress.updateMany({
          where: { customerId, primary: true, id: { not: emailId } },
          data: { primary: false },
        });
      }
      const emailAddress = await tx.customerEmailAddress.update({
        where: { id: emailId },
        data: input,
      });
      // Covers every case uniformly — promotion, demotion, activation, and deactivation — by
      // re-resolving the authoritative primary after the write, rather than only handling the
      // "this row is now the active primary" direction and leaving the scalar stale otherwise.
      await this.syncPrimaryEmailScalar(tx, customerId);
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.email_address_updated',
          subjectType: 'CustomerEmailAddress',
          subjectId: emailAddress.id,
          oldState,
          newState: emailAddress,
          metadata: { customerId },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return emailAddress;
    });
  }

  async createPhone(
    customerId: string,
    input: CreateCustomerPhoneNumberDto,
    context: MutationContext,
  ) {
    this.validatePhone(input.phoneNumber, input.countryCallingCode);
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const customer = await tx.customer.findUnique({ where: { id: customerId } });
      if (!customer) throw new NotFoundException('Customer not found.');
      if (input.primary) {
        await tx.customerPhoneNumber.updateMany({
          where: { customerId, primary: true },
          data: { primary: false },
        });
      }
      const phoneNumber = await tx.customerPhoneNumber.create({
        data: { ...input, customerId },
      });
      if (input.primary || !customer.phone) {
        await tx.customer.update({ where: { id: customerId }, data: { phone: input.phoneNumber } });
      }
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.phone_number_created',
          subjectType: 'CustomerPhoneNumber',
          subjectId: phoneNumber.id,
          newState: phoneNumber,
          metadata: { customerId, format: 'E.164' },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return phoneNumber;
    });
  }

  async updatePhone(
    customerId: string,
    phoneId: string,
    input: UpdateCustomerPhoneNumberDto,
    context: MutationContext,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const oldState = await tx.customerPhoneNumber.findFirst({ where: { id: phoneId, customerId } });
      if (!oldState) throw new NotFoundException('Customer phone number not found.');
      this.validatePhone(
        input.phoneNumber ?? oldState.phoneNumber,
        input.countryCallingCode ?? oldState.countryCallingCode,
      );
      if (input.primary) {
        await tx.customerPhoneNumber.updateMany({
          where: { customerId, primary: true, id: { not: phoneId } },
          data: { primary: false },
        });
      }
      const phoneNumber = await tx.customerPhoneNumber.update({
        where: { id: phoneId },
        data: input,
      });
      if (phoneNumber.primary && phoneNumber.active) {
        await tx.customer.update({
          where: { id: customerId },
          data: { phone: phoneNumber.phoneNumber },
        });
      }
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'customer.phone_number_updated',
          subjectType: 'CustomerPhoneNumber',
          subjectId: phoneNumber.id,
          oldState,
          newState: phoneNumber,
          metadata: { customerId, format: 'E.164' },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return phoneNumber;
    });
  }

  async removeEmail(customerId: string, emailId: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const record = await tx.customerEmailAddress.findFirst({ where: { id: emailId, customerId } });
      if (!record) throw new NotFoundException('Customer email address not found.');
      await tx.customerEmailAddress.delete({ where: { id: emailId } });
      // A matching older combined contact must not resurrect the deleted recipient.
      await tx.customerContact.updateMany({ where: { customerId, email: record.email }, data: { email: null } });
      // Clear legacy fallback instead of allowing a deleted address to become a recipient again.
      const primary = await tx.customerEmailAddress.findFirst({
        where: { customerId, primary: true, active: true }, orderBy: { createdAt: 'asc' },
      });
      await tx.customer.updateMany({ where: { id: customerId }, data: { primaryEmail: primary?.email ?? '' } });
      await tx.customer.updateMany({ where: { id: customerId, secondaryEmail: record.email }, data: { secondaryEmail: null } });
      await this.audit.record({
        actorType: ActorType.USER, actorId: context.actorId, eventKey: 'customer.email_address_deleted',
        subjectType: 'CustomerEmailAddress', subjectId: emailId, oldState: record,
        newState: { deleted: true }, metadata: { customerId }, ipAddress: context.ipAddress,
      }, tx);
      return { id: emailId, deleted: true };
    });
  }

  async removePhone(customerId: string, phoneId: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId} FOR UPDATE`;
      const record = await tx.customerPhoneNumber.findFirst({ where: { id: phoneId, customerId } });
      if (!record) throw new NotFoundException('Customer phone number not found.');
      await tx.customerPhoneNumber.delete({ where: { id: phoneId } });
      await tx.customerContact.updateMany({ where: { customerId, phone: record.phoneNumber }, data: { phone: null } });
      const primary = await tx.customerPhoneNumber.findFirst({
        where: { customerId, primary: true, active: true }, orderBy: { createdAt: 'asc' },
      });
      await tx.customer.updateMany({ where: { id: customerId, phone: record.phoneNumber }, data: { phone: primary?.phoneNumber ?? null } });
      await this.audit.record({
        actorType: ActorType.USER, actorId: context.actorId, eventKey: 'customer.phone_number_deleted',
        subjectType: 'CustomerPhoneNumber', subjectId: phoneId, oldState: record,
        newState: { deleted: true }, metadata: { customerId }, ipAddress: context.ipAddress,
      }, tx);
      return { id: phoneId, deleted: true };
    });
  }

  // Keeps Customer.primaryEmail (the backward-compatible scalar) synchronized with the
  // authoritative normalized-channel resolution after any email-channel write. Only ever writes
  // the scalar when the resolver finds a real active normalized primary (NORMALIZED_PRIMARY) — if
  // none exists right now, the scalar is deliberately left untouched rather than invented or
  // cleared: nothing reading through CustomerEmailResolutionService will trust it once normalized
  // channel data exists anyway (see that service's doc comment).
  private async syncPrimaryEmailScalar(
    tx: Prisma.TransactionClient,
    customerId: string,
  ): Promise<void> {
    const resolved = await this.emailResolution.resolvePrimaryRecipient(customerId, tx);
    if (resolved?.source === 'NORMALIZED_PRIMARY') {
      await tx.customer.update({ where: { id: customerId }, data: { primaryEmail: resolved.email } });
    }
  }

  private async requireCustomer(customerId: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer not found.');
  }

  private validatePhone(phone: string, countryCallingCode: string): void {
    if (!phone.startsWith(countryCallingCode)) {
      throw new BadRequestException(
        'The E.164 phone number must start with the selected country calling code.',
      );
    }
  }
}
