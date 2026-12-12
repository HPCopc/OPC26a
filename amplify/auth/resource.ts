import { defineAuth } from "@aws-amplify/backend";
import { postConfirmation } from '../functions/post-confirmation/resource';
import { preSignUp } from './pre-sign-up/resource'; // ✅ Add this

/**
 * Define and configure your auth resource
 * userAttributes: last first names ... all store in cognito user pool 
 * @see https://docs.amplify.aws/gen2/build-a-backend/auth
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailSubject: 'Welcome! Verify your email!',
      // Sent when conference registration creates an account for someone
      // (AdminCreateUser in functions/conferenceRegister).
      userInvitation: {
        emailSubject: 'Your Opportunity Crudes account',
        emailBody: (username, code) =>
          `<p>Hello,</p>` +
          `<p>Thank you for registering for the Opportunity Crudes Conference. ` +
          `An account was created for you on our website so you can see your registration ` +
          `and, after the conference, the proceedings.</p>` +
          `<p>Sign in at https://www.opportunitycrudes.com/login with:</p>` +
          `<p>Email: ${username()}<br>Temporary password: ${code()}</p>` +
          `<p>You will be asked to choose your own password. The temporary password expires in 7 days; ` +
          `if it does, contact registration@opportunitycrudes.com for a new one.</p>` +
          `<p>If you did not expect this email, you can ignore it.</p>`,
      },
    },
     
  },
  
 
  // Define user groups
  groups: ['ADMINS', 'USERS'],

  // User attributes stored in Cognito
  userAttributes: {
    givenName: { required: true, mutable: true },
    familyName: { required: true, mutable: true },
    "custom:companyName": { 
        dataType: "String",
        mutable: true,
  //     required: true, 
  //  companyName: { required: false, mutable: true },
  //  phoneNumber: { required: false, mutable: true },
      },
  },
  
  // Account emails (sign-up code, conference invitation, password reset) are
  // sent through SES from registration@opportunitycrudes.com, the same address
  // as the registration emails. That address is verified in SES (us-east-1).
  senders: {
    email: {
      fromEmail: 'registration@opportunitycrudes.com',
      fromName: 'Opportunity Crudes',
      replyTo: 'registration@opportunitycrudes.com',
    },
  },

 // emailSettings: {servicePlan: "COGNITO_DEFAULT" },
  // Add the post-confirmation trigger
  triggers: {
    postConfirmation,
    preSignUp,         
  },

  // You can add social providers likes Google, Facebook, etc. here
});
