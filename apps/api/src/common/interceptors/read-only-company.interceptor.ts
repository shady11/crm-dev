import {CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor} from "@nestjs/common";
import type {Request} from "express";
import {Observable} from "rxjs";
import {AuthUser} from "@/common/types/auth-user.type";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * What a read-only company can still change: its own session and profile,
 * its notifications, and its plan request, which is the way out.
 */
const ALLOWED_PREFIXES = ["/auth/", "/notifications", "/plans/requests"];

/**
 * A company whose trial has ended is read-only: everything stays visible,
 * nothing can be added, changed or removed. Its users' permissions are
 * already cut down to the view ones (SessionValidationService); this is the
 * backstop for a route that writes without a permission check of its own.
 */
@Injectable()
export class ReadOnlyCompanyInterceptor implements NestInterceptor {
    intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
        const request = context.switchToHttp().getRequest<Request & {user?: AuthUser}>();
        const path = request.path.replace(/^\/api(?=\/)/, "");

        if (
            request.user?.company?.readOnly &&
            !READS.has(request.method) &&
            !ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))
        ) {
            throw companyReadOnly();
        }

        return next.handle();
    }
}

export function companyReadOnly() {
    return new ForbiddenException({
        statusCode: 403,
        error: "Forbidden",
        code: "COMPANY_READ_ONLY",
        message: "Your trial has ended, so the CRM is read-only. Choose a plan to keep working.",
    });
}
