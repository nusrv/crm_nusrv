import { requireCurrentOperator } from '../../identity/current-operator';
import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { pageMetadata } from '../../common/page-query.dto';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import {
  ActorType,
  CustomerStatus,
  LegacyCustomerResolution,
  LegacyImportBatchStatus,
  LegacyImportRowStatus,
  LegacyValidationStatus,
} from '../../generated/prisma/enums';
import { SecretEncryptionService } from '../../security/secret-encryption.service';
import { CustomerCodeService } from '../customers/customer-code.service';
import { SubscriptionCodeService } from '../subscriptions/subscription-code.service';
import type {
  ImportBatchListQueryDto,
  ImportRowListQueryDto,
  LegacyCustomerMappingDto,
  LegacySubscriptionMappingDto,
  ReviewLegacyRowDto,
} from './legacy-import.dto';
import { parseCanonicalWorkbook } from './canonical-workbook.parser';
import {
  classifyLegacyValues,
  detectCanonicalWorkbook,
  intervalToFrequency,
  parseLegacyWorkbook,
  type LegacySuggestions,
  type ParsedLegacyRow,
} from './legacy-workbook.parser';
import { splitBilingualName } from './name-language.util';

export interface UploadedLegacyFile {
  originalname: string;
  size: number;
  buffer: Buffer;
}

interface DuplicateCandidate {
  customerId: string;
  customerCode: string;
  nameEn: string | null;
  nameAr: string | null;
  reasons: string[];
  score: number;
}

interface ApprovedMapping {
  customerResolution: LegacyCustomerResolution;
  candidateCustomerId?: string;
  customer?: LegacyCustomerMappingDto;
  subscriptions: LegacySubscriptionMappingDto[];
}

export const ACTIVE_SUBSCRIPTIONS_SHEET = 'Active_Subscriptions';
export const OUT_OF_SCOPE_REASON =
  'Preserved from the source workbook but excluded from the active-subscription migration scope.';

export function isActiveSubscriptionSheet(sheetName: string): boolean {
  return sheetName === ACTIVE_SUBSCRIPTIONS_SHEET;
}

