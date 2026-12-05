import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/mongodb';
import { requireAuthUser, toAuthUser, type UserDoc } from '@/lib/auth';

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const updates: Partial<UserDoc> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body.full_name === 'string') {
      updates.full_name = body.full_name.trim();
    }
    if (body.avatar_url === null || typeof body.avatar_url === 'string') {
      updates.avatar_url = body.avatar_url;
    }
    if (typeof body.role === 'string') {
      updates.role = body.role;
    }
    if (Array.isArray(body.beta_features)) {
      updates.beta_features = body.beta_features.filter(
        (v: unknown): v is string => typeof v === 'string'
      );
    }

    const users = await getCollection<UserDoc>('users');
    const updated = await users.findOneAndUpdate(
      { id: user.id },
      { $set: updates },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    return NextResponse.json({ user: toAuthUser(updated) });
  } catch (err) {
    console.error('[api/auth/profile] Error:', err);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
