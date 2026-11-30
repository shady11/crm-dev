import {BadRequestException, ForbiddenException, NotFoundException} from "@nestjs/common";
import {AuthUser} from "@/common/types/auth-user.type";
import {PrismaService} from "@/database/prisma.service";
import {UsersService} from "./users.service";

// These tests are about the services' own rules; plan limits have their own spec.
const NO_PLAN_LIMITS = {assertCanAddProject: jest.fn(), assertCanAddUser: jest.fn()} as any;

/**
 * Guards the privilege boundary: a COMPANY_ADMIN administers their own company
 * and must never be able to reach a SUPER_ADMIN — not by creating one, not by
 * promoting into one, and not by acting on an existing one.
 *
 * These are pure authorisation checks, so Prisma is stubbed rather than run.
 */
describe("UsersService — role boundaries", () => {
    const admin: AuthUser = {
        id: "admin-1",
        email: "admin@crm.dev",
        name: "Company Admin",
        roleId: "role-company-admin",
        roleName: "Company Admin",
        companyId: "company-1",
        company: null,
        branchId: null,
        branch: null,
    };

    const superAdminRole = {id: "role-super-admin", name: "Super Admin", companyId: null, isBranchScoped: false, isPlatformRole: true};
    const salesManagerRole = {id: "role-sales-manager", name: "Sales Manager", companyId: null, isBranchScoped: true};

    const superAdminRow = {
        id: "super-1",
        roleId: superAdminRole.id,
        role: superAdminRole,
        isSuperAdmin: true,
        companyId: "company-1",
        email: "root@crm.dev",
        isActive: true,
        deletedAt: null,
    };

    const managerRow = {
        ...superAdminRow,
        id: "manager-1",
        roleId: salesManagerRole.id,
        role: salesManagerRole,
        isSuperAdmin: false,
    };

    /** `found` is what user.findFirst resolves to for the target lookup. */
    const build = (found: unknown = null) => {
        const roleById = new Map([
            [superAdminRole.id, superAdminRole],
            [salesManagerRole.id, salesManagerRole],
        ]);

        const prisma = {
            user: {
                findFirst: jest.fn().mockResolvedValue(found),
                findMany: jest.fn().mockResolvedValue([]),
                count: jest.fn().mockResolvedValue(0),
                create: jest.fn().mockResolvedValue({id: "new"}),
                update: jest.fn().mockResolvedValue({id: "updated"}),
            },
            role: {
                findUnique: jest.fn().mockImplementation(({where}: any) =>
                    Promise.resolve(roleById.get(where.id) ?? null),
                ),
                findUniqueOrThrow: jest.fn().mockImplementation(({where}: any) => {
                    const role = roleById.get(where.id);
                    if (!role) throw new Error("not found");
                    return Promise.resolve(role);
                }),
            },
            branch: {
                findFirst: jest.fn().mockResolvedValue({id: "branch-1", companyId: "company-1", deactivatedAt: null}),
            },
            activity: {
                create: jest.fn().mockResolvedValue({id: "activity-1"}),
            },
        };
        return {service: new UsersService(prisma as unknown as PrismaService, {get: jest.fn()} as any, NO_PLAN_LIMITS), prisma};
    };

    describe("create", () => {
        it("refuses to mint a SUPER_ADMIN", async () => {
            const {service, prisma} = build();

            await expect(
                service.create(admin, {
                    fullName: "Root",
                    email: "root@crm.dev",
                    password: "secret123",
                    roleId: superAdminRole.id,
                }),
            ).rejects.toThrow(ForbiddenException);

            expect(prisma.user.create).not.toHaveBeenCalled();
        });

        it("allows the roles a company admin does manage", async () => {
            const {service, prisma} = build();

            await service.create(admin, {
                fullName: "Aigul",
                email: "aigul@crm.dev",
                password: "secret123",
                roleId: salesManagerRole.id,
                branchId: "branch-1",
            });

            expect(prisma.user.create).toHaveBeenCalled();
        });
    });

    describe("update", () => {
        it("refuses to promote an existing user to SUPER_ADMIN", async () => {
            const {service, prisma} = build(managerRow);

            await expect(
                service.update(admin, managerRow.id, {roleId: superAdminRole.id}),
            ).rejects.toThrow(ForbiddenException);

            expect(prisma.user.update).not.toHaveBeenCalled();
        });

        it("hides an existing SUPER_ADMIN behind a 404 rather than a 403", async () => {
            // 403 would confirm the account exists; a company admin should not
            // be able to discover one by probing ids.
            const {service} = build(superAdminRow);

            await expect(
                service.update(admin, superAdminRow.id, {fullName: "Renamed"}),
            ).rejects.toThrow(NotFoundException);
        });
    });

    describe("acting on a target", () => {
        it.each([
            ["updatePassword", (s: UsersService) => s.updatePassword(admin, superAdminRow.id, {password: "newsecret"})],
            ["revokeSessions", (s: UsersService) => s.revokeSessions(admin, superAdminRow.id)],
            ["remove", (s: UsersService) => s.remove(admin, superAdminRow.id)],
        ])("%s cannot touch a SUPER_ADMIN", async (_name, call) => {
            const {service, prisma} = build(superAdminRow);

            await expect(call(service)).rejects.toThrow(NotFoundException);
            expect(prisma.user.update).not.toHaveBeenCalled();
        });

        it("excludes already soft-deleted users from the lookup", async () => {
            const {service, prisma} = build(managerRow);

            await service.revokeSessions(admin, managerRow.id);

            expect(prisma.user.findFirst).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({deletedAt: null}),
                }),
            );
        });
    });

    describe("findSalesTeam", () => {
        it("lists active users whose role can work deals, company-wide for an unscoped actor", async () => {
            const {service, prisma} = build();

            await service.findSalesTeam(admin);

            const args = prisma.user.findMany.mock.calls[0][0];
            expect(args.where).toMatchObject({
                companyId: "company-1",
                isActive: true,
                deletedAt: null,
                isSuperAdmin: false,
                role: {permissions: {some: {permission: {key: "deals.manage"}}}},
            });
            expect(args.where.branchId).toBeUndefined();
            expect(args.select).toEqual({id: true, fullName: true, branchId: true});
        });

        it("limits a branch-scoped actor to their own branch", async () => {
            const {service, prisma} = build();

            await service.findSalesTeam({...admin, isBranchScoped: true, branchId: "branch-1"});

            expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe("branch-1");
        });
    });

    describe("findAll", () => {
        it("scopes the query to non-SUPER_ADMIN users and excludes deleted users", async () => {
            const {service, prisma} = build();

            await service.findAll(admin, {});

            const where = prisma.user.findMany.mock.calls[0][0].where;
            expect(where.deletedAt).toBeNull();
            expect(where.isSuperAdmin).toBe(false);
        });

        it("pins a branch-scoped actor (Sales Head) to their own branch, ignoring any branchId they pass", async () => {
            const {service, prisma} = build();

            await service.findAll({...admin, isBranchScoped: true, branchId: "branch-1"}, {branchId: "branch-2"});

            expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe("branch-1");
        });

        it("lets a company-wide actor narrow to one branch", async () => {
            const {service, prisma} = build();

            await service.findAll(admin, {branchId: "branch-2"});

            expect(prisma.user.findMany.mock.calls[0][0].where.branchId).toBe("branch-2");
        });
    });

    describe("findOne", () => {
        it("hides another branch's user from a branch-scoped actor", async () => {
            const {service} = build({...managerRow, branchId: "branch-2"});

            await expect(service.findOne({...admin, isBranchScoped: true, branchId: "branch-1"}, "manager-1"))
                .rejects.toThrow(NotFoundException);
        });

        it("shows a same-branch user to a branch-scoped actor", async () => {
            const {service} = build({...managerRow, branchId: "branch-1"});

            await expect(service.findOne({...admin, isBranchScoped: true, branchId: "branch-1"}, "manager-1"))
                .resolves.toMatchObject({id: "manager-1"});
        });
    });
});

