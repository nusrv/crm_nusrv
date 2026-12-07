import { jest } from '@jest/globals';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { REQUIRED_ROLES_KEY } from '../identity/auth.constants';
import { TechnicalConnectionsController } from './technical-connections/technical-connections.controller';
import { TechnicalConnectionsService } from './technical-connections/technical-connections.service';
import { SubscriptionConnectionsController } from './subscription-connections/subscription-connections.controller';
import { SubscriptionConnectionsService } from './subscription-connections/subscription-connections.service';
import { ServicePackagesController } from './service-packages/service-packages.controller';
import { ServicePackagesService } from './service-packages/service-packages.service';
import { ServiceTypesController } from './service-types/service-types.controller';
import { ServiceTypesService } from './service-types/service-types.service';
import { CurrenciesController } from './currencies/currencies.controller';
import { CurrenciesService } from './currencies/currencies.service';
import { CustomerChannelsController } from './customers/customer-channels.controller';
import { CustomerChannelsService } from './customers/customer-channels.service';
import { CustomersController } from './customers/customers.controller';
import { CustomersService } from './customers/customers.service';
import { BillingEntitiesController } from './billing-entities/billing-entities.controller';
import { BillingEntitiesService } from './billing-entities/billing-entities.service';
import { JoFotaraConnectionsController } from './invoices/jofotara-connections.controller';
import { JoFotaraConnectionsService } from './invoices/jofotara-connections.service';
import { MailSettingsController } from './mail/mail-settings.controller';
import { MailSettingsService } from './mail/mail-settings.service';

const actor = { actorId: 'admin' };
const result = (count = 1) => jest.fn(() => Promise.resolve({ count }));
const query = <T>(value: T) => jest.fn(() => Promise.resolve(value));
function harness<T>(tx: T) {
  const audit = { record: jest.fn() };
  const prisma = { $transaction: (fn: (client: T) => unknown) => fn(tx) };
  return { audit, prisma };
}

