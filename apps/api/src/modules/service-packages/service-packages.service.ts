import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { ActorType } from '../../generated/prisma/enums';
import type { CreateServicePackageDto, UpdateServicePackageDto } from './service-packages.dto';

const includePackage = {
  serviceType: { select: { id: true, code: true, name: true, active: true } },
  terms: { orderBy: { termMonths: 'asc' as const } },
  _count: { select: { subscriptions: true } },
} as const;

@Injectable()
export class ServicePackagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(serviceTypeId?: string, active?: boolean) {
    return this.prisma.servicePackage.findMany({
      where: { serviceTypeId, active },
      include: includePackage,
      orderBy: [{ serviceType: { name: 'asc' } }, { name: 'asc' }],
    });
  }

  async findOne(id: string) {
    const value = await this.prisma.servicePackage.findUnique({
      where: { id },
      include: includePackage,
    });
    if (!value) throw new NotFoundException('Service Package not found.');
    return value;
  }

  async create(input: CreateServicePackageDto, context: MutationContext) {
    await this.requireServiceType(input.serviceTypeId);
    this.validateTerms(input.terms);
    const { terms, ...data } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockActiveServiceType(tx, input.serviceTypeId);
        await this.lockTermCurrencies(tx, terms);
        const created = await tx.servicePackage.create({
          data: {
            ...data,
            specifications: data.specifications as Prisma.InputJsonValue | undefined,
            terms: { create: terms },
          },
          include: includePackage,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'service_package.created',
            subjectType: 'ServicePackage',
            subjectId: created.id,
            newState: created,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return created;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, input: UpdateServicePackageDto, context: MutationContext) {
    const oldState = await this.findOne(id);
    if (input.serviceTypeId) await this.requireServiceType(input.serviceTypeId);
    if (input.active && !input.serviceTypeId && !oldState.serviceTypeId) throw new BadRequestException('Select a service type before activating this package.');
    if (input.terms) this.validateTerms(input.terms);
    const { terms, serviceTypeId, ...data } = input;
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Retirement locks the service type before detaching packages. Activation
        // and reassignment must use the same lock order and current binding.
        const requestedType = serviceTypeId ?? (input.active === true ? oldState.serviceTypeId : null);
        if (serviceTypeId || input.active === true) {
          if (!requestedType) throw new BadRequestException('Select a service type before activating this package.');
          await this.lockActiveServiceType(tx, requestedType);
        }
        // Match subscription/import ordering: type, currencies, package, dependent rows.
        const available = terms ? await this.lockTermCurrencies(tx, terms, false) : new Set<string>();
        if (requestedType || terms) {
          await tx.$queryRaw`SELECT id FROM service_packages WHERE id = ${id} FOR UPDATE`;
        }
        if (requestedType) {
          const current = await tx.servicePackage.findUnique({
            where: { id }, select: { serviceTypeId: true },
          });
          if (!current) throw new NotFoundException('Service Package not found.');
          if (!serviceTypeId && current.serviceTypeId !== requestedType)
            throw new ConflictException('Package service type changed. Reload the package.');
        }
        let replacementTerms: Array<NonNullable<typeof terms>[number] & { active?: boolean }> | undefined;
        if (terms) {
          // Lock currencies before reading current term flags; currency retirement
          // uses the same order and disables its prices transactionally.
          const currentTerms = await tx.$queryRaw<Array<{ termMonths: number; currency: string; active: boolean | number; standardSupplierCost: Prisma.Decimal | null }>>`
            SELECT term_months AS termMonths, currency, active, standard_supplier_cost AS standardSupplierCost FROM service_package_terms
            WHERE service_package_id = ${id} FOR UPDATE`;
          const byKey = new Map(currentTerms.map(term => [this.termKey(term), term]));
          replacementTerms = terms.map(term => {
            const previous = byKey.get(this.termKey(term));
            // The editor exposes selling price, not supplier cost. Do not erase
            // the saved cost of a retained term simply because its price changed.
            const replacement = previous?.standardSupplierCost != null && term.standardSupplierCost === undefined
              ? { ...term, standardSupplierCost: previous.standardSupplierCost.toString() } : term;
            if (previous && !previous.active) return { ...replacement, active: false };
            if (!available.has(term.currency.toUpperCase()))
              throw new BadRequestException('Select an active currency for each new package term.');
            return replacement;
          });
          await tx.servicePackageTerm.deleteMany({ where: { servicePackageId: id } });
        }
        const updated = await tx.servicePackage.update({
          where: { id },
          data: {
            ...data,
            specifications: data.specifications as Prisma.InputJsonValue | undefined,
            serviceType: serviceTypeId ? { connect: { id: serviceTypeId } } : undefined,
            serviceTypeNameSnapshot: serviceTypeId ? null : undefined,
            terms: replacementTerms ? { create: replacementTerms } : undefined,
          },
          include: includePackage,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'service_package.updated',
            subjectType: 'ServicePackage',
            subjectId: updated.id,
            oldState,
            newState: updated,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return updated;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async remove(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM service_packages WHERE id = ${id} FOR UPDATE`;
        const record = await tx.servicePackage.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Package not found.');
        // Preserve existing subscription snapshots; fill missing package names before unlinking.
        await tx.subscription.updateMany({ where: { servicePackageId: id, packageNameSnapshot: null }, data: { packageNameSnapshot: record.name } });
        const subscriptions = await tx.subscription.updateMany({ where: { servicePackageId: id }, data: { servicePackageId: null } });
        const terms = await tx.servicePackageTerm.deleteMany({ where: { servicePackageId: id } });
        await tx.servicePackage.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'service_package.deleted',
          subjectType: 'ServicePackage', subjectId: id, oldState: record, newState: { deleted: true },
          metadata: { subscriptionsDetached: subscriptions.count, termsDeleted: terms.count },
          ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  private termKey(term: { termMonths: number; currency: string }): string {
    return `${term.termMonths}:${term.currency.toUpperCase()}`;
  }

  private async lockTermCurrencies(
    tx: Prisma.TransactionClient,
    terms: ReadonlyArray<{ currency: string }>,
    requireAll = true,
  ): Promise<Set<string>> {
    const codes = [...new Set(terms.map(term => term.currency.toUpperCase()))].sort();
    const available = new Set<string>();
    for (const code of codes) {
      const rows = await tx.$queryRaw<Array<{ code: string }>>`SELECT code FROM currencies WHERE code = ${code} AND active = TRUE FOR UPDATE`;
      if (rows.length === 1) available.add(code);
      else if (requireAll) throw new BadRequestException('Select an active currency for each new package term.');
    }
    return available;
  }

  private validateTerms(terms: ReadonlyArray<{ termMonths: number; currency: string }>): void {
    const keys = terms.map(term => this.termKey(term));
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Package terms must be unique by interval and currency.');
    }
  }

  private async lockActiveServiceType(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM service_types WHERE id = ${id} AND active = TRUE FOR UPDATE`;
    if (rows.length !== 1) throw new BadRequestException('An active Service Type is required.');
  }

  private async requireServiceType(id: string): Promise<void> {
    const value = await this.prisma.serviceType.findUnique({
      where: { id },
      select: { active: true },
    });
    if (!value?.active) throw new BadRequestException('An active Service Type is required.');
  }
}
