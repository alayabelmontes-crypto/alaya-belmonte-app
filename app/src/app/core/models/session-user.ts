import { Role, UserStatus } from './role';

/** The signed-in user as returned by the API `me` action. */
export interface SessionUser {
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  flatNo?: string;
}
