const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  AdminUsersService,
  AdminUserStatusFilter,
} = require("../dist/admin/admin-users.service.js");
const { UserRole } = require("../dist/users/user.entity.js");

test("admin user filters are applied by the database before pagination", async () => {
  const calls = [];
  const query = {
    select: (fields) => (calls.push(["select", fields]), query),
    orderBy: (...args) => (calls.push(["orderBy", ...args]), query),
    addOrderBy: (...args) => (calls.push(["addOrderBy", ...args]), query),
    skip: (value) => (calls.push(["skip", value]), query),
    take: (value) => (calls.push(["take", value]), query),
    andWhere: (...args) => (calls.push(["andWhere", ...args]), query),
    getManyAndCount: async () => [[], 0],
  };
  const service = Object.create(AdminUsersService.prototype);
  service.usersRepository = { createQueryBuilder: () => query };

  const result = await service.list(
    3,
    10,
    UserRole.CANDIDATE,
    "candidate@example.com",
    AdminUserStatusFilter.INACTIVE,
  );

  assert.deepEqual(result, { items: [], total: 0, page: 3, limit: 10 });
  assert.ok(calls.some(([method, value]) => method === "skip" && value === 20));
  assert.ok(calls.some(([method, value]) => method === "take" && value === 10));
  assert.ok(calls.some(([method, sql]) => method === "andWhere" && sql === "user.role = :role"));
  assert.ok(calls.some(([method, sql]) => method === "andWhere" && sql === "user.isActive = :isActive"));
  assert.ok(calls.some(([method, sql]) => method === "andWhere" && sql.includes("user.email ILIKE")));
});
