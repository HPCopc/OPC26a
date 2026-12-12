import { defineFunction } from '@aws-amplify/backend';

// Conference registration: the public form's two calls
// (conferenceRegistrationInfo, submitConferenceRegistration), admin actions
// (conferenceRegistrationAdmin) and the daily payment reminders (9am Central).
// In the data stack so it can use the tables without a circular dependency.
export const conferenceRegister = defineFunction({
  name: 'conferenceRegister',
  entry: './handler.ts',
  timeoutSeconds: 30,
  memoryMB: 512,
  resourceGroupName: 'data',
  schedule: { cron: '0 9 * * ?', timezone: 'America/Chicago' },
});
