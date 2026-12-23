/** The desk's calls to admin-api, which checks the admin role again on the server. */
import { askAdminApi, invokeAsUser } from './functions';

export type AdminUserSummary = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  role: 'admin' | 'writer' | 'reader';
  createdAt: string;
  emailVerified: boolean;
  /** Suspended from the desk: can't sign in until restored. */
  suspended: boolean;
};

type UsersPage = { users: AdminUserSummary[]; total: number | null; hasMore: boolean };

export const fetchAllUsers = (page: number, perPage: number): Promise<UsersPage> =>
  invokeAsUser('admin-api', { action: 'getUsers', page, perPage });

/** Deletes an account with everything it holds. */
export const deleteUser = (id: string): Promise<boolean> => askAdminApi('deleteUser', { id });

/** Suspends a reader (no sign-in until restored) or restores them. Nothing they wrote is removed. */
export const setUserSuspended = (userId: string, suspended: boolean): Promise<boolean> =>
  askAdminApi('setUserSuspended', { userId, suspended });

export const updateUserRole = (userId: string, role: AdminUserSummary['role']): Promise<boolean> =>
  askAdminApi('updateUserRole', { userId, role });

// ------------------------------------------------------- unused files

/** The storage admin-api can look through (its BUCKET_RPCS). */
export const SWEEPABLE_BUCKETS = ['articles', 'avatars'] as const;
type Bucket = (typeof SWEEPABLE_BUCKETS)[number];

/** Only files older than this count as unused, so work in progress is never among them. */
const MIN_AGE_HOURS = 24;

export type OrphanedMediaReport = {
  bucket: Bucket;
  count: number;
  totalBytes: number;
  files: { name: string; bytes: number }[];
};

/** Files no story (or profile) points at: left by a tab closed in the middle of an edit. */
export const fetchOrphanedMedia = (bucket: Bucket): Promise<OrphanedMediaReport> =>
  invokeAsUser('admin-api', { action: 'listOrphanedMedia', bucket, minAgeHours: MIN_AGE_HOURS });

export const purgeOrphanedMedia = (bucket: Bucket): Promise<{ removed: number; freedBytes: number }> =>
  invokeAsUser('admin-api', { action: 'purgeOrphanedMedia', bucket, minAgeHours: MIN_AGE_HOURS });
