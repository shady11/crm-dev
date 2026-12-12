import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthUser } from '@/common/types/auth-user.type';

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
  },
);
