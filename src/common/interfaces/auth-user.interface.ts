export interface AuthUser {
  id: string;
  email: string;
  name: string;
  cursorColor: string;
  emailVerifiedAt: Date | null;
}

export interface JwtPayload {
  sub: string;
  email: string;
  type: 'access' | 'refresh';
  jti?: string;
}
