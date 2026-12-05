import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getCollection, stripMongoId } from './mongodb';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
} from './jwt';

export interface UserDoc {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  avatar_url: string | null;
  role: string;
  beta_features: string[];
  token_version: number;
  created_at: string;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  avatar_url: string | null;
  role: string;
  beta_features: string[];
  created_at: string;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return timingSafeEqual(keyBuf, derivedBuf);
}

export function toAuthUser(doc: UserDoc): AuthUser {
  return {
    id: doc.id,
    email: doc.email,
    full_name: doc.full_name ?? '',
    avatar_url: doc.avatar_url ?? null,
    role: doc.role ?? 'agent',
    beta_features: doc.beta_features ?? [],
    created_at: doc.created_at,
  };
}

export async function setSessionCookie(
  res: NextResponse,
  user: Pick<UserDoc, 'id' | 'email' | 'token_version'>
): Promise<void> {
  const token = await signSessionToken({
    sub: user.id,
    email: user.email,
    tokenVersion: user.token_version ?? 1,
  });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export async function getSessionUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const payload = await verifySessionToken(token);
  if (!payload) return null;

  const users = await getCollection<UserDoc>('users');
  const userDoc = await users.findOne({ id: payload.sub });
  if (!userDoc) return null;

  if ((userDoc.token_version ?? 1) !== payload.tokenVersion) {
    return null;
  }

  return toAuthUser(stripMongoId(userDoc) as UserDoc);
}

export async function requireAuthUser(): Promise<
  { user: AuthUser; errorResponse: null } | { user: null; errorResponse: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }
  return { user, errorResponse: null };
}