describe("UsersService — handing work over when a user leaves or moves (CA-B1, CA-8)", () => {
    const admin: AuthUser = {
        id: "admin-1",
        email: "admin@crm.dev",
        name: "Company Admin",
        roleId: "role-company-admin",
        roleName: "Company Admin",
        companyId: "company-1",
        company: null,
        branchId: null,
        branch: null,
    };

    const departingManager = {
        id: "manager-1",
        roleId: "role-sales-manager",
        role: {isBranchScoped: true},
        fullName: "Aidana Rysbekov",
        isSuperAdmin: false,
        companyId: "company-1",
        branchId: "branch-1",
        email: "leaving@crm.dev",
        isActive: true,
        deletedAt: null,
    };

    const replacementManager = {...departingManager, id: "manager-2", fullName: "Cholpon Isaev", email: "staying@crm.dev"};

    /** findFirst is called once per lookup; responses are returned in call order. */
    const build = (findFirstResponses: unknown[]) => {
        const findFirst = jest.fn();
        findFirstResponses.forEach((response) => findFirst.mockResolvedValueOnce(response));

        const prisma = {
            user: {findFirst, update: jest.fn().mockResolvedValue({id: "updated"})},
            lead: {count: jest.fn().mockResolvedValue(2)},
            deal: {count: jest.fn().mockResolvedValue(1)},
            task: {count: jest.fn().mockResolvedValue(4)},
            branch: {findFirst: jest.fn().mockResolvedValue({id: "branch-2", companyId: "company-1", deactivatedAt: null})},
            activity: {create: jest.fn().mockResolvedValue({id: "activity-1"})},
        };
        const handover = {handOver: jest.fn().mockResolvedValue({leads: 2, deals: 1, tasks: 4})};
        const moduleRef = {get: jest.fn().mockReturnValue(handover)};

        return {service: new UsersService(prisma as unknown as PrismaService, moduleRef as any, NO_PLAN_LIMITS), prisma, handover};
    };

    it("reports the open leads, active deals and open tasks that would move", async () => {
        const {service, prisma} = build([departingManager]);

        await expect(service.getDeactivationImpact(admin, departingManager.id)).resolves.toEqual({openLeads: 2, activeDeals: 1, openTasks: 4});
        expect(prisma.task.count.mock.calls[0][0].where).toEqual(expect.objectContaining({
            assignedToId: departingManager.id, deletedAt: null, status: {in: ["TODO", "IN_PROGRESS"]},
        }));
    });

    it("hands everything to the replacement through the SH-5 handover, then deactivates", async () => {
        const {service, prisma, handover} = build([departingManager, replacementManager]);

        const result = await service.remove(admin, departingManager.id, {reassignToId: replacementManager.id});

        expect(handover.handOver).toHaveBeenCalledWith(admin, departingManager.id, replacementManager.id);
        expect(handover.handOver.mock.invocationCallOrder[0]).toBeLessThan(prisma.user.update.mock.invocationCallOrder[0]);
        expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
            where: {id: departingManager.id}, data: expect.objectContaining({isActive: false, deletedAt: expect.any(Date)}),
        }));
        expect(result).toEqual({success: true, handedOver: {leads: 2, deals: 1, tasks: 4}});
        expect(prisma.activity.create.mock.calls[0][0].data.metadata).toEqual({
            reassignToId: replacementManager.id, handedOver: {leads: 2, deals: 1, tasks: 4},
        });
    });

    it("leaves the user active when the handover fails", async () => {
        const {service, prisma, handover} = build([departingManager, replacementManager]);
        handover.handOver.mockRejectedValue(new BadRequestException("not assignable"));

        await expect(service.remove(admin, departingManager.id, {reassignToId: replacementManager.id})).rejects.toThrow(BadRequestException);
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("still allows deactivating without a replacement; records keep their old manager", async () => {
        const {service, prisma, handover} = build([departingManager]);

        await service.remove(admin, departingManager.id);

        expect(handover.handOver).not.toHaveBeenCalled();
        expect(prisma.user.update).toHaveBeenCalled();
    });

    it("refuses to reassign to the user being deactivated", async () => {
        const {service, prisma, handover} = build([departingManager]);

        await expect(
            service.remove(admin, departingManager.id, {reassignToId: departingManager.id}),
        ).rejects.toThrow(BadRequestException);
        expect(handover.handOver).not.toHaveBeenCalled();
        expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it("refuses to reassign to an inactive replacement", async () => {
        const {service, handover} = build([departingManager, {...replacementManager, isActive: false}]);

        await expect(
            service.remove(admin, departingManager.id, {reassignToId: replacementManager.id}),
        ).rejects.toThrow(BadRequestException);
        expect(handover.handOver).not.toHaveBeenCalled();
    });

    it("hands the work over before moving someone to another branch", async () => {
        const {service, prisma, handover} = build([departingManager, replacementManager]);

        await service.transferBranch(admin, departingManager.id, {branchId: "branch-2", reassignToId: replacementManager.id});

        expect(handover.handOver).toHaveBeenCalledWith(admin, departingManager.id, replacementManager.id);
        expect(handover.handOver.mock.invocationCallOrder[0]).toBeLessThan(prisma.user.update.mock.invocationCallOrder[0]);
        expect(prisma.user.update).toHaveBeenCalledWith({where: {id: departingManager.id}, data: {branchId: "branch-2"}});
    });
});
