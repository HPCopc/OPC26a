import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { storage } from './storage/resource';
import { postConfirmation } from './functions/post-confirmation/resource';
import { adminUsers } from './functions/adminUsers/resource';
import { conferenceRegister } from './functions/conferenceRegister/resource';
import { HttpApi, HttpMethod, CorsHttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Stack } from 'aws-cdk-lib';

const backend = defineBackend({
  auth,
  data,
  storage,
  postConfirmation,
  adminUsers,
  conferenceRegister,
});

// IMPORTANT: replace this with your actual Cognito User Pool ID
// (AWS Console → Cognito → User Pools → your pool → Pool ID)
const USER_POOL_ID = 'us-east-1_EXCmFy428';

// Hardcoded literal value — avoids a cross-stack CDK token,
// which is what caused the circular dependency with auth/function stacks
backend.adminUsers.addEnvironment('COGNITO_USER_POOL_ID', USER_POOL_ID);

const functionStack = Stack.of(backend.adminUsers.resources.lambda);

backend.adminUsers.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: [
      'cognito-idp:ListUsers',
      'cognito-idp:AdminCreateUser',
      'cognito-idp:AdminDisableUser',
      'cognito-idp:AdminEnableUser',
      'cognito-idp:AdminDeleteUser',
      'cognito-idp:AdminAddUserToGroup',
      'cognito-idp:AdminRemoveUserFromGroup',
    ],
    // Wildcard built from the function's own stack region/account —
    // no token import from the auth stack, so no circular dependency
    resources: [`arn:aws:cognito-idp:${functionStack.region}:${functionStack.account}:userpool/${USER_POOL_ID}`],
  })
);

// Post-confirmation emails registration@ when someone creates an account.
{
  const pc = backend.postConfirmation.resources.lambda;
  const pcStack = Stack.of(pc);
  pc.addToRolePolicy(
    new PolicyStatement({
      actions: ['ses:SendEmail', 'ses:SendRawEmail'],
      resources: [`arn:aws:ses:${pcStack.region}:${pcStack.account}:identity/*`],
    })
  );
}

const apiStack = backend.createStack('adminUserApiStack');

const httpApi = new HttpApi(apiStack, 'AdminUserApi', {
  apiName: 'adminUserApi',
  corsPreflight: {
    allowOrigins: [
      'https://www.opportunitycrudes.com',
      'https://opportunitycrudes.com',
      'https://main.d1lw1esjveekyl.amplifyapp.com',
      'http://localhost:3000',
      'http://192.168.0.102:3000',
    ],
    allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.POST, CorsHttpMethod.OPTIONS],
    allowHeaders: ['Content-Type', 'Authorization'],
  },
});

const adminUsersIntegration = new HttpLambdaIntegration(
  'AdminUsersIntegration',
  backend.adminUsers.resources.lambda
);

// Reject any request without a valid token from this app's user pool.
// The Lambda additionally requires the caller to be in ADMINS.
const adminUsersAuthorizer = new HttpUserPoolAuthorizer(
  'AdminUsersAuthorizer',
  backend.auth.resources.userPool,
  { userPoolClients: [backend.auth.resources.userPoolClient] }
);

httpApi.addRoutes({
  path: '/admin/users',
  methods: [HttpMethod.GET, HttpMethod.POST],
  integration: adminUsersIntegration,
  authorizer: adminUsersAuthorizer,
});

backend.addOutput({
  custom: {
    adminUserApiUrl: httpApi.apiEndpoint,
  },
});

// ── Conference registration function ────────────────────────────────────────
// Lives in the data stack (resourceGroupName: 'data'), so it can be given the
// tables directly. Reads/writes them with the AWS SDK so the registration and
// its attendees are saved in one transaction with an atomic number counter.
{
  const fn = backend.conferenceRegister;
  const tables = backend.data.resources.tables;
  const used: Record<string, string> = {
    ConferenceEvent:    'TABLE_CONFERENCE_EVENT',
    Registration:       'TABLE_REGISTRATION',
    Attendee:           'TABLE_ATTENDEE',
    UserProfile:        'TABLE_USER_PROFILE',
    BlockedEmailDomain: 'TABLE_BLOCKED_EMAIL_DOMAIN',
  };
  for (const [model, envName] of Object.entries(used)) {
    tables[model].grantReadWriteData(fn.resources.lambda);
    fn.addEnvironment(envName, tables[model].tableName);
  }
  // grantReadWriteData covers only the tables themselves (Amplify's table
  // references don't list their indexes), so allow queries on the indexes too,
  // e.g. Attendee/index/attendeesByEmail.
  fn.resources.lambda.addToRolePolicy(
    new PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: Object.keys(used).map(m => `${tables[m].tableArn}/index/*`),
    })
  );
  fn.addEnvironment('COGNITO_USER_POOL_ID', USER_POOL_ID);
  const regStack = Stack.of(fn.resources.lambda);
  fn.resources.lambda.addToRolePolicy(
    new PolicyStatement({
      actions: ['cognito-idp:ListUsers', 'cognito-idp:AdminCreateUser'],
      resources: [`arn:aws:cognito-idp:${regStack.region}:${regStack.account}:userpool/${USER_POOL_ID}`],
    })
  );
  // Registration emails (confirmations, invoices, receipts, reminders) are
  // sent from registration@opportunitycrudes.com (domain verified in SES).
  fn.resources.lambda.addToRolePolicy(
    new PolicyStatement({
      actions: ['ses:SendEmail', 'ses:SendRawEmail'],
      resources: [`arn:aws:ses:${regStack.region}:${regStack.account}:identity/*`],
    })
  );
}
