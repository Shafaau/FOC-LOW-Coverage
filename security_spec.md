# Security Specification: Fuvahmulah GIS Shared Mapped Areas

## 1. Data Invariants
1. **Authenticated & Verified Writes**: Unauthenticated users and unverified accounts (`email_verified != true`) cannot read, create, update, or delete `/zones/{zoneId}` documents.
2. **Scoped Shared Visibility**: Every `/zones/{zoneId}` document must have `visibility == 'shared'`. Queries (`list`) and reads (`get`) explicitly require `resource.data.visibility == 'shared'`.
3. **Path-Body ID Binding & Poisoning Guard**: Every `zoneId` must match `^[a-zA-Z0-9_-]{1,128}$` and equal `request.resource.data.id`.
4. **Author & Editor Integrity**: On creation, `createdByUid` and `updatedByUid` must both equal `request.auth.uid`. On update, `createdByUid`, `createdAt`, `id`, and `visibility` are immutable, while `updatedByUid` must equal `request.auth.uid`.
5. **Temporal Integrity**: `createdAt == request.time` on creation; `updatedAt == request.time` on creation and every update.
6. **Strict Schema & Native Geometry Union**: No ghost/shadow keys are permitted (`keys().hasOnly(...)`). `Point` geometries must provide `point` without `rings`; `Polygon` and `MultiPolygon` geometries must provide bounded `rings` (`1..50` rings, `3..5000` points in ring 0) without `point`.
7. **PII Isolation**: No user email addresses, phone numbers, or addresses are stored on shared `/zones/{zoneId}` documents.
8. **Action-Based Updates**: Updates are partitioned into explicit actions (`isGeometryUpdate()`, `isMetadataUpdate()`, `isFullReplaceImport()`) with `affectedKeys().hasOnly(...)` allowlists.

## 2. Dirty Dozen Adversarial Payloads
1. **Unauthenticated Read/List**: `auth == null` attempting `get` or `list` on `/zones`.
2. **Unauthenticated Create**: `auth == null` attempting `create` on `/zones/zone_1`.
3. **Unverified Email Write**: `auth.token.email_verified == false` attempting `create` or `update`.
4. **Ghost / Shadow Field Injection**: Creating a valid zone plus `"isAdmin": true` or `"extra": "boom"`.
5. **Identity Spoofing on Create**: `createdByUid: "other-uid"` != `request.auth.uid`.
6. **Editor Spoofing on Update**: `updatedByUid: "other-uid"` != `request.auth.uid`.
7. **Immortal Field Tampering**: Updating `createdAt` or `createdByUid` on an existing zone.
8. **Timestamp Forgery**: Supplying client timestamp instead of `request.time` for `createdAt` or `updatedAt`.
9. **ID Poisoning**: Document ID > 128 chars or containing invalid characters (`"bad/id$1"`), or mismatched `id != zoneId`.
10. **Oversized String / Resource Exhaustion**: `notes` > 2000 chars or `label` > 120 chars or invalid hex `color: "red"`.
11. **Malformed Geometry Union**: `geometryType: "Point"` paired with `rings` instead of `point`, or `rings: []` empty list.
12. **Blanket Unscoped Query**: Client `list` query on `/zones` without matching `visibility == 'shared'`.
