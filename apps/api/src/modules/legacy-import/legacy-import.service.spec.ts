import { jest } from '@jest/globals';
import * as XLSX from '@e965/xlsx';
import {
  BillingFrequency,
  LegacyCustomerResolution,
  LegacyImportRowStatus,
} from '../../generated/prisma/enums';
import {
  isActiveSubscriptionSheet,
  LegacyImportService,
  OUT_OF_SCOPE_REASON,
} from './legacy-import.service';
import { parseLegacyWorkbook } from './legacy-workbook.parser';

const actor = { actorId: '10000000-0000-4000-8000-000000000001' };

function canonicalWorkbookFixture(): Buffer {
  const workbook = XLSX.utils.book_new();
  const sheet = (rows: unknown[][]) => XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      ['Customer_ID', 'Customer_Order', 'Canonical_Name', 'Review_Status'],
      ['CUST-0001', 1, 'Duplicate Signal Co', 'READY'],
      ['CUST-0002', 2, 'Clean Co', 'READY'],
    ]),
    'Customers',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([['Contact_ID', 'Customer_ID', 'Person_Name', 'Role']]),
    'Contacts',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      [
        'Phone_ID',
        'Customer_ID',
        'Contact_ID',
        'Phone_Type',
        'E164_Normalized',
        'Active',
        'Primary_Draft',
        'Verification_Status',
      ],
    ]),
    'Phone_Channels',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      ['Email_ID', 'Customer_ID', 'Contact_ID', 'Normalized_Email', 'Role', 'Verification_Status'],
      ['EM-0001', 'CUST-0001', '', 'dup@example.test', 'GENERAL', 'UNVERIFIED'],
      ['EM-0002', 'CUST-0002', '', 'clean@example.test', 'GENERAL', 'UNVERIFIED'],
    ]),
    'Email_Channels',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      [
        'Subscription_ID',
        'Source_Sequence',
        'Source_Row',
        'Customer_ID',
        'Billing_Entity_Source',
        'Service_Type_Source',
        'Package_Source',
        'Start_Date',
        'Current_Term_End_Date',
        'Renewal_Interval_Months',
        'Selling_Price_Original',
        'Currency',
        'Review_Status',
      ],
      [
        'SUB-0001',
        1,
        3,
        'CUST-0001',
        'Billing Co',
        'Hosting',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        100,
        'JOD',
        'READY',
      ],
      [
        'SUB-0002',
        2,
        4,
        'CUST-0002',
        'Billing Co',
        'Hosting',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        200,
        'JOD',
        'READY',
      ],
      [
        'SUB-0003',
        3,
        5,
        'CUST-0002',
        'Billing Co',
        'Domain',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        50,
        'JOD',
        'READY',
      ],
    ]),
    'Subscriptions',
  );
  const output: unknown = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  if (Buffer.isBuffer(output)) return output;
  if (output instanceof Uint8Array) return Buffer.from(output);
  throw new Error('The XLSX writer returned an unexpected fixture type.');
}

// Mirrors a real case in the production canonical workbook: one Customer_ID ("CUST-0005",
// "mpr.com.sa") with subscriptions recorded under both Billing Entities.
function multiEntityCanonicalWorkbookFixture(): Buffer {
  const workbook = XLSX.utils.book_new();
  const sheet = (rows: unknown[][]) => XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      ['Customer_ID', 'Customer_Order', 'Canonical_Name', 'Review_Status', 'Billing_Entities_Seen'],
      ['CUST-0005', 1, 'mpr.com.sa', 'READY', 'FUTURE_FORESIGHT_INTERNATIONAL, NEW_SERVE_LOCAL'],
    ]),
    'Customers',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([['Contact_ID', 'Customer_ID', 'Person_Name', 'Role']]),
    'Contacts',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      [
        'Phone_ID',
        'Customer_ID',
        'Contact_ID',
        'Phone_Type',
        'E164_Normalized',
        'Active',
        'Primary_Draft',
        'Verification_Status',
      ],
    ]),
    'Phone_Channels',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      ['Email_ID', 'Customer_ID', 'Contact_ID', 'Normalized_Email', 'Role', 'Verification_Status'],
      ['EM-0001', 'CUST-0005', '', 'mpr@example.test', 'GENERAL', 'UNVERIFIED'],
    ]),
    'Email_Channels',
  );
  XLSX.utils.book_append_sheet(
    workbook,
    sheet([
      [
        'Subscription_ID',
        'Source_Sequence',
        'Source_Row',
        'Customer_ID',
        'Billing_Entity_Source',
        'Service_Type_Source',
        'Package_Source',
        'Start_Date',
        'Current_Term_End_Date',
        'Renewal_Interval_Months',
        'Selling_Price_Original',
        'Currency',
        'Review_Status',
      ],
      [
        'SUB-2001',
        1,
        20,
        'CUST-0005',
        'FUTURE_FORESIGHT_INTERNATIONAL',
        'Hosting',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        100,
        'JOD',
        'READY',
      ],
      [
        'SUB-2002',
        2,
        21,
        'CUST-0005',
        'FUTURE_FORESIGHT_INTERNATIONAL',
        'Domain',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        50,
        'JOD',
        'READY',
      ],
      [
        'SUB-2003',
        3,
        22,
        'CUST-0005',
        'NEW_SERVE_LOCAL',
        'Hosting',
        'CUSTOM Plan',
        new Date('2026-01-01T00:00:00.000Z'),
        new Date('2027-01-01T00:00:00.000Z'),
        12,
        80,
        'JOD',
        'READY',
      ],
    ]),
    'Subscriptions',
  );
  const output: unknown = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  if (Buffer.isBuffer(output)) return output;
  if (output instanceof Uint8Array) return Buffer.from(output);
  throw new Error('The XLSX writer returned an unexpected fixture type.');
}

