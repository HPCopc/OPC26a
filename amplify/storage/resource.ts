import { defineStorage } from '@aws-amplify/backend';

/**
 * Files admins upload from the dashboard. Only ADMINS may add or remove.
 *
 * site-images/        pictures; anyone may read (shown through /api/image).
 * site-pdfs/public/   PDFs anyone may open        } both opened through
 * site-pdfs/members/  PDFs for signed-in users    } /api/pdf/<id>
 *
 * Signed-in people in a user group get that group's permissions instead of
 * the general signed-in ones, so USERS is listed next to authenticated.
 */
export const storage = defineStorage({
  name: 'siteImages',
  access: (allow) => ({
    'site-images/*': [
      allow.guest.to(['read']),
      allow.authenticated.to(['read']),
      allow.groups(['USERS']).to(['read']),
      allow.groups(['ADMINS']).to(['read', 'write', 'delete']),
    ],
    'site-pdfs/public/*': [
      allow.guest.to(['read']),
      allow.authenticated.to(['read']),
      allow.groups(['USERS']).to(['read']),
      allow.groups(['ADMINS']).to(['read', 'write', 'delete']),
    ],
    'site-pdfs/members/*': [
      allow.authenticated.to(['read']),
      allow.groups(['USERS']).to(['read']),
      allow.groups(['ADMINS']).to(['read', 'write', 'delete']),
    ],
  }),
});
