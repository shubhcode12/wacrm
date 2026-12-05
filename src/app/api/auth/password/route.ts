import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb';
import {
  clearSessionCookie,
  hashPassword,
  requireAuthUser,
  setSessionCookie,
  verifyPassword,
  type UserDoc,
} from '@/lib/auth';

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const action = body.action as string | undefined;
    const users = await getCollection<UserDoc>('users');

    if (action === 'signout_all') {
      await users.updateOne(
        { id: user.id },
        { $inc: { token_version: 1 }, $set: { updated_at: new Date().toISOString() } }
      );
      const res = NextResponse.json({ ok: true });
      clearSessionCookie(res);
      return res;
    }

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!newPassword || newPassword.length < 6) {
      return NextResponse.json(
        { error: 'New password must be at least 6 characters.' },
        { status: 400 }
      );
    }

    const userDoc = await users.findOne({ id: user.id });
    if (!userDoc) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (currentPassword && !verifyPassword(currentPassword, userDoc.password_hash)) {
      return NextResponse.json(
        { error: 'Current password is incorrect.' },
        { status: 400 }
      );
    }

    const nextVersion = (userDoc.token_version ?? 1) + 1;
    await users.updateOne(
      { id: user.id },
      {
        $set: {
          password_hash: hashPassword(newPassword),
          token_version: nextVersion,
          updated_at: new Date().toISOString(),
        },
      }
    );

    const res = NextResponse.json({ ok: true });
    await setSessionCookie(res, {
      id: userDoc.id,
      email: userDoc.email,
      token_version: nextVersion,
    });
    return res;
  } catch (err) {
    console.error('[api/auth/password] Error:', err);
    return NextResponse.json({ error: 'Failed to update password' }, { status: 500 });
  }
}
