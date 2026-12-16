// app/api/pdf/[id]/route.ts
// Opens a PDF an admin uploaded (see lib/sitePdfs.ts). The bucket is
// private, so this sends the browser on to a short-lived signed S3 URL.
// Members-only PDFs ask visitors who aren't signed in to sign in first; the
// storage permissions enforce the same rule (amplify/storage/resource.ts).

import { cookies } from 'next/headers';
import { fetchAuthSession } from 'aws-amplify/auth/server';
import { getUrl, list } from 'aws-amplify/storage/server';
import { runWithAmplifyServerContext } from '@/utils/amplifyServerUtils';
import { hasCognitoSession } from '@/utils/authCookies';
import { isPdfId, pdfFolder, sitePdfUrl, type PdfAccess } from '@/lib/sitePdfPaths';

export const dynamic = 'force-dynamic';

type ContextSpec = Parameters<typeof list>[0];

const NO_STORE = { 'Cache-Control': 'private, no-store' };

function text(message: string, status: number) {
  return new Response(message, { status, headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' } });
}

// A relative address: behind the host's proxy, request.url may not carry
// the public domain.
function redirect(location: string) {
  return new Response(null, { status: 302, headers: { ...NO_STORE, Location: location } });
}

/** A short-lived link to the PDF's newest file in that folder, or null. */
async function signedUrl(contextSpec: ContextSpec, access: PdfAccess, id: string): Promise<string | null> {
  const { items } = await list(contextSpec, { path: `${pdfFolder(access)}${id}/` });
  const newest = items
    .filter(i => /\.pdf$/i.test(i.path))
    .sort((a, b) => (b.lastModified?.getTime() ?? 0) - (a.lastModified?.getTime() ?? 0))[0];
  if (!newest) return null;
  const { url } = await getUrl(contextSpec, {
    path: newest.path,
    options: {
      expiresIn: 900,
      contentType: 'application/pdf',
      contentDisposition: `inline; filename="${newest.path.split('/').pop()}"`,
    },
  });
  return url.toString();
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isPdfId(id)) return text('PDF not found.', 404);

  try {
    return await runWithAmplifyServerContext({
      nextServerContext: { cookies },
      operation: async (contextSpec) => {
        const open = await signedUrl(contextSpec, 'public', id);
        if (open) return redirect(open);

        let signedIn = false;
        try {
          signedIn = (await fetchAuthSession(contextSpec)).tokens !== undefined;
        } catch (e) {
          // Couldn't check the session of someone who has one: not signed out.
          if (hasCognitoSession((await cookies()).getAll().map(c => c.name))) throw e;
        }
        if (!signedIn) return redirect(`/login?from=${encodeURIComponent(sitePdfUrl(id))}`);

        const members = await signedUrl(contextSpec, 'members', id);
        return members ? redirect(members) : text('PDF not found.', 404);
      },
    });
  } catch (e) {
    console.error(`[api/pdf] Failed for "${id}":`, e);
    return text('This PDF could not be opened just now. Please try again in a moment.', 503);
  }
}
