import { type ClientSchema, a, defineData } from "@aws-amplify/backend";
import { postConfirmation } from '../functions/post-confirmation/resource';
import { preSignUp } from '../auth/pre-sign-up/resource';
import { conferenceRegister } from '../functions/conferenceRegister/resource';

const schema = a.schema({

  // ─────────────────────────────────────────────────────────────
  // USER PROFILE
  // Created automatically via postConfirmation Lambda.
  // Owner can read/update their own. Admins have full access.
  // ─────────────────────────────────────────────────────────────
  UserProfile: a.model({
    userId:           a.string().required(),
    email:            a.string().required(),
    givenName:        a.string(),
    familyName:       a.string(),
    phoneNumber:      a.string(),
    companyName:      a.string(),
    jobTitle:         a.string(),
    addressLine1:     a.string(),
    city:             a.string(),
    state:            a.string(),
    zipCode:          a.string(),
    country:          a.string(),
    subscriptionType: a.string().default("free"),
    profileCompleted: a.boolean().default(false),
    // JSON map of conferences, e.g. {"conf27":"registered"} (later "attended"/"cancelled").
    // Set by conference registration.
    conferences:      a.string(),
  })
  .secondaryIndexes((index) => [
    index("userId"),
  ])
  .authorization((allow) => [
    allow.ownerDefinedIn("userId").to(["create", "read", "update", "delete"]),
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // BLOCKED EMAIL DOMAIN
  // Domains that can't be used to sign up (gmail.com, comcast.net, ...).
  // Admin-only; managed at /admin/blocked-emails. The pre-sign-up Lambda
  // reads it with IAM (see the schema authorization below).
  // ─────────────────────────────────────────────────────────────
  BlockedEmailDomain: a.model({
    domain:   a.string().required(),   // lowercase, e.g. "gmail.com"
    category: a.enum(["personal", "isp", "disposable", "other"]),
    note:     a.string(),
  })
  .identifier(["domain"])
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // PAGE
  // ─────────────────────────────────────────────────────────────
  Page: a.model({
    slug:     a.string().required(),
    title:    a.string().required(),
    intro:    a.string(),
    status:   a.enum(["draft", "published"]),
    seo:      a.json(),
    featured: a.boolean().default(false),
    authorId: a.string(),
    // Conference pages only (slug "conference" / "conference-<page>").
    // The conference menu is built from these once menuOrder is set.
    menuLabel:  a.string(),
    menuOrder:  a.integer(),
    showInMenu: a.boolean(),
    titleBlock: a.string(),   // JSON, see lib/titleBlock.ts; empty = classic look
    // Conference pages: the full page (rich text). When empty the Intro is
    // shown instead; otherwise the Intro is only the summary (search results).
    content:    a.string(),
  })
  .identifier(["slug"])
  // Admin-only. The public site reads through the published* queries below,
  // which never return drafts.
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // CONTENT META (public teaser data)
  // ─────────────────────────────────────────────────────────────
  ContentMeta: a.model({
    title:           a.string().required(),
    slug:            a.string().required(),
    intro:           a.string(),
    topic:           a.string().required(),
    subcat1:         a.string(),
    subcat2:         a.string(),
    // Composite keys so subcategory listings are scoped to their parents
    // ("general" exists under several subcat1s). Built by lib/taxonomy.ts.
    topicSubcat1:    a.string(),   // "news#opc"
    topicSubcat2:    a.string(),   // "news#opc#general"
    date:            a.date().required(),
    isPublished:     a.boolean().default(true),
    authorId:        a.string(),
    imageUrl:        a.string(),
    imagePosition:   a.string(),   // "center" (default) | "left" | "right"
    titleLayout:     a.string(),   // see lib/titleLayout.ts; empty = "image-above"
    titleBlock:      a.string(),   // JSON, see lib/titleBlock.ts; empty = classic title (titleLayout)
    seo:             a.string(),
    location:        a.string(),
    eventDate:       a.datetime(),
    hasPdf:          a.boolean(),  // white paper / resource with a PDF (its address is the body's fileKey)
  })
  .secondaryIndexes((index) => [
    index("slug"),
    index("topic").sortKeys(["date"]),
    index("subcat1").sortKeys(["date"]),
    index("subcat2").sortKeys(["date"]),
    index("topicSubcat1").sortKeys(["date"]),
    index("topicSubcat2").sortKeys(["date"]),
  ])
  // Admin-only; see the published* queries.
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // PUBLIC CONTENT BODY
  // For topic = "events" or "resource" — no login required
  // ─────────────────────────────────────────────────────────────
  PublicContentBody: a.model({
    metaId:      a.id().required(),
    contentType: a.enum(["EVENTS", "RESOURCES"]),
    body:        a.string(),
    s3Key:       a.string(),
    fileKey:     a.string(),
  })
  .secondaryIndexes((index) => [
    index("metaId"),
    index("contentType"),
  ])
  // Admin-only; read via publishedPublicBody.
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // PROTECTED CONTENT BODY
  // For topic = "news", "top10", "video", "whitepaper" — login required
  // ─────────────────────────────────────────────────────────────
  ProtectedContentBody: a.model({
    metaId:      a.id().required(),
    contentType: a.enum(["NEWS", "TOP10", "VIDEOS", "WHITEPAPERS"]),
    body:        a.string(),
    s3Key:       a.string(),
    fileKey:     a.string(),
  })
  .secondaryIndexes((index) => [
    index("metaId"),
    index("contentType"),
  ])
  // Admin-only; signed-in users read via publishedProtectedBody.
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // HOME BOX
  // One box on the home page: gray header (optionally linked), then any
  // mix of description, buttons and a feed of the newest articles.
  // Admin-only; managed at /admin/home, read via publishedHomeBoxes.
  // ─────────────────────────────────────────────────────────────
  HomeBoxButton: a.customType({
    label:   a.string().required(),
    href:    a.string().required(),
    style:   a.string(),            // "primary" | "secondary"
    newTab:  a.boolean(),
  }),

  HomeBox: a.model({
    title:           a.string().required(),
    titleLink:       a.string(),
    column:          a.enum(["left", "right"]),
    sortOrder:       a.integer().required(),
    description:     a.string(),     // rich text HTML
    buttons:         a.ref("HomeBoxButton").array(),
    buttonsPosition: a.enum(["above", "below"]),  // relative to the news feed
    newsTopic:       a.string(),     // empty = no news feed
    newsSubcat1:     a.string(),
    newsSubcat2:     a.string(),
    newsLimit:       a.integer(),
    newsNumbered:    a.boolean(),
    showMore:        a.boolean(),
    moreLabel:       a.string(),
    moreLink:        a.string(),     // empty = the feed's listing page
    isPublished:     a.boolean().default(true),
  })
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // SITE AD
  // One ad in the section above the footer. Admin-only; managed at
  // /admin/sponsors, read via publishedSiteAds.
  // ─────────────────────────────────────────────────────────────
  SiteAd: a.model({
    name:        a.string().required(),   // advertiser; also the picture's alt text
    imageUrl:    a.string(),
    headline:    a.string(),
    text:        a.string(),
    buttonLabel: a.string(),
    href:        a.string(),
    newTab:      a.boolean(),
    sortOrder:   a.integer().required(),
    isActive:    a.boolean().default(true),
    startDate:   a.date(),                // empty = no limit; both days included
    endDate:     a.date(),
  })
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // CONFERENCE EVENT
  // One row per conference (conf27, conf28, …): dates, status, monthly
  // prices, meals and payment/invoice settings. JSON fields follow
  // amplify/shared/conferenceEvent.ts. Admin-only; managed at /admin/events.
  // (Not the "events" content topic — that's ContentMeta.)
  // ─────────────────────────────────────────────────────────────
  ConferenceEvent: a.model({
    eventId:   a.string().required(),   // "conf27"
    name:      a.string().required(),
    startDate: a.date().required(),
    endDate:   a.date().required(),
    venue:     a.string(),
    city:      a.string(),
    status:    a.enum(["draft", "open", "closed"]),
    capacity:  a.integer(),             // empty = no limit
    prices:    a.string(),              // JSON PricePeriod[]
    meals:     a.string(),              // JSON Meal[]
    settings:  a.string(),              // JSON EventSettings
  })
  .identifier(["eventId"])
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // ─────────────────────────────────────────────────────────────
  // REGISTRATION (one per sign-up) and ATTENDEE (one per person)
  // Written by the conferenceRegister function; admin-only otherwise.
  // Rows are marked cancelled/replaced, never deleted, to keep history.
  // ─────────────────────────────────────────────────────────────
  Registration: a.model({
    eventId:          a.string().required(),
    number:           a.string().required(),     // OPC27-0042
    type:             a.string().required(),     // single | group | virtual | sponsor (no attendees)
    sponsorLevel:     a.string(),                // sponsor: "Gold Sponsorship"
    sponsorPriceCents: a.integer(),              // sponsor: that level's price at sign-up
    status:           a.string(),                // active | cancelled
    contactFirstName: a.string(),
    contactLastName:  a.string(),
    contactEmail:     a.string(),
    contactCompany:   a.string(),
    contactJobTitle:  a.string(),
    contactAddress:   a.string(),
    contactCity:      a.string(),
    contactState:     a.string(),
    contactZip:       a.string(),
    contactCountry:   a.string(),
    contactPhone:     a.string(),
    contactUserId:    a.string(),
    submittedByUserId: a.string(),
    paymentMethod:    a.string(),                // check | wire | card
    paymentStatus:    a.string(),                // pending | paid | refunded | partially_refunded
    currency:         a.string(),
    totalCents:       a.integer(),
    amountPaidCents:  a.integer(),
    refundedCents:    a.integer(),
    priceDate:        a.date(),
    dueDate:          a.date(),
    paidDate:         a.date(),
    paymentReference: a.string(),
    payments:         a.string(),                // JSON [Payment] (shared/registration.ts)
    remindersSent:    a.string(),                // JSON ["upcoming", "overdue-0", …]
    priceDetails:     a.string(),                // JSON: the price period used
    isTest:           a.boolean(),               // made while the event was a draft
    notes:            a.string(),
    history:          a.string(),                // JSON [{at, by, action}]
  })
  .secondaryIndexes((index) => [
    index("eventId"),
    index("number"),
    index("contactEmail"),
    index("contactUserId"),
  ])
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  Attendee: a.model({
    registrationId: a.string().required(),
    eventId:        a.string().required(),
    number:         a.string(),                  // the registration's number
    firstName:      a.string(),
    lastName:       a.string(),
    email:          a.string().required(),       // lowercase
    company:        a.string(),
    jobTitle:       a.string(),
    country:        a.string(),
    phone:          a.string(),
    attendance:     a.string(),                  // in_person | virtual
    badgeName:      a.string(),
    meals:          a.string(),                  // JSON [mealId]
    dietary:        a.string(),
    accessibility:  a.string(),
    priceCents:     a.integer(),
    status:         a.string(),                  // active | cancelled | replaced
    replacedBy:     a.string(),                  // attendee id
    cancelledWithRegistration: a.boolean(),      // so reinstating the registration brings back the same people
    isContact:      a.boolean(),
    userId:         a.string(),                  // linked site account (Cognito sub)
    checkedIn:      a.boolean(),
  })
  .secondaryIndexes((index) => [
    index("registrationId"),
    index("eventId"),
    index("email"),
    index("userId"),
  ])
  .authorization((allow) => [
    allow.groups(["ADMINS"]).to(["create", "read", "update", "delete"]),
  ]),

  // Public registration form. Both run in the conferenceRegister function,
  // which prices registrations on the server. Results are JSON (see
  // amplify/shared/registration.ts: RegistrationInfo, RegistrationResult).
  conferenceRegistrationInfo: a.query()
    .arguments({ eventId: a.string() })
    .returns(a.json())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.function(conferenceRegister)),

  submitConferenceRegistration: a.mutation()
    .arguments({ input: a.json().required() })
    .returns(a.json())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.function(conferenceRegister)),

  // Admin actions on registrations (payments, cancel, replace, edit, PDFs,
  // emails). See amplify/functions/conferenceRegister/admin.ts.
  conferenceRegistrationAdmin: a.mutation()
    .arguments({ action: a.string().required(), input: a.json() })
    .returns(a.json())
    .authorization((allow) => [allow.groups(["ADMINS"])])
    .handler(a.handler.function(conferenceRegister)),

  // ─────────────────────────────────────────────────────────────
  // PUBLISHED-ONLY READS
  // The content models above are admin-only, so drafts can't be read by
  // querying them directly with the public API key. The site reads through
  // these queries instead; their resolvers drop drafts before returning.
  // ─────────────────────────────────────────────────────────────
  PublishedPage: a.customType({
    slug:   a.string().required(),
    title:  a.string().required(),
    intro:  a.string(),
    status: a.string(),
    menuLabel:  a.string(),
    menuOrder:  a.integer(),
    showInMenu: a.boolean(),
    titleBlock: a.string(),
    content:    a.string(),
  }),

  PublishedContent: a.customType({
    id:          a.id().required(),
    title:       a.string().required(),
    slug:        a.string().required(),
    intro:       a.string(),
    topic:       a.string().required(),
    subcat1:     a.string(),
    subcat2:     a.string(),
    date:        a.string().required(),
    isPublished: a.boolean(),
    imageUrl:    a.string(),
    imagePosition: a.string(),
    titleLayout: a.string(),
    titleBlock:  a.string(),
    location:    a.string(),
    eventDate:   a.string(),
    hasPdf:      a.boolean(),
  }),

  PublishedContentList: a.customType({
    items:     a.ref("PublishedContent").array(),
    nextToken: a.string(),
  }),

  PublishedBody: a.customType({
    body:    a.string(),
    s3Key:   a.string(),
    fileKey: a.string(),
  }),

  PublishedHomeBox: a.customType({
    id:              a.id().required(),
    title:           a.string().required(),
    titleLink:       a.string(),
    column:          a.string(),
    sortOrder:       a.integer(),
    description:     a.string(),
    buttons:         a.ref("HomeBoxButton").array(),
    buttonsPosition: a.string(),
    newsTopic:       a.string(),
    newsSubcat1:     a.string(),
    newsSubcat2:     a.string(),
    newsLimit:       a.integer(),
    newsNumbered:    a.boolean(),
    showMore:        a.boolean(),
    moreLabel:       a.string(),
    moreLink:        a.string(),
  }),

  PublishedSiteAd: a.customType({
    id:          a.id().required(),
    name:        a.string().required(),
    imageUrl:    a.string(),
    headline:    a.string(),
    text:        a.string(),
    buttonLabel: a.string(),
    href:        a.string(),
    newTab:      a.boolean(),
    sortOrder:   a.integer(),
  }),

  publishedSiteAds: a.query()
    .returns(a.ref("PublishedSiteAd").array())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("SiteAd"), entry: "./resolvers/publishedSiteAds.js" })),

  publishedHomeBoxes: a.query()
    .returns(a.ref("PublishedHomeBox").array())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("HomeBox"), entry: "./resolvers/publishedHomeBoxes.js" })),

  publishedPage: a.query()
    .arguments({ slug: a.string().required() })
    .returns(a.ref("PublishedPage"))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("Page"), entry: "./resolvers/publishedPage.js" })),

  publishedPages: a.query()
    .arguments({ prefix: a.string() })
    .returns(a.ref("PublishedPage").array())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("Page"), entry: "./resolvers/publishedPages.js" })),

  // field: "topic" | "topicSubcat1" | "topicSubcat2"
  publishedContentList: a.query()
    .arguments({
      field:     a.string().required(),
      value:     a.string().required(),
      limit:     a.integer(),
      nextToken: a.string(),
    })
    .returns(a.ref("PublishedContentList"))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("ContentMeta"), entry: "./resolvers/publishedContentList.js" })),

  publishedContentBySlug: a.query()
    .arguments({ slug: a.string().required() })
    .returns(a.ref("PublishedContent"))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler(a.handler.custom({ dataSource: a.ref("ContentMeta"), entry: "./resolvers/publishedContentBySlug.js" })),

  // Body of a published events/resources item.
  publishedPublicBody: a.query()
    .arguments({ slug: a.string().required() })
    .returns(a.ref("PublishedBody"))
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()])
    .handler([
      a.handler.custom({ dataSource: a.ref("ContentMeta"), entry: "./resolvers/publishedBodyMeta.js" }),
      a.handler.custom({ dataSource: a.ref("PublicContentBody"), entry: "./resolvers/publishedBody.js" }),
    ]),

  // Body of a published news/videos/whitepapers item — signed-in users only.
  publishedProtectedBody: a.query()
    .arguments({ slug: a.string().required() })
    .returns(a.ref("PublishedBody"))
    .authorization((allow) => [allow.authenticated()])
    .handler([
      a.handler.custom({ dataSource: a.ref("ContentMeta"), entry: "./resolvers/publishedBodyMeta.js" }),
      a.handler.custom({ dataSource: a.ref("ProtectedContentBody"), entry: "./resolvers/publishedBody.js" }),
    ]),

})
// Grants the postConfirmation and preSignUp Lambdas IAM access to the data
// API and injects the AMPLIFY_DATA_* env vars they need to build a client.
// preSignUp only reads (BlockedEmailDomain).
.authorization((allow) => [
  allow.resource(postConfirmation).to(["query", "mutate"]),
  allow.resource(preSignUp).to(["query"]),
]);

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: "userPool",
    apiKeyAuthorizationMode: {
      expiresInDays: 365,
    },
  },
});