@Injectable()
export class LegacyImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: SecretEncryptionService,
    private readonly audit: AuditService,
    private readonly customerCode: CustomerCodeService,
    private readonly subscriptionCode: SubscriptionCodeService,
  ) {}

  async createBatch(file: UploadedLegacyFile | undefined, context: MutationContext) {
    if (!file?.buffer?.length) throw new BadRequestException('An Excel file is required.');
    if (file.size > 10 * 1024 * 1024)
      throw new BadRequestException('The Excel file exceeds 10 MB.');
    if (!/\.xlsx?$/i.test(file.originalname)) {
      throw new BadRequestException('Only .xls and .xlsx files are accepted.');
    }
    const sourceFileHash = createHash('sha256').update(file.buffer).digest('hex');
    if (detectCanonicalWorkbook(file.buffer)) {
      return this.createCanonicalBatch(file, sourceFileHash, context);
    }
    let parsedRows: ParsedLegacyRow[];
    try {
      parsedRows = parseLegacyWorkbook(file.buffer, file.originalname);
    } catch {
      throw new BadRequestException('The workbook could not be parsed as a supported Excel file.');
    }
    if (!parsedRows.length)
      throw new BadRequestException('The workbook contains no stageable rows.');

    const existing = await this.prisma.legacyImportBatch.findUnique({
      where: { sourceFileHash },
      include: { _count: { select: { rows: true } } },
    });
    if (existing) {
      const refreshedRows = await this.refreshExistingBatchDates(
        existing,
        file.originalname,
        parsedRows,
        context,
      );
      return { batch: existing, reused: true, refreshedRows };
    }
    const activeRows = parsedRows.filter((row) => isActiveSubscriptionSheet(row.sheetName)).length;
    const skippedRows = parsedRows.length - activeRows;

    const [customers, billingEntities, serviceTypes, servicePackages] = await Promise.all([
      this.prisma.customer.findMany({
        select: {
          id: true,
          customerCode: true,
          nameEn: true,
          nameAr: true,
          billingEntityId: true,
          primaryEmail: true,
          secondaryEmail: true,
          phone: true,
          subscriptions: { select: { name: true, description: true, sourceLegacyReference: true } },
        },
      }),
      this.prisma.billingEntity.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
      this.prisma.serviceType.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
      this.prisma.servicePackage.findMany({
        where: { active: true },
        select: {
          id: true,
          code: true,
          name: true,
          kind: true,
          serviceTypeId: true,
          specifications: true,
        },
      }),
    ]);

    const batch = await this.prisma.$transaction(async (tx) => {
      const actor = await requireCurrentOperator(tx, context.actorId);
      const created = await tx.legacyImportBatch.create({
        data: {
          sourceFileName: file.originalname,
          sourceFileHash,
          sourceFileSize: file.size,
          uploadedById: actor.id,
          uploadedByNameSnapshot: actor.displayName,
          totalRows: parsedRows.length,
        },
      });
      for (const row of parsedRows) {
        const activeScope = isActiveSubscriptionSheet(row.sheetName);
        const billingEntity = billingEntities.find(
          (entry) => normalize(entry.name) === normalize(row.suggestions.billingEntityName),
        );
        const duplicateCandidates = activeScope
          ? this.findDuplicates(row.suggestions, customers, billingEntity?.id)
          : [];
        const serviceType = serviceTypes.find(
          (entry) => normalize(entry.name) === normalize(row.suggestions.serviceTypeName),
        );
        const servicePackage = servicePackages.find(
          (entry) => entry.code === row.suggestions.servicePackageCode,
        );
        const issues = activeScope ? [...row.suggestions.issues] : [OUT_OF_SCOPE_REASON];
        if (activeScope && row.suggestions.servicePackageCode && !servicePackage) {
          issues.push('Suggested package is not present in the active catalog.');
        }
        if (activeScope && duplicateCandidates.length) {
          issues.push('Possible duplicate customer requires an explicit human resolution.');
        }
        const mappedCustomer = compactJson({
          ...splitBilingualName(row.suggestions.companyName),
          contactName: row.suggestions.contactName,
          primaryEmail: row.suggestions.primaryEmail,
          secondaryEmail: row.suggestions.secondaryEmail,
          phone: row.suggestions.phone,
          address: row.suggestions.address,
          billingEntityId: billingEntity?.id,
          preferredLanguage: 'en',
          contacts: row.suggestions.contacts,
        });
        const mappedSubscriptions = serviceType
          ? [
              compactJson({
                serviceTypeId: serviceType.id,
                servicePackageId: servicePackage?.id,
                name: row.suggestions.servicePackageName ?? row.suggestions.serviceTypeName,
                description: row.suggestions.description,
                startDate: row.suggestions.startDate ?? null,
                renewalDate: row.suggestions.renewalDate ?? null,
                billingFrequency: row.suggestions.billingFrequency,
                renewalIntervalMonths: row.suggestions.renewalIntervalMonths,
                contractTermMonths: row.suggestions.renewalIntervalMonths,
                sellingPrice: row.suggestions.sellingPrice,
                currency: row.suggestions.currency,
                providerAutoRenews: true,
                graceHours: 24,
                sourceRegistration: row.suggestions.sourceRegistration,
                packageNameSnapshot:
                  row.suggestions.servicePackageName ?? row.suggestions.sourcePackageName,
                packageSpecificationsSnapshot: servicePackage?.specifications,
                customPackage: row.suggestions.classificationStatus === 'CUSTOM',
                classificationStatus: row.suggestions.classificationStatus,
                classificationEvidence: {
                  ...row.suggestions.classificationEvidence,
                  sourceStartDate: row.suggestions.sourceStartDate,
                  sourceEndDate: row.suggestions.sourceEndDate,
                  sourceRenewalReminderDate: row.suggestions.sourceRenewalReminderDate,
                },
                identifiers: row.suggestions.identifiers,
              }),
            ]
          : [];
        await tx.legacyImportRow.create({
          data: {
            batchId: created.id,
            sheetName: row.sheetName,
            sourceRowNumber: row.sourceRowNumber,
            sourceReference: row.sourceReference,
            rowFingerprint: row.rowFingerprint,
            rawValuesCiphertext: this.encryption.encrypt(row.rawValues),
            rawPreview: asJson(row.rawPreview),
            mappedCustomer: asJson(mappedCustomer),
            mappedSubscriptions: asJson(mappedSubscriptions),
            duplicateCandidates: asJson(duplicateCandidates),
            validationIssues: asJson(issues),
            status: activeScope
              ? LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW
              : LegacyImportRowStatus.SKIPPED,
            validationStatus: activeScope
              ? issues.some((issue) => /ambiguous/i.test(issue))
                ? LegacyValidationStatus.AMBIGUOUS
                : LegacyValidationStatus.INVALID
              : LegacyValidationStatus.PENDING,
            billingEntityId: billingEntity?.id,
            manualReviewReason: activeScope ? issues.join(' ') : null,
            resolutionNotes: activeScope ? undefined : OUT_OF_SCOPE_REASON,
          },
        });
      }
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.batch_created',
          subjectType: 'LegacyImportBatch',
          subjectId: created.id,
          newState: {
            sourceFileName: created.sourceFileName,
            sourceFileHash: created.sourceFileHash,
            totalRows: parsedRows.length,
            activeRows,
            skippedRows,
          },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return created;
    });
    return { batch, reused: false };
  }

  /**
   * Stages a canonical (`CRM_Import_Schema`) multi-sheet workbook: a pre-reviewed, already
   * normalized dataset rather than raw legacy rows. One `LegacyImportRow` is created per
   * canonical subscription so the existing review/approve pipeline, audit trail, and
   * per-row idempotency all apply unchanged; sibling rows that share a canonical customer all
   * carry that customer's full contact/email/phone payload so `approveRow` can create it exactly
   * once no matter which sibling row a human approves first (see the idempotent
   * sourceLegacyReference lookup there).
   */
  private async createCanonicalBatch(
    file: UploadedLegacyFile,
    sourceFileHash: string,
    context: MutationContext,
  ) {
    let parsed: ReturnType<typeof parseCanonicalWorkbook>;
    try {
      parsed = parseCanonicalWorkbook(file.buffer);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'The canonical workbook could not be parsed.',
      );
    }
    if (!parsed.subscriptions.length) {
      throw new BadRequestException('The canonical workbook contains no subscription rows.');
    }

    const existing = await this.prisma.legacyImportBatch.findUnique({
      where: { sourceFileHash },
      include: { _count: { select: { rows: true } } },
    });
    if (existing) {
      return { batch: existing, reused: true, refreshedRows: 0 };
    }

    const [customers, billingEntities, serviceTypes, servicePackages] = await Promise.all([
      this.prisma.customer.findMany({
        select: {
          id: true,
          customerCode: true,
          nameEn: true,
          nameAr: true,
          billingEntityId: true,
          primaryEmail: true,
          secondaryEmail: true,
          phone: true,
          subscriptions: { select: { name: true, description: true, sourceLegacyReference: true } },
        },
      }),
      this.prisma.billingEntity.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
      this.prisma.serviceType.findMany({
        where: { active: true },
        select: { id: true, name: true },
      }),
      this.prisma.servicePackage.findMany({
        where: { active: true },
        select: {
          id: true,
          code: true,
          name: true,
          kind: true,
          serviceTypeId: true,
          specifications: true,
        },
      }),
    ]);

    const batch = await this.prisma.$transaction(async (tx) => {
      const actor = await requireCurrentOperator(tx, context.actorId);
      const created = await tx.legacyImportBatch.create({
        data: {
          sourceFileName: file.originalname,
          sourceFileHash,
          sourceFileSize: file.size,
          uploadedById: actor.id,
          uploadedByNameSnapshot: actor.displayName,
          totalRows: parsed.subscriptions.length,
        },
      });

      for (const subscriptionRow of parsed.subscriptions) {
        const customer = parsed.customers.get(subscriptionRow.customerId);
        if (!customer) continue;
        const sourceReference = `${file.originalname}#Subscriptions!${subscriptionRow.subscriptionId}`;
        const billingEntity = billingEntities.find(
          (entry) =>
            normalize(entry.name) ===
            normalize(subscriptionRow.billingEntitySource ?? customer.billingEntityName),
        );
        // Billing Entity is part of a canonical customer's identity, not just an attribute of it:
        // the same source Customer_ID can carry subscriptions under two different Billing
        // Entities (e.g. one company with both a local and an international account), and those
        // must become two separate CRM customers. Keying this reference on Customer_ID alone
        // would make the second Billing Entity's first-approved subscription silently reuse the
        // first Billing Entity's customer record. When the Billing Entity can't be resolved yet,
        // fall back to a stable per-row marker rather than treating "unresolved" as one more
        // shared identity — such a row also fails Billing Entity validation before approval
        // anyway, so it can never actually reach the reuse lookup below.
        const customerSourceReference = `${file.originalname}#Customers!${customer.customerId}#BillingEntity!${billingEntity?.id ?? `unresolved:${subscriptionRow.subscriptionId}`}`;
        const primaryEmail = customer.emails[0]?.email;
        const primaryPhone = customer.phones.find((phone) => phone.primary) ?? customer.phones[0];

        // Reuse the existing package/service classification engine (catalog matching,
        // technical-spec conflict detection) by feeding it a synthetic record shaped like the
        // flat importer's own headers, rather than re-implementing that logic here.
        const syntheticRow: Record<string, unknown> = compactJson({
          'Company Name': customer.companyName,
          'Registration Type': subscriptionRow.serviceTypeSource,
          Package: subscriptionRow.packageSource,
          Information: subscriptionRow.informationSource,
          'Billing Company': subscriptionRow.billingEntitySource ?? customer.billingEntityName,
          'E-mail Address': primaryEmail,
          // The canonical sheet already gives dates and the renewal interval as typed columns,
          // not free text — feed them through under the headers the classifier recognizes so it
          // doesn't falsely report them as missing (it has no other way to see them).
          'Start Date': subscriptionRow.startDate,
          'End Date': subscriptionRow.currentTermEndDate,
          'real price':
            subscriptionRow.sellingPriceOriginal && subscriptionRow.currency
              ? `${subscriptionRow.sellingPriceOriginal} ${subscriptionRow.currency}`
              : undefined,
        });
        const suggestions = classifyLegacyValues(syntheticRow);
        // The classifier only recognizes a renewal interval from free-text frequency wording,
        // which the canonical sheet doesn't carry — it gives the interval as a plain number
        // instead. Don't let that absence read as "requires human confirmation" when we already
        // have a trustworthy value directly from the sheet.
        if (subscriptionRow.renewalIntervalMonths) {
          suggestions.issues = suggestions.issues.filter(
            (issue) => issue !== 'Renewal interval requires human confirmation.',
          );
        }

        const serviceType = serviceTypes.find(
          (entry) => normalize(entry.name) === normalize(suggestions.serviceTypeName),
        );
        const servicePackage = servicePackages.find(
          (entry) => entry.code === suggestions.servicePackageCode,
        );
        const duplicateCandidates = this.findDuplicates(
          {
            companyName: customer.companyName,
            primaryEmail,
            phone: primaryPhone?.phoneNumber,
            description: subscriptionRow.informationSource,
          },
          customers,
          billingEntity?.id,
        );

        const issues = [...suggestions.issues];
        if (subscriptionRow.reviewStatus !== 'READY') {
          issues.push('Canonical subscription row is not marked READY for import.');
        }
        if (customer.reviewStatus !== 'READY') {
          issues.push('Canonical customer is not marked READY for import.');
        }
        if (duplicateCandidates.length) {
          issues.push('Possible duplicate customer requires an explicit human resolution.');
        }
        const uniqueIssues = [...new Set(issues)];

        const mappedCustomer = compactJson({
          ...splitBilingualName(customer.companyName),
          contactName: customer.contacts[0]?.personName,
          primaryEmail,
          secondaryEmail: customer.emails[1]?.email,
          phone: primaryPhone?.phoneNumber,
          address: customer.address,
          country: customer.country,
          billingEntityId: billingEntity?.id,
          preferredLanguage: 'en',
          sourceSequence: customer.sourceSequence,
          sourceLegacyReference: customerSourceReference,
          contacts: customer.contacts.map((contact) => ({
            ref: contact.contactId,
            role: contact.role,
            name: contact.personName,
            primary: false,
          })),
          emailChannels: customer.emails.map((email, index) => ({
            contactRef: email.contactRef,
            email: email.email,
            role: email.role,
            primary: index === 0,
            verificationStatus: email.verificationStatus,
            holderName: email.holderName,
          })),
          phoneChannels: customer.phones.map((phone) => ({
            contactRef: phone.contactRef,
            phoneNumber: phone.phoneNumber,
            countryCallingCode: phone.countryCallingCode,
            phoneType: phone.phoneType,
            rawValue: phone.rawValue,
            country: phone.country,
            areaOrOperatorCode: phone.areaOrOperatorCode,
            subscriberNumber: phone.subscriberNumber,
            extension: phone.extension,
            role: 'OTHER',
            primary: phone.primary,
            active: phone.active,
            verificationStatus: phone.verificationStatus,
            holderName: phone.holderName,
            metadata: phone.metadata,
          })),
        });

        const mappedSubscriptions = serviceType
          ? [
              compactJson({
                serviceTypeId: serviceType.id,
                servicePackageId: servicePackage?.id,
                name: suggestions.servicePackageName ?? suggestions.serviceTypeName,
                description: subscriptionRow.informationSource,
                startDate: subscriptionRow.startDate ?? null,
                renewalDate: subscriptionRow.currentTermEndDate ?? subscriptionRow.startDate,
                currentTermEndDate: subscriptionRow.currentTermEndDate,
                paidLabel: subscriptionRow.paidLabel,
                sourceSequence: subscriptionRow.sourceSequence,
                // Not suggestions.billingFrequency: the classifier only derives this from free
                // text it's never shown here (the canonical sheet gives the interval as a plain
                // number, see the "Renewal interval" note above), so that would always be
                // undefined. Compute it directly from the trustworthy canonical value instead.
                billingFrequency: intervalToFrequency(subscriptionRow.renewalIntervalMonths),
                renewalIntervalMonths: subscriptionRow.renewalIntervalMonths,
                contractTermMonths: subscriptionRow.renewalIntervalMonths,
                sellingPrice: subscriptionRow.sellingPriceOriginal,
                currency: subscriptionRow.currency,
                providerAutoRenews: true,
                graceHours: 24,
                sourceRegistration: subscriptionRow.serviceTypeSource,
                packageNameSnapshot:
                  suggestions.servicePackageName ?? subscriptionRow.packageSource,
                packageSpecificationsSnapshot: servicePackage?.specifications,
                customPackage: suggestions.classificationStatus === 'CUSTOM',
                classificationStatus: suggestions.classificationStatus,
                classificationEvidence: {
                  ...suggestions.classificationEvidence,
                  sourceStartDate: subscriptionRow.startDate,
                  sourceEndDate: subscriptionRow.currentTermEndDate,
                  sourceRenewalReminderDate: subscriptionRow.legacyReminderDate,
                },
                identifiers: subscriptionRow.identifiers,
              }),
            ]
          : [];

        await tx.legacyImportRow.create({
          data: {
            batchId: created.id,
            sheetName: 'Subscriptions',
            sourceRowNumber: subscriptionRow.sourceRow ?? subscriptionRow.sourceSequence ?? 0,
            sourceReference,
            rowFingerprint: createHash('sha256')
              .update(stableJson({ subscriptionRow, customer }))
              .digest('hex'),
            rawValuesCiphertext: this.encryption.encrypt({ subscriptionRow, customer }),
            rawPreview: asJson(compactJson({ ...subscriptionRow, customer: customer.companyName })),
            mappedCustomer: asJson(mappedCustomer),
            mappedSubscriptions: asJson(mappedSubscriptions),
            duplicateCandidates: asJson(duplicateCandidates),
            validationIssues: asJson(uniqueIssues),
            status: uniqueIssues.length
              ? LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW
              : LegacyImportRowStatus.READY_FOR_APPROVAL,
            validationStatus: uniqueIssues.length
              ? LegacyValidationStatus.INVALID
              : LegacyValidationStatus.VALID,
            customerResolution: uniqueIssues.length
              ? undefined
              : LegacyCustomerResolution.CREATE_NEW,
            billingEntityId: billingEntity?.id,
            manualReviewReason: uniqueIssues.length ? uniqueIssues.join(' ') : null,
          },
        });
      }

      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.canonical_batch_created',
          subjectType: 'LegacyImportBatch',
          subjectId: created.id,
          newState: {
            sourceFileName: created.sourceFileName,
            sourceFileHash: created.sourceFileHash,
            totalCustomers: parsed.customers.size,
            totalSubscriptions: parsed.subscriptions.length,
          },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return created;
    });
    return { batch, reused: false };
  }

  async deleteBatch(id: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM legacy_import_batches WHERE id = ${id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM legacy_import_rows WHERE batch_id = ${id} FOR UPDATE`;
      const batch = await tx.legacyImportBatch.findUnique({
        where: { id },
        select: {
          id: true,
          sourceFileName: true,
          sourceFileHash: true,
          status: true,
          totalRows: true,
          _count: { select: { rows: true } },
        },
      });
      if (!batch) throw new NotFoundException('Import batch not found.');

      const protectedRows = await tx.legacyImportRow.count({
        where: {
          batchId: id,
          OR: [
            { status: LegacyImportRowStatus.APPROVED },
            { approvedAt: { not: null } },
            { approvedCustomerId: { not: null } },
            { subscriptionLinks: { some: {} } },
          ],
        },
      });
      // Delete the selected import staging records, not the live customers/subscriptions
      // created by approval. Their source references and approval audit events remain.
      const detachedLinks = await tx.legacyImportSubscriptionLink.deleteMany({
        where: { importRow: { batchId: id } },
      });
      const deletedRows = await tx.legacyImportRow.deleteMany({ where: { batchId: id } });
      await tx.legacyImportBatch.delete({ where: { id } });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.batch_deleted',
          subjectType: 'LegacyImportBatch',
          subjectId: id,
          oldState: {
            sourceFileName: batch.sourceFileName,
            sourceFileHash: batch.sourceFileHash,
            status: batch.status,
            totalRows: batch.totalRows,
          },
          newState: { deleted: true },
          metadata: {
            deletedRows: deletedRows.count,
            stagedRowCount: batch._count.rows,
            approvedOrLiveLinkedRows: protectedRows,
            detachedSubscriptionLinks: detachedLinks.count,
          },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return { id, deleted: true, deletedRows: deletedRows.count };
    });
  }

  async deleteRow(id: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      const initial = await tx.legacyImportRow.findUnique({ where: { id }, select: { batchId: true } });
      if (!initial) throw new NotFoundException('Import row not found.');
      await tx.$queryRaw`SELECT id FROM legacy_import_batches WHERE id = ${initial.batchId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM legacy_import_rows WHERE id = ${id} FOR UPDATE`;
      const row = await tx.legacyImportRow.findUnique({
        where: { id },
        select: { id: true, batchId: true, status: true, sourceReference: true, rowFingerprint: true, approvedCustomerId: true },
      });
      if (!row) throw new NotFoundException('Import row not found.');
      const links = await tx.legacyImportSubscriptionLink.deleteMany({ where: { importRowId: id } });
      await tx.legacyImportRow.delete({ where: { id } });
      const remaining = await tx.legacyImportRow.count({
        where: { batchId: row.batchId, status: { in: [
          LegacyImportRowStatus.STAGED, LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW,
          LegacyImportRowStatus.READY_FOR_APPROVAL,
        ] } },
      });
      const failed = await tx.legacyImportRow.count({ where: { batchId: row.batchId, status: LegacyImportRowStatus.FAILED } });
      // totalRows remains the original workbook's source-row count; summaries count remaining rows.
      await tx.legacyImportBatch.update({
        where: { id: row.batchId },
        data: { status: remaining > 0 ? LegacyImportBatchStatus.IN_REVIEW
          : failed > 0 ? LegacyImportBatchStatus.COMPLETED_WITH_ERRORS : LegacyImportBatchStatus.COMPLETED },
      });
      await this.audit.record({
        actorType: ActorType.USER, actorId: context.actorId, eventKey: 'legacy_import.row_deleted',
        subjectType: 'LegacyImportRow', subjectId: id, oldState: row, newState: { deleted: true },
        metadata: { detachedSubscriptionLinks: links.count }, ipAddress: context.ipAddress,
      }, tx);
      return { id, deleted: true };
    }, { isolationLevel: 'ReadCommitted' });
  }

  private async refreshExistingBatchDates(
    batch: { id: string; sourceFileHash: string },
    sourceFileName: string,
    parsedRows: ParsedLegacyRow[],
    context: MutationContext,
  ): Promise<number> {
    const parsedBySourcePosition = new Map(
      parsedRows
        .filter((row) => isActiveSubscriptionSheet(row.sheetName))
        .map((row) => [`${row.sheetName}:${String(row.sourceRowNumber)}`, row]),
    );

    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
      await requireCurrentOperator(tx, context.actorId);
      const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM legacy_import_batches WHERE id = ${batch.id} FOR UPDATE`;
      if (!locked.length) throw new NotFoundException('Import batch not found.');
      const untouchedRows = await tx.legacyImportRow.findMany({
        where: {
          batchId: batch.id,
          sheetName: ACTIVE_SUBSCRIPTIONS_SHEET,
          status: LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW,
        },
        select: {
          id: true,
          sheetName: true,
          sourceRowNumber: true,
          mappedSubscriptions: true,
          validationIssues: true,
          validationStatus: true,
        },
      });
      let refreshedRows = 0;
      for (const stagedRow of untouchedRows) {
        const parsedRow = parsedBySourcePosition.get(
          `${stagedRow.sheetName}:${String(stagedRow.sourceRowNumber)}`,
        );
        if (
          !parsedRow ||
          (!parsedRow.suggestions.sourceStartDate && !parsedRow.suggestions.sourceEndDate)
        ) {
          continue;
        }
        const mappedSubscriptions = mergeSuggestedDates(
          stagedRow.mappedSubscriptions,
          parsedRow.suggestions,
        );
        const existingIssues = Array.isArray(stagedRow.validationIssues)
          ? stagedRow.validationIssues.filter((issue): issue is string => typeof issue === 'string')
          : [];
        const dateIssues = parsedRow.suggestions.issues.filter(isSourceDateIssue);
        const validationIssues = [
          ...new Set([
            ...existingIssues.filter((issue) => !isSourceDateIssue(issue)),
            ...dateIssues,
          ]),
        ];
        const validationStatus = validationIssues.some((issue) => /ambiguous/i.test(issue))
          ? LegacyValidationStatus.AMBIGUOUS
          : validationIssues.length
            ? LegacyValidationStatus.INVALID
            : LegacyValidationStatus.PENDING;
        if (
          stableJson(stagedRow.mappedSubscriptions) === stableJson(mappedSubscriptions) &&
          stableJson(stagedRow.validationIssues) === stableJson(validationIssues) &&
          stagedRow.validationStatus === validationStatus
        ) {
          continue;
        }
        await tx.legacyImportRow.update({
          where: { id: stagedRow.id },
          data: {
            mappedSubscriptions: asJson(mappedSubscriptions),
            validationIssues: asJson(validationIssues),
            validationStatus,
            manualReviewReason: validationIssues.length ? validationIssues.join(' ') : null,
          },
        });
        refreshedRows += 1;
      }
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.reimport_detected',
          subjectType: 'LegacyImportBatch',
          subjectId: batch.id,
          metadata: {
            sourceFileName,
            sourceFileHash: batch.sourceFileHash,
            reused: true,
            refreshedRows,
            preservedReviewedRows: true,
          },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      return refreshedRows;
    }, { isolationLevel: 'ReadCommitted' });
  }

  async listBatches(query: ImportBatchListQueryDto) {
    const where = { status: query.status };
    const [data, total] = await Promise.all([
      this.prisma.legacyImportBatch.findMany({
        where,
        include: {
          _count: { select: { rows: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.legacyImportBatch.count({ where }),
    ]);
    return { data: data.map(batch => ({ ...batch, uploadedBy: { id: batch.uploadedById, displayName: batch.uploadedByNameSnapshot } })), meta: pageMetadata(total, query.page, query.pageSize) };
  }

  async getBatch(id: string) {
    const batch = await this.prisma.legacyImportBatch.findUnique({
      where: { id },
      include: {
        rows: {
          select: {
            status: true,
            customerResolution: true,
            duplicateCandidates: true,
            subscriptionLinks: { select: { id: true } },
          },
        },
      },
    });
    if (!batch) throw new NotFoundException('Import batch not found.');
    const summary = {
      totalSourceRows: batch.totalRows,
      successfullyStaged: batch.rows.length,
      approved: batch.rows.filter((row) => row.status === LegacyImportRowStatus.APPROVED).length,
      createdCustomers: batch.rows.filter(
        (row) =>
          row.status === LegacyImportRowStatus.APPROVED &&
          row.customerResolution !== LegacyCustomerResolution.ATTACH_EXISTING,
      ).length,
      createdSubscriptions: batch.rows.reduce(
        (total, row) => total + row.subscriptionLinks.length,
        0,
      ),
      matchedExistingCustomers: batch.rows.filter(
        (row) => row.customerResolution === LegacyCustomerResolution.ATTACH_EXISTING,
      ).length,
      duplicateCandidates: batch.rows.filter(
        (row) => Array.isArray(row.duplicateCandidates) && row.duplicateCandidates.length > 0,
      ).length,
      manualReviewRequired: batch.rows.filter(
        (row) => row.status === LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW,
      ).length,
      failedRecords: batch.rows.filter((row) => row.status === LegacyImportRowStatus.FAILED).length,
      skippedRecords: batch.rows.filter((row) => row.status === LegacyImportRowStatus.SKIPPED)
        .length,
    };
    const safeBatch = Object.fromEntries(Object.entries(batch).filter(([key]) => key !== 'rows'));
    return { ...safeBatch, uploadedBy: { id: batch.uploadedById, displayName: batch.uploadedByNameSnapshot }, summary };
  }

  async listRows(batchId: string, query: ImportRowListQueryDto) {
    await this.requireBatch(batchId);
    const search = query.search?.trim();
    const where = {
      batchId,
      status: query.status,
      sheetName: query.sheetName,
      // No `mode: 'insensitive'` here: that filter is Postgres/MongoDB-only and Prisma throws a
      // validation error for it against a mysql datasource. MariaDB's utf8mb4_unicode_ci columns
      // are already case-insensitive by collation, so a plain `contains` is sufficient.
      ...(search
        ? {
            OR: [
              { sourceReference: { contains: search } },
              { manualReviewReason: { contains: search } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.legacyImportRow.findMany({
        where,
        omit: { rawValuesCiphertext: true },
        include: {
          candidateCustomer: {
            select: { id: true, customerCode: true, nameEn: true, nameAr: true },
          },
          approvedCustomer: {
            select: { id: true, customerCode: true, nameEn: true, nameAr: true },
          },
          subscriptionLinks: {
            include: { subscription: { select: { id: true, subscriptionCode: true, name: true } } },
          },
        },
        orderBy: [{ sheetName: 'asc' }, { sourceRowNumber: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.legacyImportRow.count({ where }),
    ]);
    return { data, meta: pageMetadata(total, query.page, query.pageSize) };
  }

  async reviewRow(id: string, input: ReviewLegacyRowDto, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      // Issuer retirement also starts with the ADMIN role lock. Acquire it
      // explicitly before the batch; do not depend on join optimizer lock order.
      await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
      await requireCurrentOperator(tx, context.actorId);
      await this.lockImportBatchForRow(tx, id);
      const oldState = await tx.legacyImportRow.findUnique({
        where: { id }, omit: { rawValuesCiphertext: true },
      });
      if (!oldState) throw new NotFoundException('Staged row not found.');
      if (oldState.status === LegacyImportRowStatus.APPROVED) {
        throw new ConflictException('Approved source rows are immutable.');
      }
      const customer = await this.validateReview(input, tx);
      await this.lockActiveImportIssuer(tx, customer.billingEntityId);
      if (input.customerResolution === LegacyCustomerResolution.ATTACH_EXISTING && input.candidateCustomerId) {
        await this.lockImportCustomerIssuer(tx, input.candidateCustomerId, customer.billingEntityId);
      }
      const duplicateCandidates = Array.isArray(oldState.duplicateCandidates) ? oldState.duplicateCandidates : [];
      const reviewed = await tx.legacyImportRow.update({
        where: { id },
        data: {
          mappedCustomer: input.customer ? asJson(input.customer) : undefined,
          mappedSubscriptions: asJson(input.subscriptions),
          customerResolution: input.customerResolution,
          candidateCustomerId: input.candidateCustomerId,
          billingEntityId: customer.billingEntityId,
          validationIssues: asJson([]),
          validationStatus: LegacyValidationStatus.VALID,
          status: LegacyImportRowStatus.READY_FOR_APPROVAL,
          manualReviewReason: null,
          resolutionNotes: input.resolutionNotes,
        },
        omit: { rawValuesCiphertext: true },
      });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.row_corrected',
          subjectType: 'LegacyImportRow',
          subjectId: id,
          oldState,
          newState: reviewed,
          ipAddress: context.ipAddress,
        },
        tx,
      );
      if (duplicateCandidates.length) {
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'legacy_import.duplicate_resolved',
            subjectType: 'LegacyImportRow',
            subjectId: id,
            newState: {
              customerResolution: input.customerResolution,
              candidateCustomerId: input.candidateCustomerId,
            },
            ipAddress: context.ipAddress,
          },
          tx,
        );
      }
      await tx.legacyImportBatch.update({
        where: { id: oldState.batchId }, data: { status: LegacyImportBatchStatus.IN_REVIEW },
      });
      return reviewed;
    }, { isolationLevel: 'ReadCommitted' });
  }

  async approveRow(id: string, context: MutationContext) {
    return this.prisma.$transaction(async (tx) => {
      // Issuer retirement also starts with the ADMIN role lock. Acquire it
      // explicitly before the batch; do not depend on join optimizer lock order.
      await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
      await requireCurrentOperator(tx, context.actorId);
      await this.lockImportBatchForRow(tx, id);
      const row = await tx.legacyImportRow.findUnique({
        where: { id },
        include: { subscriptionLinks: { include: { subscription: true } } },
      });
      if (!row) throw new NotFoundException('Staged row not found.');
      if (row.status === LegacyImportRowStatus.APPROVED) {
        return {
          customerId: row.approvedCustomerId,
          subscriptions: row.subscriptionLinks,
          reused: true,
        };
      }
      if (row.status !== LegacyImportRowStatus.READY_FOR_APPROVAL) {
        throw new BadRequestException('The staged row must be validated before approval.');
      }
      if (!row.billingEntityId) throw new BadRequestException('Select an existing issuer before approval.');
      await this.lockActiveImportIssuer(tx, row.billingEntityId);
      const claimed = await tx.legacyImportRow.updateMany({
        where: { id, status: LegacyImportRowStatus.READY_FOR_APPROVAL },
        data: { status: LegacyImportRowStatus.STAGED },
      });
      if (claimed.count !== 1)
        throw new ConflictException('The staged row is already being processed.');

      const mapping = this.readApprovedMapping(row);
      let customerId: string;
      if (mapping.customerResolution === LegacyCustomerResolution.ATTACH_EXISTING) {
        if (!mapping.candidateCustomerId)
          throw new BadRequestException('Existing customer is required.');
        await this.lockImportCustomerIssuer(tx, mapping.candidateCustomerId, row.billingEntityId);
        const customer = await tx.customer.findUnique({
          where: { id: mapping.candidateCustomerId },
        });
        if (!customer)
          throw new BadRequestException('Selected existing customer no longer exists.');
        if (customer.billingEntityLiveId === null) throw new BadRequestException('Assign an existing issuer to the selected customer before approval.');
        customerId = customer.id;
      } else {
        if (!mapping.customer) throw new BadRequestException('Mapped customer data is required.');
        if (mapping.customer.billingEntityId !== row.billingEntityId) {
          throw new ConflictException('The mapped issuer changed. Review this import row again.');
        }
        const {
          contacts,
          emailChannels,
          phoneChannels,
          sourceSequence: canonicalSourceSequence,
          sourceLegacyReference: canonicalCustomerReference,
          ...customerInput
        } = mapping.customer;

        // A canonical import stages one LegacyImportRow per subscription, so several sibling
        // rows can share the same canonical customer. Whichever row is approved first creates
        // it; every later sibling row must find and reuse that same customer rather than
        // creating a duplicate — this is what makes approval order-independent and idempotent.
        const existingCanonicalCustomer = canonicalCustomerReference
          ? await tx.customer.findFirst({
              where: { sourceLegacyReference: canonicalCustomerReference },
            })
          : null;

        let customer = existingCanonicalCustomer;
        if (customer) await this.lockImportCustomerIssuer(tx, customer.id, row.billingEntityId);
        if (!customer) {
          const customerCode = await this.customerCode.next(tx, customerInput.billingEntityId);
          const created = await tx.customer.create({
            data: {
              ...customerInput,
              billingEntityLiveId: customerInput.billingEntityId,
              customerCode,
              sourceLegacyReference: canonicalCustomerReference ?? row.sourceReference,
              sourceSequence: canonicalSourceSequence,
              status: CustomerStatus.ACTIVE,
              contacts: contacts?.length
                ? {
                    create: contacts.map((contact) => ({
                      role: contact.role,
                      name: contact.name,
                      email: contact.email,
                      phone: contact.phone,
                      primary: contact.primary,
                      sourceLegacyReference: contact.ref
                        ? `${row.sourceReference}#contact:${contact.ref}`
                        : row.sourceReference,
                    })),
                  }
                : undefined,
            },
            include: { contacts: true },
          });
          const contactIdByRef = new Map(
            created.contacts
              .map((contact) => [contact.sourceLegacyReference?.split('#contact:')[1], contact.id])
              .filter((entry): entry is [string, string] => Boolean(entry[0])),
          );

          const emailsByAddress = new Map<string, Prisma.CustomerEmailAddressCreateManyInput>();
          emailsByAddress.set(customerInput.primaryEmail, {
            customerId: created.id,
            email: customerInput.primaryEmail,
            holderName: customerInput.contactName,
            role: 'PRIMARY',
            label: 'Primary',
            primary: true,
            sourceLegacyReference: row.sourceReference,
          });
          if (customerInput.secondaryEmail) {
            emailsByAddress.set(customerInput.secondaryEmail, {
              customerId: created.id,
              email: customerInput.secondaryEmail,
              holderName: customerInput.contactName,
              role: 'OTHER',
              label: 'Secondary',
              primary: false,
              sourceLegacyReference: row.sourceReference,
            });
          }
          for (const channel of emailChannels ?? []) {
            emailsByAddress.set(channel.email, {
              customerId: created.id,
              contactId: channel.contactRef ? contactIdByRef.get(channel.contactRef) : undefined,
              email: channel.email,
              holderName: channel.holderName,
              role: channel.role,
              label: channel.label,
              primary: channel.primary,
              verificationStatus: channel.verificationStatus,
              sourceLegacyReference: row.sourceReference,
            });
          }
          if (emailsByAddress.size) {
            await tx.customerEmailAddress.createMany({ data: [...emailsByAddress.values()] });
          }

          const phonesByNumber = new Map<string, Prisma.CustomerPhoneNumberCreateManyInput>();
          for (const channel of phoneChannels ?? []) {
            phonesByNumber.set(channel.phoneNumber, {
              customerId: created.id,
              contactId: channel.contactRef ? contactIdByRef.get(channel.contactRef) : undefined,
              phoneNumber: channel.phoneNumber,
              countryCallingCode: channel.countryCallingCode,
              phoneType: channel.phoneType,
              rawValue: channel.rawValue,
              country: channel.country,
              areaOrOperatorCode: channel.areaOrOperatorCode,
              subscriberNumber: channel.subscriberNumber,
              extension: channel.extension,
              holderName: channel.holderName,
              role: channel.role,
              label: channel.label,
              primary: channel.primary,
              active: channel.active,
              verificationStatus: channel.verificationStatus,
              metadata: channel.metadata ? asJson(channel.metadata) : undefined,
              sourceLegacyReference: row.sourceReference,
            });
          }
          if (phonesByNumber.size) {
            await tx.customerPhoneNumber.createMany({ data: [...phonesByNumber.values()] });
          }

          customer = created;
          await this.audit.record(
            {
              actorType: ActorType.USER,
              actorId: context.actorId,
              eventKey: 'legacy_import.live_customer_created',
              subjectType: 'Customer',
              subjectId: customer.id,
              newState: customer,
              metadata: { importRowId: row.id, sourceReference: row.sourceReference },
              ipAddress: context.ipAddress,
            },
            tx,
          );
        }
        customerId = customer.id;
      }

      // A mapping may have been reviewed long before approval. Lock and revalidate
      // current catalog rows before allocating any subscription numbers.
      await this.lockApprovedSubscriptionCatalog(tx, mapping.subscriptions);
      const subscriptions = [];
      for (const subscriptionInput of mapping.subscriptions) {
        const { identifiers, ...liveSubscriptionInput } = subscriptionInput;
        const currencyDefinition = await tx.currency.findUnique({
          where: { code: subscriptionInput.currency },
        });
        if (
          !currencyDefinition?.active ||
          !currencyDefinition.rateToJod ||
          !currencyDefinition.effectiveDate
        ) {
          throw new BadRequestException(
            `Currency ${subscriptionInput.currency} needs an active JOD exchange rate before approval.`,
          );
        }
        // Same central generator manual creation uses — Legacy Import must never mint codes with
        // its own scheme (the retired `LEG-S-<hash>` format).
        const subscriptionCodeValue = await this.subscriptionCode.next(tx, customerId);
        const subscription = await tx.subscription.create({
          data: {
            ...liveSubscriptionInput,
            currency: currencyDefinition.code,
            currencyDefinitionCode: currencyDefinition.code,
            exchangeRateToJod: currencyDefinition.rateToJod,
            sellingPriceJod: currencyDefinition.rateToJod
              .mul(subscriptionInput.sellingPrice)
              .toDecimalPlaces(3),
            exchangeRateEffectiveDate: currencyDefinition.effectiveDate,
            packageSpecificationsSnapshot: liveSubscriptionInput.packageSpecificationsSnapshot
              ? asJson(liveSubscriptionInput.packageSpecificationsSnapshot)
              : undefined,
            classificationEvidence: liveSubscriptionInput.classificationEvidence
              ? asJson(liveSubscriptionInput.classificationEvidence)
              : undefined,
            customerId,
            subscriptionCode: subscriptionCodeValue,
            startDate: new Date(subscriptionInput.startDate),
            renewalDate: new Date(subscriptionInput.renewalDate),
            currentTermEndDate: subscriptionInput.currentTermEndDate
              ? new Date(subscriptionInput.currentTermEndDate)
              : new Date(subscriptionInput.renewalDate),
            sourceLegacyReference: row.sourceReference,
            identifiers: identifiers?.length ? { create: identifiers } : undefined,
          },
        });
        await tx.legacyImportSubscriptionLink.create({
          data: { importRowId: row.id, subscriptionId: subscription.id },
        });
        subscriptions.push(subscription);
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'legacy_import.live_subscription_created',
            subjectType: 'Subscription',
            subjectId: subscription.id,
            newState: subscription,
            metadata: { importRowId: row.id, sourceReference: row.sourceReference },
            ipAddress: context.ipAddress,
          },
          tx,
        );
      }

      await tx.legacyImportRow.update({
        where: { id },
        data: {
          status: LegacyImportRowStatus.APPROVED,
          approvedCustomerId: customerId,
          approvedById: context.actorId,
          approvedAt: new Date(),
        },
      });
      await this.audit.record(
        {
          actorType: ActorType.USER,
          actorId: context.actorId,
          eventKey: 'legacy_import.row_approved',
          subjectType: 'LegacyImportRow',
          subjectId: row.id,
          oldState: { status: LegacyImportRowStatus.READY_FOR_APPROVAL },
          newState: {
            status: LegacyImportRowStatus.APPROVED,
            customerId,
            subscriptionIds: subscriptions.map((subscription) => subscription.id),
          },
          metadata: { sourceReference: row.sourceReference },
          ipAddress: context.ipAddress,
        },
        tx,
      );
      await this.refreshBatchStatus(tx, row.batchId);
      return { customerId, subscriptions, reused: false, batchId: row.batchId };
    }, { isolationLevel: 'ReadCommitted' });
  }

  /** Serialize review, approval and deletion on the same parent batch. The
   * subsequent row read is current under READ COMMITTED, not a stale snapshot. */
  private async lockImportBatchForRow(tx: Prisma.TransactionClient, id: string) {
    const batch = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT b.id FROM legacy_import_batches b
      WHERE b.id = (SELECT r.batch_id FROM legacy_import_rows r WHERE r.id = ${id}) FOR UPDATE`;
    if (!batch.length) throw new NotFoundException('Staged row not found.');
  }

  private async lockActiveImportIssuer(tx: Prisma.TransactionClient, id: string) {
    const issuer = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM billing_entities WHERE id = ${id} AND active = TRUE FOR UPDATE`;
    if (!issuer.length) throw new ConflictException('Select an active issuer and review this import row again.');
  }

  private async lockImportCustomerIssuer(tx: Prisma.TransactionClient, customerId: string, issuerId: string) {
    const customer = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM customers WHERE id = ${customerId}
        AND billing_entity_id = ${issuerId} AND billing_entity_live_id = billing_entity_id FOR UPDATE`;
    if (!customer.length) throw new ConflictException('The selected customer’s issuer changed. Review this import row again.');
  }

  private async lockApprovedSubscriptionCatalog(
    tx: Prisma.TransactionClient,
    subscriptions: LegacySubscriptionMappingDto[],
  ) {
    for (const id of [...new Set(subscriptions.map(entry => entry.serviceTypeId))].sort()) {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM service_types WHERE id = ${id} AND active = TRUE FOR UPDATE`;
      if (rows.length !== 1) throw new ConflictException('A mapped Service Type changed. Review this import row again.');
    }
    for (const code of [...new Set(subscriptions.map(entry => entry.currency))].sort()) {
      await tx.$queryRaw`SELECT code FROM currencies WHERE code = ${code} FOR UPDATE`;
    }
    const packages = subscriptions.filter(entry => entry.servicePackageId)
      .sort((a, b) => a.servicePackageId!.localeCompare(b.servicePackageId!));
    for (const entry of packages) {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM service_packages WHERE id = ${entry.servicePackageId}
        AND service_type_id = ${entry.serviceTypeId} AND active = TRUE FOR UPDATE`;
      if (rows.length !== 1) throw new ConflictException('A mapped package changed. Review this import row again.');
    }
  }

  private async validateReview(input: ReviewLegacyRowDto, tx: Prisma.TransactionClient): Promise<{ billingEntityId: string }> {
    if (new Set(input.subscriptions.map((subscription) => subscription.serviceTypeId)).size === 0) {
      throw new BadRequestException('At least one subscription is required.');
    }
    for (const subscription of input.subscriptions) {
      if (new Date(subscription.startDate) >= new Date(subscription.renewalDate)) {
        throw new BadRequestException('Each renewal date must be after its start date.');
      }
    }
    if (
      input.subscriptions.some((subscription) =>
        ['UNCLASSIFIED', 'MANUAL_REVIEW'].includes(subscription.classificationStatus),
      )
    ) {
      throw new BadRequestException('Resolve every package classification before approval.');
    }
    const serviceTypes = await tx.serviceType.findMany({
      where: {
        id: { in: input.subscriptions.map((subscription) => subscription.serviceTypeId) },
        active: true,
      },
      select: { id: true },
    });
    if (
      serviceTypes.length !== new Set(input.subscriptions.map((entry) => entry.serviceTypeId)).size
    ) {
      throw new BadRequestException('Every mapped Service Type must exist and be active.');
    }
    const packageIds = input.subscriptions
      .map((entry) => entry.servicePackageId)
      .filter((id): id is string => Boolean(id));
    const servicePackages = await tx.servicePackage.findMany({
      where: { id: { in: packageIds }, active: true },
      select: { id: true, serviceTypeId: true, kind: true },
    });
    const packagesById = new Map(servicePackages.map((entry) => [entry.id, entry]));
    for (const subscription of input.subscriptions) {
      const servicePackage = subscription.servicePackageId
        ? packagesById.get(subscription.servicePackageId)
        : undefined;
      if (!servicePackage || servicePackage.serviceTypeId !== subscription.serviceTypeId) {
        throw new BadRequestException(
          'Select an active package belonging to the mapped Service Type.',
        );
      }
      if (
        subscription.classificationStatus === 'CUSTOM' &&
        (servicePackage.kind !== 'CUSTOM_TEMPLATE' || !subscription.customPackage)
      ) {
        throw new BadRequestException(
          'Custom classification requires the service-specific Custom package.',
        );
      }
    }

    if (input.customerResolution === LegacyCustomerResolution.ATTACH_EXISTING) {
      if (!input.candidateCustomerId)
        throw new BadRequestException('Select the existing customer.');
      const customer = await tx.customer.findUnique({
        where: { id: input.candidateCustomerId },
        select: { billingEntityId: true, billingEntityLiveId: true },
      });
      if (!customer) throw new BadRequestException('Selected customer does not exist.');
      if (customer.billingEntityLiveId === null) throw new BadRequestException('Assign an existing issuer to the selected customer before approval.');
      return customer;
    }
    if (!input.customer) throw new BadRequestException('Complete the mapped customer data.');
    if (!input.customer.nameEn?.trim() && !input.customer.nameAr?.trim()) {
      throw new BadRequestException(
        'Provide a Customer Name in English, Arabic, or both — it cannot be empty in both languages.',
      );
    }
    const entity = await tx.billingEntity.findUnique({
      where: { id: input.customer.billingEntityId },
      select: { active: true },
    });
    if (!entity?.active) throw new BadRequestException('Select an active Billing Entity.');
    return { billingEntityId: input.customer.billingEntityId };
  }

  private readApprovedMapping(row: {
    customerResolution: LegacyCustomerResolution | null;
    candidateCustomerId: string | null;
    mappedCustomer: unknown;
    mappedSubscriptions: unknown;
  }): ApprovedMapping {
    if (!row.customerResolution || !Array.isArray(row.mappedSubscriptions)) {
      throw new BadRequestException('Validated mapping data is incomplete.');
    }
    return {
      customerResolution: row.customerResolution,
      candidateCustomerId: row.candidateCustomerId ?? undefined,
      customer: row.mappedCustomer as LegacyCustomerMappingDto | undefined,
      subscriptions: row.mappedSubscriptions as LegacySubscriptionMappingDto[],
    };
  }

  private findDuplicates(
    suggestions: {
      companyName?: string;
      primaryEmail?: string;
      phone?: string;
      description?: string;
    },
    customers: Array<{
      id: string;
      customerCode: string;
      nameEn: string | null;
      nameAr: string | null;
      billingEntityId: string;
      primaryEmail: string;
      secondaryEmail: string | null;
      phone: string | null;
      subscriptions: Array<{
        name: string;
        description: string | null;
        sourceLegacyReference: string | null;
      }>;
    }>,
    // The same company legitimately has one customer record per Billing Entity (see the owner's
    // Billing Entity business rule) — a name match across different Billing Entities is not a
    // duplicate. When the row's Billing Entity is known, only that entity's own customers are
    // considered as candidates at all.
    billingEntityId?: string,
  ): DuplicateCandidate[] {
    const source = splitBilingualName(suggestions.companyName);
    const sourceNames = [normalize(source.nameEn), normalize(source.nameAr)].filter(Boolean);
    const sourceEmail = normalize(suggestions.primaryEmail);
    const sourcePhone = normalizePhone(suggestions.phone);
    const sourceDomains = extractDomains(
      [suggestions.companyName, suggestions.primaryEmail, suggestions.description]
        .filter(Boolean)
        .join(' '),
    );
    return customers
      .filter((customer) => !billingEntityId || customer.billingEntityId === billingEntityId)
      .map((customer) => {
        const reasons: string[] = [];
        const candidateNames = [normalize(customer.nameEn), normalize(customer.nameAr)].filter(
          Boolean,
        );
        let score = 0;
        for (const sourceCandidate of sourceNames) {
          for (const candidateName of candidateNames) {
            score = Math.max(score, similarity(sourceCandidate, candidateName));
          }
        }
        if (sourceNames.some((name) => candidateNames.includes(name))) {
          reasons.push('Exact company name');
          score = 1;
        } else if (score >= 0.72) reasons.push('Similar company name');
        const emails = [customer.primaryEmail, customer.secondaryEmail].map(normalize);
        if (sourceEmail && emails.includes(sourceEmail)) {
          reasons.push('Same email');
          score = 1;
        }
        if (sourcePhone && sourcePhone === normalizePhone(customer.phone)) {
          reasons.push('Same phone');
          score = Math.max(score, 0.95);
        }
        const existingDomains = extractDomains(
          [
            customer.nameEn,
            customer.nameAr,
            customer.primaryEmail,
            ...customer.subscriptions.flatMap((subscription) => [
              subscription.name,
              subscription.description,
              subscription.sourceLegacyReference,
            ]),
          ]
            .filter(Boolean)
            .join(' '),
        );
        if ([...sourceDomains].some((domain) => existingDomains.has(domain))) {
          reasons.push('Same domain');
          score = Math.max(score, 0.95);
        }
        return {
          customerId: customer.id,
          customerCode: customer.customerCode,
          nameEn: customer.nameEn,
          nameAr: customer.nameAr,
          reasons,
          score,
        };
      })
      .filter((candidate) => candidate.reasons.length > 0 && candidate.score >= 0.6)
      .sort((left, right) => right.score - left.score)
      .slice(0, 5);
  }

  private async requireBatch(id: string): Promise<void> {
    if (
      !(await this.prisma.legacyImportBatch.findUnique({ where: { id }, select: { id: true } }))
    ) {
      throw new NotFoundException('Import batch not found.');
    }
  }

  private async refreshBatchStatus(tx: Prisma.TransactionClient, batchId: string): Promise<void> {
    const [remaining, failed] = await Promise.all([
      tx.legacyImportRow.count({
        where: {
          batchId,
          status: {
            in: [
              LegacyImportRowStatus.STAGED,
              LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW,
              LegacyImportRowStatus.READY_FOR_APPROVAL,
            ],
          },
        },
      }),
      tx.legacyImportRow.count({
        where: { batchId, status: LegacyImportRowStatus.FAILED },
      }),
    ]);
    await tx.legacyImportBatch.update({
      where: { id: batchId },
      data: {
        status:
          remaining > 0
            ? LegacyImportBatchStatus.IN_REVIEW
            : failed > 0
              ? LegacyImportBatchStatus.COMPLETED_WITH_ERRORS
              : LegacyImportBatchStatus.COMPLETED,
      },
    });
  }

}

function mergeSuggestedDates(
  mappedSubscriptions: unknown,
  suggestions: LegacySuggestions,
): unknown[] {
  if (!Array.isArray(mappedSubscriptions)) return [];
  return Array.from<unknown>(mappedSubscriptions).map((subscription, index) => {
    if (index !== 0 || !isRecord(subscription)) return subscription;
    const classificationEvidence = isRecord(subscription.classificationEvidence)
      ? subscription.classificationEvidence
      : {};
    return {
      ...subscription,
      startDate: suggestions.startDate ?? null,
      renewalDate: suggestions.renewalDate ?? null,
      classificationEvidence: {
        ...classificationEvidence,
        sourceStartDate: suggestions.sourceStartDate,
        sourceEndDate: suggestions.sourceEndDate,
        sourceRenewalReminderDate: suggestions.sourceRenewalReminderDate,
      },
    };
  });
}

function isSourceDateIssue(issue: string): boolean {
  return /start date requires human confirmation|source reminder-date column.*actual renewal date|start date column is missing or invalid|end date column is missing or invalid|start date must be earlier than end date|start date and end date do not match the recorded renewal interval/i.test(
    issue,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value) ?? 'null';
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function compactJson(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function normalize(value: unknown): string {
  return typeof value === 'string'
    ? value
        .toLowerCase()
        .normalize('NFKC')
        .replace(/[^\p{L}\p{N}@.]+/gu, ' ')
        .trim()
    : '';
}

function normalizePhone(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\D/g, '') : '';
}

function extractDomains(value: string): Set<string> {
  return new Set(
    (value.toLowerCase().match(/(?:[a-z0-9-]+\.)+[a-z]{2,}/g) ?? []).map((domain) =>
      domain.replace(/^www\./, ''),
    ),
  );
}

function similarity(left: string, right: string): number {
  if (!left || !right) return 0;
  if (left === right) return 1;
  const leftTokens = new Set(left.split(' ').filter(Boolean));
  const rightTokens = new Set(right.split(' ').filter(Boolean));
  const common = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  return (2 * common) / (leftTokens.size + rightTokens.size);
}
