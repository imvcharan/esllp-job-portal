import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthenticatedUser } from './auth.types';
import { ROLES_KEY } from './roles.decorator';
import { UserRole } from '../users/user.entity';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  ADMIN_PERMISSIONS_KEY,
  AdminPermissionKey,
} from './admin-permissions';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiredRoles?.length) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    if (!request.user || !requiredRoles.includes(request.user.role)) return false;
    if (request.user.role === UserRole.SUPERADMIN) return true;
    const requiredPermissions =
      this.reflector.getAllAndOverride<AdminPermissionKey[]>(
        ADMIN_PERMISSIONS_KEY,
        [context.getHandler(), context.getClass()],
      );
    if (!requiredPermissions?.length) return true;
    if (![UserRole.STAFF, UserRole.ADMIN].includes(request.user.role))
      return false;
    const permissions = (await this.dataSource.query(
      `SELECT permission, enabled
       FROM admin_role_permissions
       WHERE role = $1 AND permission = ANY($2::varchar[])`,
      [request.user.role, requiredPermissions],
    )) as Array<{ permission: AdminPermissionKey; enabled: boolean }>;
    return requiredPermissions.every((requiredPermission) =>
      permissions.some(
        (permission) =>
          permission.permission === requiredPermission && permission.enabled,
      ),
    );
  }
}
