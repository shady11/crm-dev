/**
 * Fixtures for the e2e suite. Run by ./global-setup.ts against a freshly
 * migrated, empty database (never by hand against anything else — see
 * ./test-database.ts). Uses Prisma directly rather than the API so a broken
 * endpoint fails its own test instead of the whole run.
 */
import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  ProjectStatus,
  UnitStatus,
  UnitType,
} from '@/generated/prisma/client';
import { RbacService } from '@/modules/rbac/rbac.service';
import { DEFAULT_ROLES } from '@/modules/rbac/default-role-permissions';
import {
  ALPHA,
  BETA,
  COMPANY_TIME_ZONE,
  PASSWORD,
  alphaUnit,
} from './fixtures';
import { e2eDatabaseUrl } from './test-database';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: e2eDatabaseUrl() }),
});

type Tenant = {
  companyId: string;
  branchId: string;
  projectId: string;
  blockId: string;
  entranceId: string;
  floorId: string;
};

async function seedRoles() {
  const rbac = new RbacService(prisma as never, undefined);
  await rbac.syncCatalog();
  await rbac.seedDefaultRolesIfMissing();

  // The init migrations create the system Role rows without permissions, so
  // seedDefaultRolesIfMissing() skips them. Same backfill as prisma/seed.ts.
  for (const role of DEFAULT_ROLES) {
    if (role.permissionKeys.length === 0) continue;
    const row = await prisma.role.findFirstOrThrow({
      where: { companyId: null, name: role.name },
    });
    const permissions = await prisma.permission.findMany({
      where: { key: { in: role.permissionKeys } },
      select: { id: true },
    });
    await prisma.rolePermission.createMany({
      data: permissions.map((p) => ({ roleId: row.id, permissionId: p.id })),
      skipDuplicates: true,
    });
  }

  const byName = async (name: string) =>
    (
      await prisma.role.findFirstOrThrow({
        where: { companyId: null, name },
      })
    ).id;

  return {
    admin: await byName('Company Admin'),
    manager: await byName('Sales Manager'),
    finance: await byName('Finance'),
    head: await byName('Sales Head'),
  };
}

async function seedInventory(
  t: Tenant,
  name: string,
  units: { id: string; number: string; price: number }[],
) {
  await prisma.branch.create({
    data: { id: t.branchId, companyId: t.companyId, name: `${name} HQ` },
  });
  await prisma.project.create({
    data: {
      id: t.projectId,
      companyId: t.companyId,
      name: `${name} Residence`,
      status: ProjectStatus.ACTIVE,
    },
  });
  await prisma.block.create({
    data: { id: t.blockId, projectId: t.projectId, name: 'A', order: 1 },
  });
  await prisma.entrance.create({
    data: {
      id: t.entranceId,
      projectId: t.projectId,
      blockId: t.blockId,
      name: '1',
      order: 1,
    },
  });
  await prisma.floor.create({
    data: {
      id: t.floorId,
      projectId: t.projectId,
      blockId: t.blockId,
      entranceId: t.entranceId,
      number: 1,
      order: 1,
    },
  });
  for (const unit of units) {
    await prisma.unit.create({
      data: {
        id: unit.id,
        number: unit.number,
        type: UnitType.APARTMENT,
        status: UnitStatus.AVAILABLE,
        rooms: 2,
        area: 50,
        price: unit.price,
        projectId: t.projectId,
        blockId: t.blockId,
        entranceId: t.entranceId,
        floorId: t.floorId,
      },
    });
  }
}

async function main() {
  const roles = await seedRoles();
  const passwordHash = await bcrypt.hash(PASSWORD, 4);

  // --- Alpha: no subscription, so every plan feature is open. ---
  await prisma.company.create({
    data: {
      id: ALPHA.companyId,
      name: 'Alpha Development',
      currency: 'KGS',
      locale: 'ru-RU',
      timezone: COMPANY_TIME_ZONE,
    },
  });
  await seedInventory(
    ALPHA,
    'Alpha',
    Array.from({ length: 18 }, (_, i) => ({
      id: alphaUnit(i + 1),
      number: String(101 + i),
      price: ALPHA.unitPrice,
    })),
  );

  const alphaUsers = [
    { ...ALPHA.users.admin, roleId: roles.admin, branchId: null },
    { ...ALPHA.users.manager, roleId: roles.manager, branchId: ALPHA.branchId },
    { ...ALPHA.users.finance, roleId: roles.finance, branchId: null },
    { ...ALPHA.users.rotating, roleId: roles.admin, branchId: null },
    { ...ALPHA.users.head, roleId: roles.head, branchId: ALPHA.branchId },
  ];
  for (const u of alphaUsers) {
    await prisma.user.create({
      data: {
        id: u.id,
        email: u.email,
        fullName: u.email.split('@')[0],
        passwordHash,
        roleId: u.roleId,
        companyId: ALPHA.companyId,
        branchId: u.branchId,
      },
    });
  }

  await prisma.client.create({
    data: {
      id: ALPHA.clients.complete.id,
      fullName: ALPHA.clients.complete.fullName,
      phone: '+996700100001',
      passport: 'ID1234567',
      pin: '21234567890123',
      companyId: ALPHA.companyId,
      branchId: ALPHA.branchId,
    },
  });
  await prisma.client.create({
    data: {
      id: ALPHA.clients.incomplete.id,
      fullName: ALPHA.clients.incomplete.fullName,
      phone: '+996700100002',
      companyId: ALPHA.companyId,
      branchId: ALPHA.branchId,
    },
  });

  // --- Beta: on a plan without excel_export. ---
  await prisma.company.create({
    data: {
      id: BETA.companyId,
      name: 'Beta Construction',
      currency: 'USD',
      locale: 'en-US',
      timezone: COMPANY_TIME_ZONE,
    },
  });
  await prisma.plan.create({
    data: {
      id: BETA.planId,
      name: 'E2E Basic',
      priceMonthly: 10,
      priceYearly: 100,
      features: [],
    },
  });
  await prisma.subscription.create({
    data: { companyId: BETA.companyId, planId: BETA.planId },
  });
  await seedInventory(BETA, 'Beta', [
    { id: BETA.unitId, number: '201', price: BETA.unitPrice },
  ]);
  await prisma.user.create({
    data: {
      id: BETA.users.admin.id,
      email: BETA.users.admin.email,
      fullName: 'beta admin',
      passwordHash,
      roleId: roles.admin,
      companyId: BETA.companyId,
    },
  });
  await prisma.client.create({
    data: {
      id: BETA.clients.complete.id,
      fullName: BETA.clients.complete.fullName,
      phone: '+996700200001',
      passport: 'ID7654321',
      pin: '21234567890999',
      companyId: BETA.companyId,
      branchId: BETA.branchId,
    },
  });

  console.log('e2e fixtures seeded');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