describe('QA2 expanded ADMIN local deletion', () => {
  it('limits all newly added deletion routes to ADMIN', () => {
    for (const handler of [
      controllerHandler(TechnicalConnectionsController.prototype, 'remove'),
      controllerHandler(SubscriptionConnectionsController.prototype, 'remove'),
      controllerHandler(ServicePackagesController.prototype, 'remove'),
      controllerHandler(ServiceTypesController.prototype, 'remove'),
      controllerHandler(CurrenciesController.prototype, 'remove'),
      controllerHandler(CustomerChannelsController.prototype, 'removeEmail'),
      controllerHandler(CustomerChannelsController.prototype, 'removePhone'),
      controllerHandler(CustomersController.prototype, 'deleteContact'),
      controllerHandler(BillingEntitiesController.prototype, 'remove'),
      controllerHandler(JoFotaraConnectionsController.prototype, 'remove'),
      controllerHandler(MailSettingsController.prototype, 'remove'),
    ]) {
      expect(Reflect.getMetadata(REQUIRED_ROLES_KEY, handler)).toEqual(['ADMIN']);
    }
  });

  it('deletes a local technical connection and its mappings without touching a subscription', async () => {
    const tx = {
      technicalConnection: { findUnique: query({ id: 'c', code: 'C', type: 'MANUAL' }), delete: result() },
      subscriptionConnection: { deleteMany: result(2) },
    };
    const { audit, prisma } = harness(tx);
    const service = new TechnicalConnectionsService(prisma as never, {} as never, audit as never);
    await expect(service.remove('c', actor)).resolves.toEqual({ id: 'c', deleted: true });
    expect(tx.subscriptionConnection.deleteMany).toHaveBeenCalledWith({ where: { technicalConnectionId: 'c' } });
    expect(tx.technicalConnection.delete).toHaveBeenCalledWith({ where: { id: 'c' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'technical_connection.deleted', metadata: { mappingsDeleted: 2 } }), tx);
  });

  it('deletes only the selected subscription mapping', async () => {
    const tx = { subscriptionConnection: { findUnique: query({ id: 'm', subscriptionId: 's', technicalConnectionId: 'c' }), delete: result() } };
    const { audit, prisma } = harness(tx);
    const service = new SubscriptionConnectionsService(prisma as never, audit as never);
    await expect(service.remove('m', actor)).resolves.toEqual({ id: 'm', deleted: true });
    expect(tx.subscriptionConnection.delete).toHaveBeenCalledWith({ where: { id: 'm' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'subscription_connection.deleted' }), tx);
  });

  it('does not delete or audit an unknown mapping', async () => {
    const tx = { subscriptionConnection: { findUnique: query(null), delete: result() } };
    const { audit, prisma } = harness(tx);
    const service = new SubscriptionConnectionsService(prisma as never, audit as never);
    await expect(service.remove('missing', actor)).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.subscriptionConnection.delete).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('detaches packages from subscriptions, preserving existing name snapshots and prices', async () => {
    const tx = {
      $queryRaw: query([{ id: 'p' }]),
      servicePackage: { findUnique: query({ id: 'p', name: 'Package' }), delete: result() },
      subscription: { updateMany: result(2) },
      servicePackageTerm: { deleteMany: result(3) },
    };
    const { audit, prisma } = harness(tx);
    const service = new ServicePackagesService(prisma as never, audit as never);
    await expect(service.remove('p', actor)).resolves.toEqual({ id: 'p', deleted: true });
    expect(tx.subscription.updateMany).toHaveBeenNthCalledWith(1, { where: { servicePackageId: 'p', packageNameSnapshot: null }, data: { packageNameSnapshot: 'Package' } });
    expect(tx.subscription.updateMany).toHaveBeenNthCalledWith(2, { where: { servicePackageId: 'p' }, data: { servicePackageId: null } });
    expect(tx.servicePackageTerm.deleteMany).toHaveBeenCalledWith({ where: { servicePackageId: 'p' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'service_package.deleted' }), tx);
  });

  it('deletes a referenced service type while preserving subscription and package names', async () => {
    const tx = {
      $queryRaw: query([]), serviceType: { findUnique: query({ id: 't', name: 'Hosting' }), delete: result() },
      subscription: { updateMany: result(2) }, servicePackage: { updateMany: result(3) },
    };
    const { audit, prisma } = harness(tx);
    const service = new ServiceTypesService(prisma as never, audit as never);
    await expect(service.remove('t', actor)).resolves.toEqual({ id: 't', deleted: true });
    expect(tx.subscription.updateMany).toHaveBeenCalledWith({ where: { serviceTypeId: 't' }, data: { serviceTypeId: null, serviceTypeNameSnapshot: 'Hosting' } });
    expect(tx.servicePackage.updateMany).toHaveBeenCalledWith({ where: { serviceTypeId: 't' }, data: { serviceTypeId: null, serviceTypeNameSnapshot: 'Hosting', active: false } });
    expect(tx.serviceType.delete).toHaveBeenCalledWith({ where: { id: 't' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'service_type.deleted', metadata: { subscriptionsDetached: 2, packagesDisabled: 3 } }), tx);
  });

  it('protects base JOD and removes other currency definitions without changing contract denominations', async () => {
    const tx = {
      $queryRaw: query([{ code: 'USD' }]),
      currency: { findUnique: query({ code: 'USD' }), delete: result() },
      subscription: { updateMany: result(3) },
      servicePackageTerm: { updateMany: result(2) },
    };
    const { audit, prisma } = harness(tx);
    const service = new CurrenciesService(prisma as never, audit as never);
    await expect(service.remove('jod', actor)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove('USD', actor)).resolves.toEqual({ code: 'USD', deleted: true });
    expect(tx.currency.delete).toHaveBeenCalledWith({ where: { code: 'USD' } });
    expect(tx.servicePackageTerm.updateMany).toHaveBeenCalledWith({ where: { currency: 'USD', active: true }, data: { active: false } });
    expect(tx.subscription.updateMany).toHaveBeenCalledWith({ where: { currencyDefinitionCode: 'USD' }, data: { currencyDefinitionCode: null } });
    expect(tx.subscription.updateMany.mock.invocationCallOrder[0]).toBeLessThan(tx.currency.delete.mock.invocationCallOrder[0]!);
  });

  it('deletes an unused currency and audits the normalized code', async () => {
    const tx = {
      $queryRaw: query([{ code: 'USD' }]),
      currency: { findUnique: query({ code: 'USD' }), delete: result() },
      subscription: { updateMany: result(0) },
      servicePackageTerm: { updateMany: result(0) },
    };
    const { audit, prisma } = harness(tx);
    const service = new CurrenciesService(prisma as never, audit as never);
    await expect(service.remove(' usd ', actor)).resolves.toEqual({ code: 'USD', deleted: true });
    expect(tx.currency.delete).toHaveBeenCalledWith({ where: { code: 'USD' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'currency.deleted' }), tx);
  });

  it('removes an email scoped to the customer and prevents legacy fallback to the deleted address', async () => {
    const tx = {
      $queryRaw: query([]),
      customerEmailAddress: {
        findFirst: jest.fn<() => Promise<{ id: string; email: string } | null>>()
          .mockResolvedValueOnce({ id: 'e', email: 'old@example.test' }).mockResolvedValueOnce(null),
        delete: result(),
      },
      customerContact: { updateMany: result() }, customer: { updateMany: result() },
    };
    const { audit, prisma } = harness(tx);
    const service = new CustomerChannelsService(prisma as never, audit as never, {} as never);
    await expect(service.removeEmail('c', 'e', actor)).resolves.toEqual({ id: 'e', deleted: true });
    expect(tx.customerEmailAddress.findFirst).toHaveBeenNthCalledWith(1, { where: { id: 'e', customerId: 'c' } });
    expect(tx.customerContact.updateMany).toHaveBeenCalledWith({ where: { customerId: 'c', email: 'old@example.test' }, data: { email: null } });
    expect(tx.customer.updateMany).toHaveBeenCalledWith({ where: { id: 'c' }, data: { primaryEmail: '' } });
    expect(tx.customer.updateMany).toHaveBeenCalledWith({ where: { id: 'c', secondaryEmail: 'old@example.test' }, data: { secondaryEmail: null } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'customer.email_address_deleted' }), tx);
  });

  it('removes the phone and only clears the corresponding scalar and legacy values', async () => {
    const tx = {
      $queryRaw: query([]),
      customerPhoneNumber: {
        findFirst: jest.fn<() => Promise<{ id: string; phoneNumber: string } | null>>()
          .mockResolvedValueOnce({ id: 'p', phoneNumber: '+962790000001' }).mockResolvedValueOnce(null),
        delete: result(),
      },
      customerContact: { updateMany: result() }, customer: { updateMany: result() },
    };
    const { audit, prisma } = harness(tx);
    const service = new CustomerChannelsService(prisma as never, audit as never, {} as never);
    await expect(service.removePhone('c', 'p', actor)).resolves.toEqual({ id: 'p', deleted: true });
    expect(tx.customer.updateMany).toHaveBeenCalledWith({ where: { id: 'c', phone: '+962790000001' }, data: { phone: null } });
    expect(tx.customerContact.updateMany).toHaveBeenCalledWith({ where: { customerId: 'c', phone: '+962790000001' }, data: { phone: null } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'customer.phone_number_deleted' }), tx);
  });

  it('deletes the selected combined contact independently of separately managed channels', async () => {
    const tx = { $queryRaw: query([{ id: 'owner' }]), customerContact: { findFirst: query({ id: 'c', customerId: 'owner' }), delete: result() } };
    const { audit, prisma } = harness(tx);
    const service = new CustomersService(prisma as never, audit as never, {} as never, {} as never);
    await expect(service.deleteContact('owner', 'c', actor)).resolves.toEqual({ id: 'c', deleted: true });
    expect(tx.customerContact.delete).toHaveBeenCalledWith({ where: { id: 'c' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'customer.contact_deleted' }), tx);
  });

  it('deletes an issuer with historical invoices and import rows while retaining allocated numbering history', async () => {
    const tx = {
      $queryRaw: query([]),
      billingEntity: { findUnique: query({ id: 'i', code: 'NS', customerCodePrefix: 'NS', name: 'Issuer', _count: { customers: 0 }, lastInvoiceCounter: 22n }), delete: result() },
      customer: { updateMany: result(3) }, invoice: { count: query(0), updateMany: result(2) }, mailConfiguration: { findMany: query([]) },
      joFotaraConnection: { findMany: query([{ id: 'j', displayName: 'Issuer connection' }]), delete: result() }, fawtaraSubmission: { count: query(0) }, legacyImportRow: { findMany: query([{ id: 'ready', batchId: 'batch' }]), updateMany: result(1) },
      legacyImportBatch: { updateMany: result(1) },
      customerCodeSequence: { findUnique: query({ lastValue: 10 }), deleteMany: result() },
      invoiceSequence: { findMany: query([{ year: 2026, lastValue: 22 }]), deleteMany: result() },
      invoiceBrandingProfile: { deleteMany: result() }, invoiceBrandingAsset: { updateMany: result(1) },
    };
    const { audit, prisma } = harness(tx);
    const service = new BillingEntitiesService(prisma as never, audit as never, {} as never);
    await expect(service.remove('i', actor)).resolves.toEqual({ id: 'i', deleted: true });
    expect(tx.billingEntity.delete).toHaveBeenCalledWith({ where: { id: 'i' } });
    expect(tx.joFotaraConnection.delete).toHaveBeenCalledWith({ where: { id: 'j' } });
    expect(tx.customer.updateMany).toHaveBeenCalledWith({ where: { billingEntityLiveId: 'i' }, data: { billingEntityLiveId: null, billingEntityNameSnapshot: 'Issuer' } });
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({ where: { billingEntityLiveId: 'i' }, data: { billingEntityLiveId: null, revision: { increment: 1 } } });
    expect(tx.legacyImportRow.updateMany).toHaveBeenCalledWith({ where: { billingEntityId: 'i' }, data: { billingEntityId: null } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'CustomerCodePrefix', subjectId: 'NS', metadata: expect.objectContaining({ lastValue: 10 }) as unknown }), tx);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'BillingEntityCode', subjectId: 'NS', metadata: expect.objectContaining({ invoiceCounter: '22', years: [{ year: 2026, lastValue: 22 }] }) as unknown }), tx);
  });

  it('preserves a JoFotara connection required for an uncertain external attempt', async () => {
    const tx = {
      $queryRaw: query([]), joFotaraConnection: { findFirst: query({ id: 'j' }), delete: result() },
      fawtaraSubmission: { count: query(1) }, invoice: { count: query(0) },
    };
    const { audit, prisma } = harness(tx);
    const service = new JoFotaraConnectionsService(prisma as never, {} as never, audit as never);
    await expect(service.remove('issuer', 'j', actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.joFotaraConnection.delete).not.toHaveBeenCalled();
  });

  it('deletes a JoFotara connection while preserving completed submission history and pinned invoice selections', async () => {
    const tx = {
      $queryRaw: query([]), joFotaraConnection: { findFirst: query({ id: 'j' }), delete: result() },
      fawtaraSubmission: { count: jest.fn<() => Promise<number>>().mockResolvedValueOnce(0).mockResolvedValueOnce(2) },
      invoice: { count: query(3) },
    };
    const { audit, prisma } = harness(tx);
    const service = new JoFotaraConnectionsService(prisma as never, {} as never, audit as never);
    await expect(service.remove('issuer', 'j', actor)).resolves.toEqual({ id: 'j', deleted: true });
    expect(tx.joFotaraConnection.delete).toHaveBeenCalledWith({ where: { id: 'j' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'jofotara.connection_deleted',
      metadata: { historicalSubmissions: 2, selectedInvoices: 3 } }), tx);
  });

  it('removes a mailbox with history, preserving scoped identities and cancelling safe queued sends', async () => {
    const tx = {
      $queryRaw: query([]), mailConfiguration: {
        findUnique: query({ id: 'm', billingEntityId: 'issuer', scopeKey: 'BILLING_ENTITY:issuer', label: 'Company mail',
          environment: 'PRODUCTION', lastSyncUidValidity: 7n, lastSyncUid: 100n, lastSyncedAt: new Date() }), delete: result(),
      },
      communicationOutbox: { updateMany: result(1) }, operatorReplyOutbox: { updateMany: result(1) },
      communicationThread: { updateMany: result(2) }, emailMessage: { updateMany: result(5) },
      mailEvidenceFolderCheckpoint: { updateMany: result(1) }, mailProviderEvidenceBinding: { updateMany: result(1) },
      mailDsnFollowUp: { updateMany: result(1) }, mailDsnReview: { count: query(1) },
      integrationHealthEvent: { deleteMany: result() },
    };
    const { audit, prisma } = harness(tx);
    const service = new MailSettingsService(prisma as never, {} as never, audit as never, {} as never, {} as never, {} as never, {} as never);
    await expect(service.remove('m', actor)).resolves.toEqual({ id: 'm', deleted: true });
    expect(tx.mailDsnReview.count).toHaveBeenCalledWith({ where: { mailConfigurationLiveId: 'm' } });
    expect(tx.mailDsnReview.count.mock.invocationCallOrder[0]!).toBeLessThan(tx.mailConfiguration.delete.mock.invocationCallOrder[0]!);
    expect(tx.mailConfiguration.delete).toHaveBeenCalledWith({ where: { id: 'm' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'settings.mail.deleted',
      metadata: expect.objectContaining({ detachedReviews: 1 }) as unknown }), tx);
    expect(tx.communicationThread.updateMany).toHaveBeenCalledWith({ where: { mailConfigurationLiveId: 'm' }, data: {
      mailConfigurationLiveId: null, mailConfigurationLabelSnapshot: 'Company mail', mailConfigurationEnvironmentSnapshot: 'PRODUCTION',
    } });
    expect(tx.emailMessage.updateMany).toHaveBeenCalledWith({ where: { mailConfigurationLiveId: 'm' }, data: { mailConfigurationLiveId: null } });
    expect(tx.mailProviderEvidenceBinding.updateMany).toHaveBeenCalledWith({ where: { mailConfigurationLiveId: 'm' }, data: { mailConfigurationLiveId: null, currentMailboxKey: null, observationEnabled: false } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ subjectType: 'MailIssuerScope', subjectId: 'issuer', eventKey: 'settings.mail.issuer_override_deleted' }), tx);
  });
});

// Read the original decorated function without extracting an unbound method.
function controllerHandler(prototype: object, name: string): object {
  const handler: unknown = Object.getOwnPropertyDescriptor(prototype, name)?.value;
  if (typeof handler !== 'function') throw new Error('Missing controller handler: ' + name);
  return handler;
}
