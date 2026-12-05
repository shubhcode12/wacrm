import { NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/auth';
import { executeQuery } from '@/lib/db/query-executor';
import type { QueryDescriptor } from '@/lib/db/types';

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;

  try {
    const descriptor = (await request.json()) as QueryDescriptor;
    const result = await executeQuery(descriptor, user.id);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[api/db] Error:', err);
    return NextResponse.json(
      { data: null, error: { message: 'Invalid query request' } },
      { status: 400 }
    );
  }
}