function explicitDateWorkbookFixture(): Buffer {
  const workbook = XLSX.utils.book_new();
  const rows: unknown[][] = [
    [
      'Start Date',
      'End Date',
      'Renewal date (-15days)',
      'Renewal Frequency',
      'Company Name',
      'E-mail Address',
      'Registration Type',
      'Package',
      'Billing Company',
      'Price JD',
      'Information',
    ],
    [
      new Date('2026-01-16T00:00:00Z'),
      new Date('2027-01-15T00:00:00Z'),
      new Date('2026-12-31T00:00:00Z'),
      '1 Year',
      'SAFE REIMPORT COMPANY',
      'safe-reimport@example.test',
      'Hosting',
      'PREMIUM PLAN',
      'New Serve for Digital Data Transformation',
      250,
      'Web Space 30GB; Mail Space 8GB; Monthly Transfer 250GB',
    ],
  ];
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Active_Subscriptions');
  const output: unknown = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  if (Buffer.isBuffer(output)) return output;
  if (output instanceof Uint8Array) return Buffer.from(output);
  throw new Error('The XLSX writer returned an unexpected fixture type.');
}

describe('LegacyImportService', () => {
  it('keeps all workbook rows traceable while limiting review to Active_Subscriptions', () => {
    const sheets = [
      ...Array.from({ length: 214 }, () => 'Active_Subscriptions'),
      ...Array.from({ length: 388 }, () => 'Suspended_Subscriptions'),
      'Sheet3',
      'Sheet4',
    ];
    const active = sheets.filter(isActiveSubscriptionSheet);
    const skipped = sheets.filter((sheet) => !isActiveSubscriptionSheet(sheet));

    expect(active).toHaveLength(214);
    expect(skipped).toHaveLength(390);
    expect(OUT_OF_SCOPE_REASON).toContain('excluded from the active-subscription migration scope');
  });
  it('refreshes explicit dates in an untouched reused batch and remains idempotent', async () => {
    const buffer = explicitDateWorkbookFixture();
    const parsedRow = parseLegacyWorkbook(buffer, 'dated.xlsx')[0];
    expect(parsedRow).toBeDefined();
    const sourceFileHash = await import('node:crypto').then(({ createHash }) =>
      createHash('sha256').update(buffer).digest('hex'),
    );
    const existing = { id: 'batch-id', sourceFileHash, _count: { rows: 1 } };
    let persistedRow = {
      id: 'row-id',
      sheetName: 'Active_Subscriptions',
      sourceRowNumber: parsedRow!.sourceRowNumber,
      mappedSubscriptions: [
        {
          name: 'PREMIUM PLAN',
          startDate: null,
          renewalDate: null,
          classificationEvidence: { sourceRegistration: 'Hosting' },
        },
      ],
      validationIssues: [
        'Start date requires human confirmation; it is not safely normalized from free text.',
        'The source reminder-date column is preserved but the actual renewal date requires human confirmation.',
        'Package confirmation remains required.',
      ],
      validationStatus: 'INVALID',
    };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        findMany: jest.fn(() => Promise.resolve([persistedRow])),
        update: jest.fn((input: { data: Record<string, unknown> }) => {
          persistedRow = { ...persistedRow, ...input.data };
          return Promise.resolve(persistedRow);
        }),
      },
    };
    const prisma = {
      legacyImportBatch: { findUnique: jest.fn(() => Promise.resolve(existing)) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = {
      record: jest.fn<
        (
          event: { eventKey: string; metadata?: Record<string, unknown> },
          client?: unknown,
        ) => Promise<{
          id: string;
        }>
      >(() => Promise.resolve({ id: 'audit-id' })),
    };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
    );

    const first = await service.createBatch(
      { originalname: 'dated.xlsx', size: buffer.length, buffer },
      actor,
    );
    const second = await service.createBatch(
      { originalname: 'dated.xlsx', size: buffer.length, buffer },
      actor,
    );

    expect(first).toEqual({ batch: existing, reused: true, refreshedRows: 1 });
    expect(second).toEqual({ batch: existing, reused: true, refreshedRows: 0 });
    expect(tx.legacyImportRow.update).toHaveBeenCalledTimes(1);
    expect(persistedRow.mappedSubscriptions[0]).toEqual(
      expect.objectContaining({ startDate: '2026-01-16', renewalDate: '2027-01-15' }),
    );
    expect(persistedRow.validationIssues).toEqual(['Package confirmation remains required.']);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'legacy_import.reimport_detected' }),
      tx,
    );
    expect(audit.record.mock.calls[0]?.[0].metadata).toMatchObject({
      refreshedRows: 1,
      preservedReviewedRows: true,
    });
  });

  it('deletes an unapproved staging batch transactionally and audits the deletion', async () => {
    const batch = {
      id: 'batch-id',
      sourceFileName: 'legacy.xlsx',
      sourceFileHash: 'source-hash',
      status: 'STAGED',
      totalRows: 604,
      _count: { rows: 604 },
    };
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      legacyImportSubscriptionLink: { deleteMany: jest.fn(() => Promise.resolve({ count: 0 })) },
      legacyImportBatch: {
        findUnique: jest.fn(() => Promise.resolve(batch)),
        delete: jest.fn(() => Promise.resolve(batch)),
      },
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        deleteMany: jest.fn(() => Promise.resolve({ count: 604 })),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = {
      record: jest.fn<
        (
          event: { eventKey: string; subjectId?: string; metadata?: Record<string, unknown> },
          client?: unknown,
        ) => Promise<{ id: string }>
      >(() => Promise.resolve({ id: 'audit-id' })),
    };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
    );

    await expect(service.deleteBatch('batch-id', actor)).resolves.toEqual({
      id: 'batch-id',
      deleted: true,
      deletedRows: 604,
    });
    expect(tx.legacyImportRow.deleteMany).toHaveBeenCalledWith({
      where: { batchId: 'batch-id' },
    });
    expect(tx.legacyImportBatch.delete).toHaveBeenCalledWith({ where: { id: 'batch-id' } });
    expect(audit.record.mock.calls[0]?.[0]).toMatchObject({
      eventKey: 'legacy_import.batch_deleted',
      subjectId: 'batch-id',
      metadata: { deletedRows: 604 },
    });
    expect(audit.record.mock.calls[0]?.[1]).toBe(tx);
  });

  it('deletes an approved batch without deleting its live customers or subscriptions', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      legacyImportSubscriptionLink: { deleteMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      legacyImportBatch: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            id: 'batch-id',
            sourceFileName: 'legacy.xlsx',
            sourceFileHash: 'source-hash',
            status: 'IN_REVIEW',
            totalRows: 604,
            _count: { rows: 604 },
          }),
        ),
        delete: jest.fn(),
      },
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(1)),
        deleteMany: jest.fn(() => Promise.resolve({ count: 604 })),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn() };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      {} as never,
      {} as never,
    );

    await expect(service.deleteBatch('batch-id', actor)).resolves.toEqual({ id: 'batch-id', deleted: true, deletedRows: 604 });
    expect(tx.legacyImportSubscriptionLink.deleteMany).toHaveBeenCalledWith({ where: { importRow: { batchId: 'batch-id' } } });
    expect(tx.legacyImportRow.deleteMany).toHaveBeenCalledWith({ where: { batchId: 'batch-id' } });
    expect(tx.legacyImportBatch.delete).toHaveBeenCalledWith({ where: { id: 'batch-id' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'legacy_import.batch_deleted',
      metadata: expect.objectContaining({ approvedOrLiveLinkedRows: 1, detachedSubscriptionLinks: 1 }) as unknown }), tx);
  });

  it('deletes an approved import row and only its source links, preserving live records', async () => {
    const row = { id: 'r', batchId: 'b', status: 'APPROVED', sourceReference: 'source', rowFingerprint: 'hash', approvedCustomerId: 'c' };
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      legacyImportRow: { findUnique: jest.fn(() => Promise.resolve(row)), delete: jest.fn(), count: jest.fn(() => Promise.resolve(0)) },
      legacyImportSubscriptionLink: { deleteMany: jest.fn(() => Promise.resolve({ count: 2 })) },
      legacyImportBatch: { update: jest.fn() },
    };
    const audit = { record: jest.fn() };
    const prisma = { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) };
    const service = new LegacyImportService(prisma as never, {} as never, audit as never, {} as never, {} as never);
    await expect(service.deleteRow('r', actor)).resolves.toEqual({ id: 'r', deleted: true });
    expect(tx.legacyImportSubscriptionLink.deleteMany).toHaveBeenCalledWith({ where: { importRowId: 'r' } });
    expect(tx.legacyImportRow.delete).toHaveBeenCalledWith({ where: { id: 'r' } });
    expect(tx.legacyImportBatch.update).toHaveBeenCalledWith({ where: { id: 'b' }, data: { status: 'COMPLETED' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'legacy_import.row_deleted', oldState: row }), tx);
  });

  it('approves validated staging into traceable live records and is repeat-safe', async () => {
    const readyRow = {
      id: 'row-id',
      batchId: 'batch-id',
      billingEntityId: 'entity-id',
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: 'legacy.xls#Active!2',
      customerResolution: LegacyCustomerResolution.CREATE_NEW,
      candidateCustomerId: null,
      mappedCustomer: {
        nameEn: 'Legacy Customer',
        primaryEmail: 'legacy@example.test',
        billingEntityId: 'entity-id',
        preferredLanguage: 'en',
      },
      mappedSubscriptions: [
        {
          serviceTypeId: 'service-type-id',
          name: 'Legacy Hosting',
          startDate: '2026-01-01',
          renewalDate: '2027-01-01',
          billingFrequency: BillingFrequency.ANNUAL,
          sellingPrice: '100.000',
          currency: 'JOD',
          providerAutoRenews: true,
          graceHours: 24,
          status: 'ACTIVE',
        },
      ],
      subscriptionLinks: [],
    };
    const approvedRow = {
      ...readyRow,
      status: LegacyImportRowStatus.APPROVED,
      approvedCustomerId: 'customer-id',
      subscriptionLinks: [{ subscription: { id: 'subscription-id' } }],
    };
    const customer = { id: 'customer-id', nameEn: 'Legacy Customer' };
    const subscription = { id: 'subscription-id', name: 'Legacy Hosting' };
    const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '100.000' })) };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest
          .fn<() => Promise<typeof readyRow | typeof approvedRow>>()
          .mockResolvedValueOnce(readyRow)
          .mockResolvedValueOnce(approvedRow),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({ ...readyRow, status: 'APPROVED' })),
      },
      customer: {
        create: jest.fn(() => Promise.resolve({ ...customer, contacts: [] })),
        findUnique: jest.fn(),
        findFirst: jest.fn(() => Promise.resolve(null)),
      },
      customerEmailAddress: { createMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      customerPhoneNumber: { createMany: jest.fn(() => Promise.resolve({ count: 0 })) },
      subscription: { create: jest.fn(() => Promise.resolve(subscription)) },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = {
      record: jest.fn<(event: { eventKey: string }, client?: unknown) => Promise<{ id: string }>>(
        () => Promise.resolve({ id: 'audit-id' }),
      ),
    };
    const customerCode = { next: jest.fn(() => Promise.resolve('CUS-001')) };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('CUS-001-S01')) };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    const first = await service.approveRow('row-id', actor);
    const second = await service.approveRow('row-id', actor);

    expect(first).toEqual(expect.objectContaining({ customerId: 'customer-id', reused: false }));
    expect(second).toEqual(expect.objectContaining({ customerId: 'customer-id', reused: true }));
    expect(tx.customer.create).toHaveBeenCalledTimes(1);
    expect(tx.subscription.create).toHaveBeenCalledTimes(1);
    expect(tx.legacyImportSubscriptionLink.create).toHaveBeenCalledWith({
      data: { importRowId: 'row-id', subscriptionId: 'subscription-id' },
    });
    expect(audit.record.mock.calls.map((call) => call[0])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventKey: 'legacy_import.live_customer_created' }),
        expect.objectContaining({ eventKey: 'legacy_import.live_subscription_created' }),
        expect.objectContaining({ eventKey: 'legacy_import.row_approved' }),
      ]),
    );
  });

  it('resolves two sibling canonical rows to the same customer instead of creating a duplicate', async () => {
    const canonicalCustomerRef = 'canonical.xlsx#Customers!CUST-0001';
    const buildRow = (id: string, subscriptionCode: string) => ({
      id,
      batchId: 'batch-id',
      billingEntityId: 'entity-id',
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: `canonical.xlsx#Subscriptions!${subscriptionCode}`,
      customerResolution: LegacyCustomerResolution.CREATE_NEW,
      candidateCustomerId: null,
      mappedCustomer: {
        nameEn: 'Canonical Customer',
        primaryEmail: 'canonical@example.test',
        billingEntityId: 'entity-id',
        preferredLanguage: 'en',
        sourceLegacyReference: canonicalCustomerRef,
      },
      mappedSubscriptions: [
        {
          serviceTypeId: 'service-type-id',
          name: 'Canonical Hosting',
          startDate: '2026-01-01',
          renewalDate: '2027-01-01',
          billingFrequency: BillingFrequency.ANNUAL,
          sellingPrice: '100.000',
          currency: 'JOD',
          providerAutoRenews: true,
          graceHours: 24,
          status: 'ACTIVE',
        },
      ],
      subscriptionLinks: [],
    });
    const rowA = buildRow('row-a', 'SUB-0001');
    const rowB = buildRow('row-b', 'SUB-0002');
    const customer = { id: 'customer-id', contacts: [] };
    const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '100.000' })) };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest
          .fn<() => Promise<typeof rowA>>()
          .mockResolvedValueOnce(rowA)
          .mockResolvedValueOnce(rowB),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({})),
      },
      customer: {
        create: jest.fn(() => Promise.resolve(customer)),
        findFirst: jest
          .fn<() => Promise<typeof customer | null>>()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(customer),
      },
      customerEmailAddress: { createMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      customerPhoneNumber: { createMany: jest.fn(() => Promise.resolve({ count: 0 })) },
      subscription: {
        create: jest
          .fn<() => Promise<{ id: string }>>()
          .mockResolvedValueOnce({ id: 'subscription-a' })
          .mockResolvedValueOnce({ id: 'subscription-b' }),
      },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn(() => Promise.resolve('CUS-002')) };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('CUS-002-S01')) };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    const first = await service.approveRow('row-a', actor);
    const second = await service.approveRow('row-b', actor);

    expect(first).toEqual(expect.objectContaining({ customerId: 'customer-id' }));
    expect(second).toEqual(expect.objectContaining({ customerId: 'customer-id' }));
    expect(tx.customer.create).toHaveBeenCalledTimes(1);
    expect(tx.customer.findFirst).toHaveBeenCalledWith({
      where: { sourceLegacyReference: canonicalCustomerRef },
    });
    expect(tx.subscription.create).toHaveBeenCalledTimes(2);
  });

  it('creates two separate customers, each via the shared CustomerCodeService, when the same canonical Customer_ID has rows under different Billing Entities', async () => {
    const buildRow = (
      id: string,
      subscriptionCode: string,
      billingEntityId: string,
      sourceLegacyReference: string,
    ) => ({
      id,
      batchId: 'batch-id',
      billingEntityId: billingEntityId,
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: `canonical.xlsx#Subscriptions!${subscriptionCode}`,
      customerResolution: LegacyCustomerResolution.CREATE_NEW,
      candidateCustomerId: null,
      mappedCustomer: {
        nameEn: 'mpr.com.sa',
        primaryEmail: 'mpr@example.test',
        billingEntityId,
        preferredLanguage: 'en',
        sourceLegacyReference,
      },
      mappedSubscriptions: [
        {
          serviceTypeId: 'service-type-id',
          name: 'Hosting',
          startDate: '2026-01-01',
          renewalDate: '2027-01-01',
          billingFrequency: BillingFrequency.ANNUAL,
          sellingPrice: '100.000',
          currency: 'JOD',
          providerAutoRenews: true,
          graceHours: 24,
          status: 'ACTIVE',
        },
      ],
      subscriptionLinks: [],
    });
    const ffRow = buildRow(
      'row-ff',
      'SUB-FF',
      'ff-entity-id',
      'canonical.xlsx#Customers!CUST-0005#BillingEntity!ff-entity-id',
    );
    const nsRow = buildRow(
      'row-ns',
      'SUB-NS',
      'ns-entity-id',
      'canonical.xlsx#Customers!CUST-0005#BillingEntity!ns-entity-id',
    );
    const ffCustomer = { id: 'ff-customer-id', customerCode: 'FF0001', contacts: [] };
    const nsCustomer = { id: 'ns-customer-id', customerCode: 'NS0001', contacts: [] };
    const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '100.000' })) };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest
          .fn<() => Promise<typeof ffRow>>()
          .mockResolvedValueOnce(ffRow)
          .mockResolvedValueOnce(nsRow),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({})),
      },
      customer: {
        // Every lookup misses — the two rows' sourceLegacyReference values are distinct, so
        // neither should ever find the other's customer.
        findFirst: jest.fn(() => Promise.resolve(null)),
        create: jest
          .fn<(input: { data: Record<string, unknown> }) => Promise<typeof ffCustomer>>()
          .mockResolvedValueOnce(ffCustomer)
          .mockResolvedValueOnce(nsCustomer),
      },
      customerEmailAddress: { createMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      customerPhoneNumber: { createMany: jest.fn(() => Promise.resolve({ count: 0 })) },
      subscription: {
        create: jest
          .fn<() => Promise<{ id: string }>>()
          .mockResolvedValueOnce({ id: 'subscription-ff' })
          .mockResolvedValueOnce({ id: 'subscription-ns' }),
      },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = {
      next: jest
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce('FF0001')
        .mockResolvedValueOnce('NS0001'),
    };
    const subscriptionCode = {
      next: jest
        .fn<() => Promise<string>>()
        .mockResolvedValueOnce('FF0001-S01')
        .mockResolvedValueOnce('NS0001-S01'),
    };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    const ff = await service.approveRow('row-ff', actor);
    const ns = await service.approveRow('row-ns', actor);

    expect(ff).toEqual(expect.objectContaining({ customerId: 'ff-customer-id' }));
    expect(ns).toEqual(expect.objectContaining({ customerId: 'ns-customer-id' }));
    expect(ff.customerId).not.toBe(ns.customerId);
    expect(tx.customer.create).toHaveBeenCalledTimes(2);
    // The shared CustomerCodeService is called once per new customer, keyed on that row's own
    // Billing Entity — never a separate import-only code generator.
    expect(customerCode.next).toHaveBeenCalledTimes(2);
    expect(customerCode.next).toHaveBeenNthCalledWith(1, tx, 'ff-entity-id');
    expect(customerCode.next).toHaveBeenNthCalledWith(2, tx, 'ns-entity-id');
    expect(tx.customer.create.mock.calls[0]?.[0].data).toMatchObject({
      customerCode: 'FF0001',
      billingEntityId: 'ff-entity-id',
    });
    expect(tx.customer.create.mock.calls[1]?.[0].data).toMatchObject({
      customerCode: 'NS0001',
      billingEntityId: 'ns-entity-id',
    });
  });

  it('attaching an explicitly selected existing customer never creates a new customer or code, even when a canonical reference is present', async () => {
    const row = {
      id: 'row-id',
      batchId: 'batch-id',
      billingEntityId: 'entity-id',
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: 'canonical.xlsx#Subscriptions!SUB-0001',
      customerResolution: LegacyCustomerResolution.ATTACH_EXISTING,
      candidateCustomerId: 'existing-customer-id',
      mappedCustomer: null,
      mappedSubscriptions: [
        {
          serviceTypeId: 'service-type-id',
          name: 'Hosting',
          startDate: '2026-01-01',
          renewalDate: '2027-01-01',
          billingFrequency: BillingFrequency.ANNUAL,
          sellingPrice: '100.000',
          currency: 'JOD',
          providerAutoRenews: true,
          graceHours: 24,
          status: 'ACTIVE',
        },
      ],
      subscriptionLinks: [],
    };
    const existingCustomer = { id: 'existing-customer-id', customerCode: 'FF0007' };
    const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '100.000' })) };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest.fn(() => Promise.resolve(row)),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({})),
      },
      customer: {
        findUnique: jest.fn(() => Promise.resolve(existingCustomer)),
        create: jest.fn(),
        findFirst: jest.fn(),
      },
      subscription: { create: jest.fn(() => Promise.resolve({ id: 'subscription-id' })) },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn<() => Promise<string>>() };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('FF0007-S02')) };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    const result = await service.approveRow('row-id', actor);

    expect(result).toEqual(expect.objectContaining({ customerId: 'existing-customer-id' }));
    expect(tx.customer.findUnique).toHaveBeenCalledWith({ where: { id: 'existing-customer-id' } });
    expect(tx.customer.create).not.toHaveBeenCalled();
    expect(tx.customer.findFirst).not.toHaveBeenCalled();
    expect(customerCode.next).not.toHaveBeenCalled();
  });

  it('stages the same canonical Customer_ID under two Billing Entities with distinct customer references, and the same reference for rows sharing both', async () => {
    const createdRows: Array<{ data: Record<string, unknown> }> = [];
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportBatch: { create: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
      legacyImportRow: {
        create: jest.fn((input: { data: Record<string, unknown> }) => {
          createdRows.push(input);
          return Promise.resolve({ id: `row-${String(createdRows.length)}` });
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      legacyImportBatch: { findUnique: jest.fn(() => Promise.resolve(null)) },
      customer: { findMany: jest.fn(() => Promise.resolve([])) },
      billingEntity: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'ff-entity-id', name: 'FUTURE_FORESIGHT_INTERNATIONAL' },
            { id: 'ns-entity-id', name: 'NEW_SERVE_LOCAL' },
          ]),
        ),
      },
      serviceType: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'hosting-id', name: 'Hosting' },
            { id: 'domain-id', name: 'Domain' },
          ]),
        ),
      },
      servicePackage: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const encryption = { encrypt: jest.fn(() => 'ciphertext') };
    const service = new LegacyImportService(
      prisma as never,
      encryption as never,
      audit as never,
      {} as never,
      {} as never,
    );

    const buffer = multiEntityCanonicalWorkbookFixture();
    await service.createBatch(
      { originalname: 'canonical.xlsx', size: buffer.length, buffer },
      actor,
    );

    expect(createdRows).toHaveLength(3);
    const byReference = (subCode: string) => {
      const row = createdRows.find(
        (entry) => entry.data.sourceReference === `canonical.xlsx#Subscriptions!${subCode}`,
      );
      const mappedCustomer = row?.data.mappedCustomer as {
        sourceLegacyReference: string;
        billingEntityId: string;
      };
      return mappedCustomer;
    };

    const ffSub1 = byReference('SUB-2001');
    const ffSub2 = byReference('SUB-2002');
    const nsSub = byReference('SUB-2003');

    expect(ffSub1.billingEntityId).toBe('ff-entity-id');
    expect(ffSub2.billingEntityId).toBe('ff-entity-id');
    expect(nsSub.billingEntityId).toBe('ns-entity-id');

    // Same Customer_ID, same Billing Entity -> identical reference, so approval reuses one
    // customer for both FF subscriptions.
    expect(ffSub1.sourceLegacyReference).toBe(ffSub2.sourceLegacyReference);
    // Same Customer_ID, different Billing Entity -> a distinct reference, so approval must not
    // reuse the FF customer for the NS subscription (the exact bug this fix closes).
    expect(nsSub.sourceLegacyReference).not.toBe(ffSub1.sourceLegacyReference);
    expect(ffSub1.sourceLegacyReference).toContain('CUST-0005');
    expect(ffSub1.sourceLegacyReference).toContain('ff-entity-id');
    expect(nsSub.sourceLegacyReference).toContain('ns-entity-id');
  });

  it('does not flag a same-named existing customer under a different Billing Entity as a duplicate', async () => {
    // Already an NS customer named "mpr.com.sa" — an exact name match for the incoming FF/NS rows,
    // but under a third, unrelated Billing Entity, so it must never surface as a duplicate
    // candidate for either of them: same name across Billing Entities is a valid, separate record.
    const existingCustomer = {
      id: 'existing-customer-id',
      customerCode: 'NS0099',
      nameEn: 'mpr.com.sa',
      nameAr: null,
      billingEntityId: 'other-entity-id',
      primaryEmail: 'other@example.test',
      secondaryEmail: null,
      phone: null,
      subscriptions: [],
    };
    const createdRows: Array<{ data: Record<string, unknown> }> = [];
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportBatch: { create: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
      legacyImportRow: {
        create: jest.fn((input: { data: Record<string, unknown> }) => {
          createdRows.push(input);
          return Promise.resolve({ id: `row-${String(createdRows.length)}` });
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      legacyImportBatch: { findUnique: jest.fn(() => Promise.resolve(null)) },
      customer: { findMany: jest.fn(() => Promise.resolve([existingCustomer])) },
      billingEntity: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'ff-entity-id', name: 'FUTURE_FORESIGHT_INTERNATIONAL' },
            { id: 'ns-entity-id', name: 'NEW_SERVE_LOCAL' },
          ]),
        ),
      },
      serviceType: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'hosting-id', name: 'Hosting' },
            { id: 'domain-id', name: 'Domain' },
          ]),
        ),
      },
      servicePackage: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const encryption = { encrypt: jest.fn(() => 'ciphertext') };
    const service = new LegacyImportService(
      prisma as never,
      encryption as never,
      audit as never,
      {} as never,
      {} as never,
    );

    const buffer = multiEntityCanonicalWorkbookFixture();
    await service.createBatch(
      { originalname: 'canonical.xlsx', size: buffer.length, buffer },
      actor,
    );

    for (const row of createdRows) {
      expect(row.data.duplicateCandidates).toEqual([]);
    }
  });

  it('refuses approval while a row still requires manual review', async () => {
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        findUnique: jest.fn(() =>
          Promise.resolve({ id: 'row-id', status: LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW }),
        ),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await expect(service.approveRow('row-id', actor)).rejects.toThrow(
      'must be validated before approval',
    );
  });

  it("stages a canonical workbook: flags a shared email as a review signal without auto-merging, and shares one customer reference across a customer's multiple subscriptions", async () => {
    const existingCustomer = {
      id: 'existing-customer-id',
      customerCode: 'CUS-001',
      nameEn: 'Existing Customer',
      nameAr: null,
      billingEntityId: 'entity-id',
      primaryEmail: 'dup@example.test',
      secondaryEmail: null,
      phone: null,
      subscriptions: [],
    };
    const createdRows: Array<{ data: Record<string, unknown> }> = [];
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportBatch: { create: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
      legacyImportRow: {
        create: jest.fn((input: { data: Record<string, unknown> }) => {
          createdRows.push(input);
          return Promise.resolve({ id: `row-${String(createdRows.length)}` });
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      legacyImportBatch: { findUnique: jest.fn(() => Promise.resolve(null)) },
      customer: { findMany: jest.fn(() => Promise.resolve([existingCustomer])) },
      billingEntity: {
        findMany: jest.fn(() => Promise.resolve([{ id: 'entity-id', name: 'Billing Co' }])),
      },
      serviceType: {
        findMany: jest.fn(() =>
          Promise.resolve([
            { id: 'hosting-id', name: 'Hosting' },
            { id: 'domain-id', name: 'Domain' },
          ]),
        ),
      },
      servicePackage: { findMany: jest.fn(() => Promise.resolve([])) },
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const encryption = { encrypt: jest.fn(() => 'ciphertext') };
    const service = new LegacyImportService(
      prisma as never,
      encryption as never,
      audit as never,
      {} as never,
      {} as never,
    );

    const buffer = canonicalWorkbookFixture();
    const result = await service.createBatch(
      { originalname: 'canonical.xlsx', size: buffer.length, buffer },
      actor,
    );

    expect(result.reused).toBe(false);
    expect(createdRows).toHaveLength(3);

    const duplicateRow = createdRows.find(
      (row) => row.data.sourceReference === 'canonical.xlsx#Subscriptions!SUB-0001',
    );
    expect(duplicateRow?.data.status).toBe(LegacyImportRowStatus.REQUIRES_MANUAL_REVIEW);
    expect(duplicateRow?.data.customerResolution).toBeUndefined();
    expect(String(duplicateRow?.data.validationIssues)).toMatch(/duplicate customer/i);

    const cleanRows = createdRows.filter((row) =>
      ['canonical.xlsx#Subscriptions!SUB-0002', 'canonical.xlsx#Subscriptions!SUB-0003'].includes(
        row.data.sourceReference as string,
      ),
    );
    expect(cleanRows).toHaveLength(2);
    const customerRefs = cleanRows.map(
      (row) => (row.data.mappedCustomer as { sourceLegacyReference: string }).sourceLegacyReference,
    );
    // The reference is Billing-Entity-aware (see the multi-entity tests below): both of
    // CUST-0002's subscriptions resolve to the same Billing Entity ('entity-id' in this fixture),
    // so they still share one reference and therefore one customer on approval.
    expect(customerRefs[0]).toBe('canonical.xlsx#Customers!CUST-0002#BillingEntity!entity-id');
    expect(customerRefs[0]).toBe(customerRefs[1]);

    // The canonical sheet gives Start Date / End Date / the renewal interval as typed columns,
    // not the free text the reused classifier normally parses them from — every staged row's
    // issue list must never claim they are "missing" just because that free text is absent.
    for (const row of createdRows) {
      expect(String(row.data.validationIssues)).not.toMatch(
        /Date column is missing or invalid|Renewal interval requires human confirmation/,
      );
    }

    // billingFrequency must be computed from the canonical sheet's own Renewal_Interval_Months
    // (here 12 -> ANNUAL), not from the reused classifier's free-text parsing, which never sees
    // any frequency text for a canonical row and would otherwise always leave it undefined —
    // silently producing a row nothing in the UI could fix, since only REQUIRES_MANUAL_REVIEW
    // rows show an editable form at all.
    for (const row of createdRows) {
      const subscriptions = row.data.mappedSubscriptions as Array<{ billingFrequency?: string }>;
      expect(subscriptions[0]?.billingFrequency).toBe(BillingFrequency.ANNUAL);
    }
  });
});

describe('LegacyImportService.approveRow Subscription Code generation', () => {
  const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '100.000' })) };
  const mappedSubscription = {
    serviceTypeId: 'service-type-id',
    name: 'Hosting',
    startDate: '2026-01-01',
    renewalDate: '2027-01-01',
    billingFrequency: BillingFrequency.ANNUAL,
    sellingPrice: '100.000',
    currency: 'JOD',
    providerAutoRenews: true,
    graceHours: 24,
    status: 'ACTIVE',
  };

  it('CREATE_NEW: never mints its own code — it asks the shared SubscriptionCodeService, keyed on the newly created customer, and never produces a LEG-S-* code', async () => {
    const row = {
      id: 'row-id',
      batchId: 'batch-id',
      billingEntityId: 'entity-id',
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: 'canonical.xlsx#Subscriptions!SUB-0050',
      customerResolution: LegacyCustomerResolution.CREATE_NEW,
      candidateCustomerId: null,
      mappedCustomer: {
        nameEn: 'New Customer',
        primaryEmail: 'new@example.test',
        billingEntityId: 'entity-id',
        preferredLanguage: 'en',
      },
      mappedSubscriptions: [mappedSubscription],
      subscriptionLinks: [],
    };
    const customer = { id: 'customer-id', contacts: [] };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest.fn(() => Promise.resolve(row)),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({})),
      },
      customer: {
        create: jest.fn(() => Promise.resolve(customer)),
        findFirst: jest.fn(() => Promise.resolve(null)),
      },
      customerEmailAddress: { createMany: jest.fn(() => Promise.resolve({ count: 1 })) },
      customerPhoneNumber: { createMany: jest.fn(() => Promise.resolve({ count: 0 })) },
      subscription: {
        create: jest.fn((input: { data: Record<string, unknown> }) =>
          Promise.resolve({ id: 'subscription-id', ...input.data }),
        ),
      },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn(() => Promise.resolve('FF0038')) };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('FF0038-S03')) };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    await service.approveRow('row-id', actor);

    expect(subscriptionCode.next).toHaveBeenCalledWith(tx, 'customer-id');
    const created = (
      tx.subscription.create.mock.calls[0]?.[0] as { data: { subscriptionCode: string } }
    ).data;
    expect(created.subscriptionCode).toBe('FF0038-S03');
    expect(created.subscriptionCode).not.toMatch(/^LEG-S-/);
  });

  it('ATTACH_EXISTING: continues the selected existing customer\'s own sequence instead of the retired LEG-S generator', async () => {
    const row = {
      id: 'row-id',
      batchId: 'batch-id',
      billingEntityId: 'entity-id',
      status: LegacyImportRowStatus.READY_FOR_APPROVAL,
      sourceReference: 'canonical.xlsx#Subscriptions!SUB-0051',
      customerResolution: LegacyCustomerResolution.ATTACH_EXISTING,
      candidateCustomerId: 'existing-customer-id',
      mappedCustomer: null,
      mappedSubscriptions: [mappedSubscription],
      subscriptionLinks: [],
    };
    const existingCustomer = { id: 'existing-customer-id', customerCode: 'FF0050' };
    const tx = {
      $queryRaw: jest.fn((strings: TemplateStringsArray, id: string) => Promise.resolve(/FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers|FROM service_types|FROM service_packages|FROM currencies/.test(strings.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        count: jest.fn(() => Promise.resolve(0)),
        findUnique: jest.fn(() => Promise.resolve(row)),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
        update: jest.fn(() => Promise.resolve({})),
      },
      customer: { findUnique: jest.fn(() => Promise.resolve(existingCustomer)) },
      subscription: {
        create: jest.fn((input: { data: Record<string, unknown> }) =>
          Promise.resolve({ id: 'subscription-id', ...input.data }),
        ),
      },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      legacyImportSubscriptionLink: { create: jest.fn(() => Promise.resolve({ id: 'link-id' })) },
      legacyImportBatch: { update: jest.fn(() => Promise.resolve({ id: 'batch-id' })) },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn<() => Promise<string>>() };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('FF0050-S03')) };
    const service = new LegacyImportService(
      prisma as never,
      {} as never,
      audit as never,
      customerCode,
      subscriptionCode,
    );

    await service.approveRow('row-id', actor);

    expect(customerCode.next).not.toHaveBeenCalled();
    expect(subscriptionCode.next).toHaveBeenCalledWith(tx, 'existing-customer-id');
    const created = (
      tx.subscription.create.mock.calls[0]?.[0] as { data: { subscriptionCode: string } }
    ).data;
    expect(created.subscriptionCode).toBe('FF0050-S03');
  });
});


