const assert = require("node:assert/strict");
const { test } = require("node:test");
const { RolesGuard } = require("../dist/auth/roles.guard.js");
const { UserRole } = require("../dist/users/user.entity.js");
const { ROLES_KEY } = require("../dist/auth/roles.decorator.js");
const {
  ADMIN_PERMISSIONS_KEY,
} = require("../dist/auth/admin-permissions.js");

function context(user) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  };
}

function guardFor(user, permissions) {
  const reflector = {
    getAllAndOverride: (key) =>
      key === ROLES_KEY
        ? [UserRole.STAFF, UserRole.ADMIN, UserRole.SUPERADMIN]
        : key === ADMIN_PERMISSIONS_KEY
          ? ["billing"]
          : undefined,
  };
  const queries = [];
  const dataSource = {
    query: async (...args) => {
      queries.push(args);
      return permissions;
    },
  };
  return { guard: new RolesGuard(reflector, dataSource), queries };
}

test("configured role permission controls protected admin areas", async () => {
  const enabled = guardFor(
    { id: 8, role: UserRole.ADMIN },
    [{ permission: "billing", enabled: true }],
  );
  assert.equal(await enabled.guard.canActivate(context({ id: 8, role: UserRole.ADMIN })), true);
  assert.equal(enabled.queries.length, 1);

  const disabled = guardFor(
    { id: 8, role: UserRole.STAFF },
    [{ permission: "billing", enabled: false }],
  );
  assert.equal(await disabled.guard.canActivate(context({ id: 8, role: UserRole.STAFF })), false);
});

test("superadmins bypass the configurable matrix while other unlisted roles are denied", async () => {
  const superadmin = guardFor({ id: 1, role: UserRole.SUPERADMIN }, []);
  assert.equal(
    await superadmin.guard.canActivate(
      context({ id: 1, role: UserRole.SUPERADMIN }),
    ),
    true,
  );
  assert.equal(superadmin.queries.length, 0);

  const candidate = guardFor({ id: 4, role: UserRole.CANDIDATE }, []);
  assert.equal(
    await candidate.guard.canActivate(
      context({ id: 4, role: UserRole.CANDIDATE }),
    ),
    false,
  );
});
