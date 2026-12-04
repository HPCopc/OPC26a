import { defineStorage } from '@aws-amplify/backend';

/**
 * Images admins upload from the dashboard (article pictures and images
 * inside rich text). Anyone may read them; only ADMINS may add or remove.
 * The site shows them through /api/image/<path> (see app/api/image).
 */
export const storage = defineStorage({
  name: 'siteImages',
  access: (allow) => ({
    'site-images/*': [
      allow.guest.to(['read']),
      allow.authenticated.to(['read']),
      allow.groups(['ADMINS']).to(['read', 'write', 'delete']),
    ],
  }),
});
