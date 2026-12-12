import {BadRequestException, UnauthorizedException} from "@nestjs/common";
import {JwtService} from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import {AuthUser} from "@/common/types/auth-user.type";
import {PrismaService} from "@/database/prisma.service";
import {UsersService} from "@/modules/users/users.service";
import {TotpService} from "@/modules/auth/totp.service";
import {AuditLogService} from "@/modules/audit-log/audit-log.service";
import {AuthService} from "./auth.service";

describe("AuthService.changeOwnPassword", () => {
    const CURRENT = "current-password";
    const caller: AuthUser = {
        id: "user-1",
        email: "manager@crm.dev",
        name: "Aigul",
        roleId: "role-sales-manager",
        roleName: "Sales Manager",
        companyId: "company-1",
        company: null,
        branchId: null,
        branch: null,
    };

    let passwordHash: string;

    beforeAll(async () => {
        passwordHash = await bcrypt.hash(CURRENT, 10);
    });

    const build = (overrides: Record<string, unknown> = {}) => {
        const record = {
            id: caller.id,
            email: caller.email,
            fullName: caller.name,
            roleId: caller.roleId,
            role: {name: caller.roleName, isBranchScoped: true},
            isSuperAdmin: false,
            companyId: caller.companyId,
            isActive: true,
            passwordHash,
            ...overrides,
        };

        const update = jest.fn().mockResolvedValue(record);
        const prisma = {
            user: {update},
            activity: {create: jest.fn().mockResolvedValue({id: "activity-1"})},
        } as unknown as PrismaService;
        const users = {findByEmail: jest.fn().mockResolvedValue(record)} as unknown as UsersService;
        const jwt = {signAsync: jest.fn().mockResolvedValue("new.jwt.token")} as unknown as JwtService;

        const totp = new TotpService();
        const auditLog = {record: jest.fn().mockResolvedValue(undefined)} as unknown as AuditLogService;

        return {service: new AuthService(users, jwt, prisma, totp, auditLog), update, jwt};
    };

    it("rejects a wrong current password without writing anything", async () => {
        const {service, update} = build();

        await expect(
            service.changeOwnPassword(caller, {currentPassword: "wrong", newPassword: "a-new-password"}),
        ).rejects.toThrow(UnauthorizedException);

        expect(update).not.toHaveBeenCalled();
    });

    it("rejects reusing the current password", async () => {
        const {service, update} = build();

        await expect(
            service.changeOwnPassword(caller, {currentPassword: CURRENT, newPassword: CURRENT}),
        ).rejects.toThrow(BadRequestException);

        expect(update).not.toHaveBeenCalled();
    });

    it("rejects a deactivated account even with the right password", async () => {
        const {service} = build({isActive: false});

        await expect(
            service.changeOwnPassword(caller, {currentPassword: CURRENT, newPassword: "a-new-password"}),
        ).rejects.toThrow(UnauthorizedException);
    });

    it("stores a real hash of the new password, never the plaintext", async () => {
        const {service, update} = build();

        await service.changeOwnPassword(caller, {currentPassword: CURRENT, newPassword: "a-new-password"});

        const written = update.mock.calls[0][0].data.passwordHash;
        expect(written).not.toBe("a-new-password");
        await expect(bcrypt.compare("a-new-password", written)).resolves.toBe(true);
    });

    it("clears the 'must change password' flag (SA-6)", async () => {
        const {service, update} = build();

        await service.changeOwnPassword(caller, {currentPassword: CURRENT, newPassword: "a-new-password"});

        expect(update.mock.calls[0][0].data.mustChangePassword).toBe(false);
    });

    it("invalidates every existing session", async () => {
        const {service, update} = build();

        await service.changeOwnPassword(caller, {currentPassword: CURRENT, newPassword: "a-new-password"});

        expect(update.mock.calls[0][0].data.sessionsValidFrom).toBeInstanceOf(Date);
    });

    it("returns a fresh token so the caller is not logged out by their own change", async () => {
        // Without this the sessionsValidFrom bump above would invalidate the
        // token the caller is holding, and changing your password would sign
        // you out — which teaches people to avoid doing it.
        const {service, jwt} = build();

        const result = await service.changeOwnPassword(caller, {
            currentPassword: CURRENT,
            newPassword: "a-new-password",
        });

        expect(result.accessToken).toBe("new.jwt.token");
        expect(jwt.signAsync).toHaveBeenCalledWith(
            expect.objectContaining({id: caller.id, roleId: caller.roleId, companyId: caller.companyId}),
        );
    });
});

describe("AuthService.refreshToken", () => {
    const user: AuthUser = {
        id: "user-1",
        email: "manager@crm.dev",
        name: "Aigul",
        roleId: "role-sales-manager",
        roleName: "Sales Manager",
        isBranchScoped: true,
        companyId: "company-1",
        company: {id: "company-1", name: "Acme", currency: null, locale: null, timezone: null},
        branchId: "branch-1",
        branch: {id: "branch-1", name: "HQ", city: null},
        permissions: ["deals.view"],
        authTime: 1_700_000_000,
    };

    const build = () => {
        const jwt = {signAsync: jest.fn().mockResolvedValue("refreshed.jwt")} as unknown as JwtService;
        const service = new AuthService({} as UsersService, jwt, {} as PrismaService, new TotpService(), {} as AuditLogService);
        return {service, jwt};
    };

    it("signs a new token that keeps the original sign-in time", async () => {
        const {service, jwt} = build();

        await expect(service.refreshToken(user)).resolves.toEqual({accessToken: "refreshed.jwt"});

        expect(jwt.signAsync).toHaveBeenCalledWith({
            id: "user-1",
            email: "manager@crm.dev",
            name: "Aigul",
            roleId: "role-sales-manager",
            roleName: "Sales Manager",
            isSuperAdmin: undefined,
            isBranchScoped: true,
            companyId: "company-1",
            branchId: "branch-1",
            authTime: 1_700_000_000,
        });
    });

    it("never signs request-only data such as permissions or company settings into the token", async () => {
        const {service, jwt} = build();
        await service.refreshToken(user);

        const [signed] = (jwt.signAsync as jest.Mock).mock.calls[0] as [Record<string, unknown>];
        expect(signed).not.toHaveProperty("permissions");
        expect(signed).not.toHaveProperty("company");
        expect(signed).not.toHaveProperty("branch");
    });

    it("refuses to refresh an impersonation", async () => {
        const {service, jwt} = build();
        const impersonating: AuthUser = {
            ...user,
            impersonation: {
                sessionId: "s-1",
                superAdminId: "sa-1",
                superAdminEmail: "sa@crm.dev",
                superAdminName: "SA",
                expiresAt: new Date().toISOString(),
            },
        };

        await expect(service.refreshToken(impersonating)).rejects.toThrow(BadRequestException);
        expect(jwt.signAsync).not.toHaveBeenCalled();
    });
});