describe('QA2 import batch concurrency and deleted issuer', () => {
  it('rejects a removed staging batch before any approval writes', async () => {
    const tx = {
      $queryRaw: jest.fn((sql: TemplateStringsArray) => Promise.resolve(sql.join('').includes('FROM users u') ? [{ id: actor.actorId, displayName: 'Operator' }] : [])),
      legacyImportRow: { findUnique: jest.fn(), updateMany: jest.fn() },
    };
    const service = new LegacyImportService({ $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as never, {} as never, {} as never, {} as never, {} as never);
    await expect(service.approveRow('deleted', actor)).rejects.toThrow('Staged row not found.');
    expect(tx.legacyImportRow.findUnique).not.toHaveBeenCalled();
    expect(tx.legacyImportRow.updateMany).not.toHaveBeenCalled();
  });

  it('does not approve a row assigned to a removed issuer', async () => {
    const tx = {
      $queryRaw: jest.fn((sql: TemplateStringsArray) => Promise.resolve(/FROM users u|FROM legacy_import_batches/.test(sql.join('')) ? [{ id: actor.actorId, displayName: 'Operator' }] : [])),
      legacyImportRow: { findUnique: jest.fn(() => Promise.resolve({ id: 'row', batchId: 'batch', billingEntityId: 'issuer', status: LegacyImportRowStatus.READY_FOR_APPROVAL })), updateMany: jest.fn() },
    };
    const service = new LegacyImportService({ $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as never, {} as never, {} as never, {} as never, {} as never);
    await expect(service.approveRow('row', actor)).rejects.toThrow('Select an active issuer');
    expect(tx.legacyImportRow.updateMany).not.toHaveBeenCalled();
  });
});

describe('QA2 import catalog retirement', () => {
  it('rejects approval when a previously mapped service type no longer exists or is inactive', async () => {
    const tx = {
      $queryRaw: jest.fn((sql: TemplateStringsArray, id: string) => Promise.resolve(
        /FROM users u|FROM legacy_import_batches|FROM billing_entities|FROM customers/.test(sql.join('')) ? [{ id, displayName: 'Operator' }] : [])),
      legacyImportRow: {
        findUnique: jest.fn(() => Promise.resolve({
          id: 'row', batchId: 'batch', billingEntityId: 'issuer',
          status: LegacyImportRowStatus.READY_FOR_APPROVAL,
          customerResolution: LegacyCustomerResolution.ATTACH_EXISTING, candidateCustomerId: 'customer',
          mappedSubscriptions: [{ serviceTypeId: 'retired-type', currency: 'JOD' }],
          subscriptionLinks: [],
        })),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
      },
      customer: { findUnique: jest.fn(() => Promise.resolve({ id: 'customer', billingEntityLiveId: 'issuer' })) },
      subscription: { create: jest.fn() },
    };
    const subscriptionCode = { next: jest.fn() };
    const service = new LegacyImportService({ $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as never, {} as never, {} as never, {} as never, subscriptionCode as never);
    await expect(service.approveRow('row', actor)).rejects.toThrow('mapped Service Type changed');
    expect(subscriptionCode.next).not.toHaveBeenCalled();
    expect(tx.subscription.create).not.toHaveBeenCalled();
  });
});
