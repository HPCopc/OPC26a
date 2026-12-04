// app/api/image/[...path]/route.ts
// Shows an image an admin uploaded (see lib/siteImages.ts). The bucket is
// private, so this sends the browser on to a short-lived signed S3 URL.
// Pages store the stable /api/image/... address, never the signed one.

import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getUrl } from 'aws-amplify/storage/server';
import { runWithAmplifyServerContext } from '@/utils/amplifyServerUtils';
import { isSiteImagePath } from '@/lib/siteImagePaths';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path: parts } = await params;
  const path = parts.join('/');
  if (!isSiteImagePath(path)) {
    return new NextResponse('Not found', { status: 404 });
  }

  try {
    const { url } = await runWithAmplifyServerContext({
      nextServerContext: { cookies },
      operation: (contextSpec) =>
        getUrl(contextSpec, {
          path,
          options: { expiresIn: 3600, validateObjectExistence: true },
        }),
    });
    const res = NextResponse.redirect(url.toString(), 302);
    // Shorter than the signed URL lasts, so a cached redirect never points
    // at an expired link.
    res.headers.set('Cache-Control', 'public, max-age=600');
    return res;
  } catch {
    return new NextResponse('Not found', { status: 404 });
  }
}
