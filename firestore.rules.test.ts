/**
 * Phase 0 Payload-First Security TDD Suite for /zones/{zoneId}.
 * Documents the 12 Dirty Dozen adversarial payloads and expected PERMISSION_DENIED outcomes
 * verified against firestore.rules.
 */

export interface AdversarialTestCase {
  id: string;
  title: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; emailVerified: boolean } | null;
  docId: string;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
}

const VALID_POINT = { lat: -0.2988, lng: 73.424 };

const BASE_VALID_ZONE: Record<string, unknown> = {
  id: 'zone_test_1',
  label: 'Dhadimagu North',
  category: 'Dhadimagu',
  isCustomCategory: false,
  coverage: 'Low Coverage',
  femtoStatus: '4G FEMTO',
  coverageLog: 'Pending',
  color: '#0D9488',
  notes: 'Surveyed site',
  shapeType: 'marker',
  geometryType: 'Point',
  point: VALID_POINT,
  centroid: VALID_POINT,
  areaSqMeters: 0,
  areaHectares: 0,
  visibility: 'shared',
  createdByUid: 'user_a',
  updatedByUid: 'user_a',
  updatedByName: 'Field User',
  createdAt: 'REQUEST_TIME',
  updatedAt: 'REQUEST_TIME',
};

export const DIRTY_DOZEN_CASES: AdversarialTestCase[] = [
  {
    id: 'DD-01',
    title: 'Unauthenticated read/list rejected',
    operation: 'list',
    auth: null,
    docId: 'zone_test_1',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    title: 'Unauthenticated create rejected',
    operation: 'create',
    auth: null,
    docId: 'zone_test_1',
    payload: BASE_VALID_ZONE,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    title: 'Unverified email write rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: false },
    docId: 'zone_test_1',
    payload: BASE_VALID_ZONE,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    title: 'Shadow / ghost field injection rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: { ...BASE_VALID_ZONE, role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    title: 'Identity spoofing on create (createdByUid mismatch)',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: { ...BASE_VALID_ZONE, createdByUid: 'user_victim' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    title: 'Editor spoofing on update (updatedByUid mismatch)',
    operation: 'update',
    auth: { uid: 'user_b', emailVerified: true },
    docId: 'zone_test_1',
    payload: { label: 'Edited', updatedByUid: 'user_a', updatedAt: 'REQUEST_TIME' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    title: 'Immortal createdByUid / createdAt tampering on update',
    operation: 'update',
    auth: { uid: 'user_b', emailVerified: true },
    docId: 'zone_test_1',
    payload: { createdByUid: 'user_b', updatedByUid: 'user_b', updatedAt: 'REQUEST_TIME' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    title: 'Client-supplied fake timestamp rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: { ...BASE_VALID_ZONE, createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    title: 'Path ID poisoning / body ID mismatch rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'bad$id',
    payload: { ...BASE_VALID_ZONE, id: 'bad$id' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    title: 'Oversized notes string (> 2000 chars) rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: { ...BASE_VALID_ZONE, notes: 'x'.repeat(2001) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    title: 'Malformed Point geometry missing point or passing rings rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: {
      ...BASE_VALID_ZONE,
      geometryType: 'Polygon',
      point: VALID_POINT,
      rings: [],
    },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    title: 'Non-shared visibility injection rejected',
    operation: 'create',
    auth: { uid: 'user_a', emailVerified: true },
    docId: 'zone_test_1',
    payload: { ...BASE_VALID_ZONE, visibility: 'private' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
