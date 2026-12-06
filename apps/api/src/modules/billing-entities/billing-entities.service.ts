import { SecretEncryptionService } from '../../security/secret-encryption.service';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import { readArchivedIssuerNumbering } from './issuer-numbering-history';
import { retireMailbox } from '../mail/retire-mailbox';
import { ActorType } from '../../generated/prisma/enums';
import type { CreateBillingEntityDto, UpdateBillingEntityDto } from './billing-entities.dto';

const safeSelect = {
  id: true,
  code: true,
  customerCodePrefix: true,
  name: true,
  legalName: true,
  issuerType: true,
  legalNameAr: true,
  countryCode: true,
  paymentScope: true,
  taxNumber: true,
  address: true,
  invoiceEmail: true,
  active: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { customers: true } },
} as const;

@Injectable()
export class BillingEntitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly secrets: SecretEncryptionService,
  ) {}

  private prepareData<T extends CreateBillingEntityDto | UpdateBillingEntityDto>(input: T) {
    const { bankDetails, ...data } = input;
    return {
      ...data,
      ...(bankDetails === undefined
        ? {}
        : {
            bankDetailsCiphertext: bankDetails.trim()
              ? this.secrets.encrypt(bankDetails.trim())
              : null,
          }),
    };
  }

  list() {
    return this.prisma.billingEntity.findMany({ select: safeSelect, orderBy: { name: 'asc' } });
  }

  async findOne(id: string) {
    const entity = await this.prisma.billingEntity.findUnique({
      where: { id },
      select: safeSelect,
    });
    if (!entity) throw new NotFoundException('Billing Entity not found.');
    return entity;
  }

  async create(input: CreateBillingEntityDto, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Serialize creation/deletion of issuer identity and restore numbering high-water marks.
        await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
        const archived = await readArchivedIssuerNumbering(tx, input.code, input.customerCodePrefix);
        const entity = await tx.billingEntity.create({
          data: { ...this.prepareData(input), lastInvoiceCounter: archived.invoiceCounter },
          select: safeSelect,
        });
        // Pre-create the sequence row here rather than relying solely on CustomerCodeService's
        // upsert-on-first-use: it closes the (extremely unlikely, but real) race where the very
        // first two customers under a brand-new Billing Entity are created concurrently before
        // any sequence row exists for it.
        await tx.customerCodeSequence.create({ data: { billingEntityId: entity.id, lastValue: archived.customerCounter } });
        if (archived.years.length) await tx.invoiceSequence.createMany({ data: archived.years.map(year => ({ ...year, billingEntityId: entity.id })) });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'billing_entity.created',
            subjectType: 'BillingEntity',
            subjectId: entity.id,
            newState: entity,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return entity;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, input: UpdateBillingEntityDto, context: MutationContext) {
    const oldState = await this.findOne(id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const entity = await tx.billingEntity.update({
          where: { id },
          data: this.prepareData(input),
          select: safeSelect,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'billing_entity.updated',
            subjectType: 'BillingEntity',
            subjectId: entity.id,
            oldState,
            newState: entity,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return entity;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async remove(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM billing_entities WHERE id = ${id} FOR UPDATE`;
        const record = await tx.billingEntity.findUnique({ where: { id }, select: { ...safeSelect, lastInvoiceCounter: true } });
        if (!record) throw new NotFoundException('Billing entity not found.');
        const pending = await tx.invoice.count({ where: { billingEntityLiveId: id, OR: [
          { submissionLock: { not: null } }, { submissions: { some: { outcome: { in: ['PENDING', 'UNKNOWN'] } } } },
        ] } });
        if (pending) throw new ConflictException('Review pending or uncertain invoice submissions before deleting the issuer.');
        const mailboxes = await tx.mailConfiguration.findMany({ where: { billingEntityId: id }, select: { id: true } });
        const connections = await tx.joFotaraConnection.findMany({ where: { billingEntityId: id }, select: { id: true, displayName: true } });
        if (connections.length && await tx.fawtaraSubmission.count({ where: {
          joFotaraConnectionId: { in: connections.map(connection => connection.id) }, outcome: { in: ['PENDING', 'UNKNOWN'] },
        } })) throw new ConflictException('Review uncertain JoFotara submissions before deleting the issuer.');
        for (const mailbox of mailboxes) await retireMailbox(tx, this.audit, mailbox.id, context);
        for (const connection of connections) {
          await tx.joFotaraConnection.delete({ where: { id: connection.id } });
          await this.audit.record({ actorType: ActorType.USER, actorId: context.actorId,
            eventKey: 'jofotara.connection_deleted', subjectType: 'JoFotaraConnection', subjectId: connection.id,
            oldState: { ...connection, billingEntityId: id }, newState: { deleted: true },
            metadata: { issuerDeleted: true }, ipAddress: context.ipAddress }, tx);
        }
        const readyRows = await tx.legacyImportRow.findMany({ where: { billingEntityId: id, status: 'READY_FOR_APPROVAL' }, select: { id: true, batchId: true } });
        if (readyRows.length) {
          await tx.legacyImportRow.updateMany({ where: { id: { in: readyRows.map(row => row.id) }, status: 'READY_FOR_APPROVAL' }, data: {
            status: 'REQUIRES_MANUAL_REVIEW', validationStatus: 'INVALID', manualReviewReason: 'Select an existing issuer before approval.',
            validationIssues: ['The mapped issuer was deleted. Select an existing issuer before approval.'],
          } });
          await tx.legacyImportBatch.updateMany({ where: { id: { in: [...new Set(readyRows.map(row => row.batchId))] } }, data: { status: 'IN_REVIEW' } });
        }
        const imports = await tx.legacyImportRow.updateMany({ where: { billingEntityId: id }, data: { billingEntityId: null } });
        const sequence = await tx.customerCodeSequence.findUnique({ where: { billingEntityId: id } });
        const years = await tx.invoiceSequence.findMany({ where: { billingEntityId: id }, select: { year: true, lastValue: true } });
        // The append-only numbering history survives issuer deletion, separately keyed by
        // immutable customer prefix and issuer code. An explicit re-creation restores maxima.
        await this.audit.record({ actorType: ActorType.USER, actorId: context.actorId,
          eventKey: 'billing_entity.numbering_retired', subjectType: 'CustomerCodePrefix',
          subjectId: record.customerCodePrefix.toUpperCase(), metadata: { lastValue: sequence?.lastValue ?? 0, originalIssuerId: id },
          ipAddress: context.ipAddress }, tx);
        await this.audit.record({ actorType: ActorType.USER, actorId: context.actorId,
          eventKey: 'billing_entity.numbering_retired', subjectType: 'BillingEntityCode',
          subjectId: record.code.toUpperCase(), metadata: { invoiceCounter: record.lastInvoiceCounter.toString(), years, originalIssuerId: id },
          ipAddress: context.ipAddress }, tx);
        const customers = await tx.customer.updateMany({ where: { billingEntityLiveId: id }, data: { billingEntityLiveId: null, billingEntityNameSnapshot: record.name } });
        const invoices = await tx.invoice.updateMany({ where: { billingEntityLiveId: id }, data: { billingEntityLiveId: null, revision: { increment: 1 } } });
        await tx.invoiceBrandingProfile.deleteMany({ where: { billingEntityId: id } });
        await tx.invoiceBrandingAsset.updateMany({ where: { billingEntityLiveId: id }, data: { billingEntityLiveId: null } });
        // Immutable assets keep their original issuer ID and remain available to invoice/receipt snapshots.
        // Do not erase branding bytes referenced by historical receipt revisions.
        await tx.invoiceSequence.deleteMany({ where: { billingEntityId: id } });
        await tx.customerCodeSequence.deleteMany({ where: { billingEntityId: id } });
        await tx.billingEntity.delete({ where: { id } });
        // Explicit safe fields only; never log financial secrets or a BigInt counter.
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'billing_entity.deleted',
          subjectType: 'BillingEntity', subjectId: id,
          oldState: { id, code: record.code, name: record.name, customerCodePrefix: record.customerCodePrefix }, newState: { deleted: true },
          metadata: { detachedCustomers: customers.count, detachedInvoices: invoices.count, detachedImportRows: imports.count, importRowsReturnedToReview: readyRows.length, mailboxesDeleted: mailboxes.length, joFotaraConnectionsDeleted: connections.length },
          ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }
}
