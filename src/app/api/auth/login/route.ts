import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb';
import {
  setSessionCookie,
  toAuthUser,
  verifyPassword,
  type UserDoc,
} from '@/lib/auth';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const users = await getCollection<UserDoc>('users');
    const userDoc = await users.findOne({ email });

    if (!userDoc || !verifyPassword(password, userDoc.password_hash)) {
      return NextResponse.json(
        { error: 'Invalid email or password.' },
        { status: 401 }
      );
    }

    const user = toAuthUser(userDoc);
    const res = NextResponse.json({ user });
    await setSessionCookie(res, userDoc);
    return res;
  } catch (err) {
    console.error('[api/auth/login] Error:', err);
    return NextResponse.json({ error: 'Login failed.' }, { status: 500 });
  }
}
