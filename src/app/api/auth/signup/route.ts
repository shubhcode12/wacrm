import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb';
import {
  hashPassword,
  setSessionCookie,
  toAuthUser,
  type UserDoc,
} from '@/lib/auth';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        { error: 'Password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    const users = await getCollection<UserDoc>('users');
    const existing = await users.findOne({ email });
    if (existing) {
      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    const now = new Date().toISOString();
    const userDoc: UserDoc = {
      id: randomUUID(),
      email,
      password_hash: hashPassword(password),
      full_name: fullName,
      avatar_url: null,
      role: 'agent',
      beta_features: [],
      token_version: 1,
      created_at: now,
      updated_at: now,
    };

    await users.insertOne(userDoc);

    const user = toAuthUser(userDoc);
    const res = NextResponse.json({ user }, { status: 201 });
    await setSessionCookie(res, userDoc);
    return res;
  } catch (err) {
    console.error('[api/auth/signup] Error:', err);
    return NextResponse.json({ error: 'Signup failed.' }, { status: 500 });
  }
}
