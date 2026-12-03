# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Core Data Invariants
1. **No Anonymous Access to Organizational Data**: Only `appConfig/public` (non-PII branding & initialization flag) is readable prior to authentication.
2. **One-Time Bootstrap Lock**: `system/bootstrap` can only be created once (`!exists(system/bootstrap)`). Once created, no user can self-register as an `administrator`.
3. **PII Isolation**: User email addresses reside exclusively in `users/{userId}` and are readable only by the document owner (`request.auth.uid == userId`) or an active Administrator. Non-PII staff display info resides in `userDirectory/{userId}`.
4. **Confidential Cost Isolation**: Unit costs live in `itemCosts/{itemId}`, separated from `items/{itemId}`. Only roles whose `roles/{roleId}.permissions.inventory.viewCosts == true` (or Administrator) may read or write `itemCosts`.
5. **Immutable Audit & Movement History**: `stockMovements`, `auditLogs`, and `system/bootstrap` cannot be updated or deleted. Records are archived (`isArchived: true`) or deactivated (`status: 'inactive'`) rather than permanently deleted.
6. **Database-Enforced RBAC**: Every create, update, and archive operation validates both the payload schema (`isValid[Entity]`) and the caller's role permission in `roles/{roleId}`.
7. **Strict Timestamps & IDs**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all `createdAt` / `updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Item Read**: Unauthenticated client attempts `get /items/item_01` -> `PERMISSION_DENIED`.
2. **Self-Role Escalation on Create**: Non-admin user attempts `set /users/{uid}` with `role: 'administrator'` after bootstrap -> `PERMISSION_DENIED`.
3. **Self-Role Escalation on Update**: Staff member attempts `update /users/{ownUid}` changing `role` to `'administrator'` -> `PERMISSION_DENIED`.
4. **Cost Snooping by Staff Member**: Authenticated `staff_member` attempts `get /itemCosts/item_01` or `list /itemCosts` -> `PERMISSION_DENIED`.
5. **Shadow Ghost Field Injection**: Authenticated `store_keeper` creates an item with extra ghost field `isVerified: true` -> `PERMISSION_DENIED` (`keys().hasOnly(...)`).
6. **Negative Stock Quantity Poisoning**: User attempts to create/update `items/item_01` with `currentQty: -5` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User attempts `set /items/${'a'.repeat(300)}` -> `PERMISSION_DENIED` (`isValidId`).
8. **Client Timestamp Forgery**: User attempts `create /stockMovements/m1` with `createdAt` set to a past date instead of `request.time` -> `PERMISSION_DENIED`.
9. **Audit Log Tampering**: Even an Administrator attempts `update` or `delete` on `/auditLogs/log_01` -> `PERMISSION_DENIED`.
10. **PII Scraping**: Non-admin `store_keeper` attempts `get /users/otherUid` or `list /users` -> `PERMISSION_DENIED`.
11. **Request Scoping Bypass**: `staff_member` queries `/stockRequests` without filtering by `requestedByUid == auth.uid` -> `PERMISSION_DENIED`.
12. **Permanent Item Deletion**: `store_keeper` attempts `delete /items/item_01` (non-sample) -> `PERMISSION_DENIED` (must archive instead).
