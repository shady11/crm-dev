import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { AuthUser } from '@/common/types/auth-user.type';
import type { ReadOnlyReason } from '@/modules/plans/trial';

const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * What a read-only company can still change: its own session and profile,
 * its notifications, its plan request, which is the way out, and what it
 * writes to support.
 */
const ALLOWED_PREFIXES = [
  '/auth/',
  '/notifications',
  '/plans/requests',
  '/support/',
];

/**
 * A company whose trial has ended, or whose plan is unpaid or canceled, is
 * read-only (see readOnlyReason in plans/trial.ts): everything stays visible,
 * nothing can be added, changed or removed. Its users' permissions are
 * already cut down to the view ones (SessionValidationService); this is the
 * backstop for a route that writes without a permission check of its own.
 */
@Injectable()
export class ReadOnlyCompanyInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const path = request.path.replace(/^\/api(?=\/)/, '');

    if (
      request.user?.company?.readOnly &&
      !READS.has(request.method) &&
      !ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))
    ) {
      throw companyReadOnly(request.user.company.readOnlyReason);
    }

    return next.handle();
  }
}

const READ_ONLY_MESSAGES: Record<ReadOnlyReason, string> = {
  TRIAL_ENDED:
    'Your trial has ended, so the CRM is read-only. Choose a plan to keep working.',
  PAST_DUE:
    "Your plan hasn't been paid for, so the CRM is read-only. Pay for it to keep working.",
  CANCELED:
    'Your plan was canceled, so the CRM is read-only. Choose a plan to keep working.',
};

export function companyReadOnly(reason?: ReadOnlyReason | null) {
  const why = reason ?? 'TRIAL_ENDED';
  return new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code: 'COMPANY_READ_ONLY',
    reason: why,
    message: READ_ONLY_MESSAGES[why],
  });
}
