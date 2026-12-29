import { ForbiddenException } from '@nestjs/common';
import { of } from 'rxjs';
import { ReadOnlyCompanyInterceptor } from './read-only-company.interceptor';

describe('ReadOnlyCompanyInterceptor', () => {
  const interceptor = new ReadOnlyCompanyInterceptor();
  const run = (request: Record<string, unknown>) =>
    interceptor.intercept(
      { switchToHttp: () => ({ getRequest: () => request }) } as never,
      { handle: () => of('ok') },
    );

  const locked = { id: 'u1', company: { id: 'c1', readOnly: true } };

  it('lets a read-only company look at everything', () => {
    expect(() =>
      run({ user: locked, method: 'GET', path: '/api/leads' }),
    ).not.toThrow();
    expect(() =>
      run({ user: locked, method: 'GET', path: '/api/payments/export' }),
    ).not.toThrow();
  });

  it('refuses anything that adds, changes or removes', () => {
    for (const [method, path] of [
      ['POST', '/api/leads'],
      ['PATCH', '/api/deals/d1'],
      ['PUT', '/api/document-templates/t1'],
      ['DELETE', '/api/tasks/t1'],
    ]) {
      expect(() => run({ user: locked, method, path })).toThrow(
        ForbiddenException,
      );
    }
  });

  it('says why, with a code the web app acts on', () => {
    try {
      run({ user: locked, method: 'POST', path: '/api/leads' });
      fail('should have thrown');
    } catch (error) {
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: 'COMPANY_READ_ONLY',
      });
    }
  });

  it('still lets them sign out, read notifications and ask for a plan', () => {
    expect(() =>
      run({ user: locked, method: 'POST', path: '/api/auth/logout' }),
    ).not.toThrow();
    expect(() =>
      run({ user: locked, method: 'PATCH', path: '/api/auth/me/password' }),
    ).not.toThrow();
    expect(() =>
      run({
        user: locked,
        method: 'POST',
        path: '/api/notifications/read-all',
      }),
    ).not.toThrow();
    expect(() =>
      run({ user: locked, method: 'POST', path: '/api/plans/requests' }),
    ).not.toThrow();
    expect(() =>
      run({ user: locked, method: 'DELETE', path: '/api/plans/requests/me' }),
    ).not.toThrow();
    expect(() =>
      run({ user: locked, method: 'POST', path: '/api/support/requests' }),
    ).not.toThrow();
  });

  it("does nothing for a company that isn't read-only, or for the operator", () => {
    expect(() =>
      run({
        user: { id: 'u2', company: { id: 'c1', readOnly: false } },
        method: 'POST',
        path: '/api/leads',
      }),
    ).not.toThrow();
    expect(() =>
      run({
        user: { id: 'op', company: null, isSuperAdmin: true },
        method: 'POST',
        path: '/api/plans',
      }),
    ).not.toThrow();
    expect(() =>
      run({ method: 'POST', path: '/api/auth/login' }),
    ).not.toThrow();
  });
});
