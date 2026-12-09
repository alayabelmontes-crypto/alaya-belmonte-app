import { Role, UserStatus } from './role';

/** The signed-in user as returned by the API (`me`, `login`). */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  mobile: string;
  flatNo: string;
  requestedFlatNo: string;
  /** Effective role (an admin testing as another role sees that role here). */
  role: Role;
  /** The user's real role. */
  realRole: Role;
  /** Set while an admin is using "Test as role". */
  testRole: Role | null;
  status: UserStatus;
  profileComplete: boolean;
  /** Society settings the app needs (lift deposit in rupees; 0 = none). */
  society?: { liftDeposit: number };
}

/** A user as the admin screen sees them. */
export interface AdminUser {
  id: string;
  name?: string;
  email?: string;
  mobile?: string;
  flatNo?: string;
  requestedFlatNo?: string;
  role?: Role;
  status?: UserStatus;
  createdAt?: string;
  /** The row failed its integrity check (edited by hand in the Sheet). */
  tampered?: boolean;
}
