import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { throwMappedPrismaError } from '../../common/prisma-errors';
import { PrismaService } from '../../database/prisma.service';
import { ActorType } from '../../generated/prisma/enums';
import type { CreateServiceTypeDto, UpdateServiceTypeDto } from './service-types.dto';

const includeCounts = { _count: { select: { subscriptions: true } } } as const;

@Injectable()
export class ServiceTypesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list() {
    return this.prisma.serviceType.findMany({ include: includeCounts, orderBy: { name: 'asc' } });
  }

  async findOne(id: string) {
    const serviceType = await this.prisma.serviceType.findUnique({
      where: { id },
      include: includeCounts,
    });
    if (!serviceType) throw new NotFoundException('Service Type not found.');
    return serviceType;
  }

  async create(input: CreateServiceTypeDto, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const serviceType = await tx.serviceType.create({ data: input, include: includeCounts });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'service_type.created',
            subjectType: 'ServiceType',
            subjectId: serviceType.id,
            newState: serviceType,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return serviceType;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async update(id: string, input: UpdateServiceTypeDto, context: MutationContext) {
    const oldState = await this.findOne(id);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const serviceType = await tx.serviceType.update({
          where: { id },
          data: input,
          include: includeCounts,
        });
        await this.audit.record(
          {
            actorType: ActorType.USER,
            actorId: context.actorId,
            eventKey: 'service_type.updated',
            subjectType: 'ServiceType',
            subjectId: serviceType.id,
            oldState,
            newState: serviceType,
            ipAddress: context.ipAddress,
          },
          tx,
        );
        return serviceType;
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }

  async remove(id: string, context: MutationContext) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM service_types WHERE id = ${id} FOR UPDATE`;
        const record = await tx.serviceType.findUnique({ where: { id } });
        if (!record) throw new NotFoundException('Service type not found.');
        // Retain subscription contracts and package catalog history. Detached packages
        // are unavailable for new selection until an ADMIN explicitly assigns a type.
        // Lock dependent packages before subscriptions, matching package retirement
        // and subscription catalog writes; no external action is performed.
        const packages = await tx.servicePackage.updateMany({ where: { serviceTypeId: id },
          data: { serviceTypeId: null, serviceTypeNameSnapshot: record.name, active: false } });
        const subscriptions = await tx.subscription.updateMany({ where: { serviceTypeId: id },
          data: { serviceTypeId: null, serviceTypeNameSnapshot: record.name } });
        await tx.serviceType.delete({ where: { id } });
        await this.audit.record({
          actorType: ActorType.USER, actorId: context.actorId, eventKey: 'service_type.deleted',
          subjectType: 'ServiceType', subjectId: id, oldState: record, newState: { deleted: true },
          metadata: { subscriptionsDetached: subscriptions.count, packagesDisabled: packages.count },
          ipAddress: context.ipAddress,
        }, tx);
        return { id, deleted: true };
      });
    } catch (error) {
      throwMappedPrismaError(error);
    }
  }
}
