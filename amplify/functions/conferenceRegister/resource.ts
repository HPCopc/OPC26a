import { defineFunction } from '@aws-amplify/backend';

// Conference registration: the public form's two calls
// (conferenceRegistrationInfo, submitConferenceRegistration).
// In the data stack so it can use the tables without a circular dependency.
export const conferenceRegister = defineFunction({
  name: 'conferenceRegister',
  entry: './handler.ts',
  timeoutSeconds: 30,
  memoryMB: 512,
  resourceGroupName: 'data',
});
