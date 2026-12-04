// Server-side: the conference menu for the public site (see lib/conference.ts).
import { cache } from 'react';
import { getPagesByPrefix } from './getPage';
import { buildConferenceMenu, isMenuSetUp, CONFERENCE_PREFIX } from './conference';

export const getConferenceMenu = cache(async () => {
  const pages = await getPagesByPrefix(CONFERENCE_PREFIX);
  return { items: buildConferenceMenu(pages), setUp: isMenuSetUp(pages) };
});
