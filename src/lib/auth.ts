import { waitUntil } from "cloudflare:workers";
import { dash, sentinel } from "@better-auth/infra";
import { passkey } from "@better-auth/passkey";
import type { BetterAuthOptions, BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import {
  admin,
  bearer,
  captcha,
  emailOTP,
  haveIBeenPwned,
  jwt,
  lastLoginMethod,
  oauthPopup,
  openAPI,
  twoFactor,
  username,
} from "better-auth/plugins";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { emailHarmony } from "better-auth-harmony";
import { eq } from "drizzle-orm";
import { Config, ConfigProvider, Effect, Random, Schema } from "effect";
import { CAPTCHA_ENDPOINTS } from "@/lib/auth/captcha-endpoints";
import { db } from "@/lib/db";
import * as generatedAuthSchema from "@/lib/db/auth-schema";
import { user as authUser } from "@/lib/db/auth-schema";
import * as schema from "@/lib/db/schema";
import { runWebsiteEffect } from "@/lib/effect-runtime";
import {
  authNotifications,
  EMAIL_OTP_EXPIRATION_SECONDS,
  TWO_FACTOR_OTP_EXPIRATION_MINUTES,
} from "./auth-notifications";

const USERNAME_ADJECTIVES = [
  "amber",
  "brisk",
  "calm",
  "cinder",
  "clear",
  "cloud",
  "cool",
  "crisp",
  "dawn",
  "ember",
  "field",
  "flint",
  "forest",
  "glacier",
  "golden",
  "harbor",
  "hollow",
  "iron",
  "ivory",
  "juniper",
  "lunar",
  "maple",
  "meadow",
  "mist",
  "north",
  "nova",
  "oak",
  "olive",
  "opal",
  "river",
  "silver",
  "solar",
  "stone",
  "summit",
  "timber",
  "velvet",
  "wild",
  "winter",
].toSorted();

const USERNAME_NOUNS = [
  "badger",
  "brook",
  "cedar",
  "comet",
  "crest",
  "falcon",
  "field",
  "finch",
  "fjord",
  "fox",
  "grove",
  "harbor",
  "hawk",
  "heron",
  "lynx",
  "meadow",
  "otter",
  "owl",
  "panda",
  "pine",
  "quartz",
  "raven",
  "ridge",
  "river",
  "robin",
  "stone",
  "storm",
  "sunrise",
  "thicket",
  "trail",
  "vale",
  "wave",
  "willow",
  "wind",
  "wolf",
  "wren",
].toSorted();

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
class UsernameLookupError extends Schema.TaggedError<
  UsernameLookupError,
  { readonly brand: unique symbol }
>()("UsernameLookupError", { cause: Schema.Unknown }) {}

const USERNAME_ATTEMPTS = 10;
const HEX_DIGITS_PER_INT = 6;

function randomArrayValue(values: string[]) {
  return Random.nextIntBetween(0, values.length, { halfOpen: true }).pipe(
    Effect.map((index) => values[index] ?? "user"),
  );
}

const randomHex = Random.nextIntBetween(0, 16 ** HEX_DIGITS_PER_INT, {
  halfOpen: true,
}).pipe(
  Effect.map((value) => value.toString(16).padStart(HEX_DIGITS_PER_INT, "0")),
);

const generateGenericUsername = Effect.gen(function* () {
  const adjective = yield* randomArrayValue(USERNAME_ADJECTIVES);
  const noun = yield* randomArrayValue(USERNAME_NOUNS);
  const suffix = yield* Random.nextIntBetween(1000, 9999);
  return `${adjective}_${noun}_${suffix}`;
});

const usernameExists = (candidate: string) =>
  Effect.tryPromise({
    try: () =>
      db.query.user.findFirst({
        where: eq(authUser.username, candidate),
        columns: { id: true },
      }),
    catch: (cause) => UsernameLookupError.make({ cause }),
  }).pipe(
    Effect.map((existingUser) => existingUser !== undefined),
    // A submitted D1 read must finish before the request publishes its bookmark.
    Effect.uninterruptible,
  );

const generateUniqueUsername = Effect.fn("generateUniqueUsername")(
  function* () {
    for (let attempt = 0; attempt < USERNAME_ATTEMPTS; attempt++) {
      const candidate = yield* generateGenericUsername;
      if (!(yield* usernameExists(candidate))) {
        return candidate;
      }
    }

    return `user_${yield* randomHex}${yield* randomHex}`;
  },
);

const prepareUserCreate = Effect.fn("prepareUserCreate")(function* <
  User extends Record<string, unknown>,
>(user: User) {
  const uniqueUsername = yield* generateUniqueUsername();

  return {
    data: {
      ...user,
      username: user["username"] ?? uniqueUsername,
      displayUsername: user["displayUsername"] ?? uniqueUsername,
    },
  };
});

// @ts-expect-error -- better-auth-harmony 1.3.2 types its hooks with
// better-call 1.3.2, while @better-auth/core uses better-call 1.4.4. Their
// middleware contexts differ only in whether `request` may be `undefined`,
// which exactOptionalPropertyTypes rejects. The annotation keeps the error
// here, so betterAuth() still infers the other plugins' types.
const emailHarmonyPlugin: BetterAuthPlugin = emailHarmony();

const optionalSecret = (name: string) =>
  Config.String(name).pipe(Config.withDefault(""));

const authEnvConfig = Config.all({
  BETTER_AUTH_SECRET: optionalSecret("BETTER_AUTH_SECRET"),
  GOOGLE_CLIENT_ID: optionalSecret("GOOGLE_CLIENT_ID"),
  GOOGLE_CLIENT_SECRET: optionalSecret("GOOGLE_CLIENT_SECRET"),
  DISCORD_CLIENT_ID: optionalSecret("DISCORD_CLIENT_ID"),
  DISCORD_CLIENT_SECRET: optionalSecret("DISCORD_CLIENT_SECRET"),
  GITHUB_CLIENT_ID: optionalSecret("GITHUB_CLIENT_ID"),
  GITHUB_CLIENT_SECRET: optionalSecret("GITHUB_CLIENT_SECRET"),
  TURNSTILE_SECRET_KEY: optionalSecret("TURNSTILE_SECRET_KEY"),
});

// Better Auth builds its options when this module loads, so the Worker reads them once here.
const authEnv = Effect.runSync(authEnvConfig.parse(ConfigProvider.fromEnv()));

export const auth = betterAuth({
  appName: "SoulFire",
  baseURL: "https://soulfiremc.com",
  secret: authEnv.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "sqlite",
    transaction: false,
    schema: {
      ...schema,
      ...generatedAuthSchema,
    },
  }),
  rateLimit: {
    enabled: true,
    storage: "database",
    customRules: {
      // Session reads run on most page views. Limiting them cost a D1 read
      // and write each time and returned 429s to people sharing one IP.
      "/get-session": false,
    },
  },
  verification: {
    storeIdentifier: "hashed",
  },
  advanced: {
    ipAddress: {
      ipAddressHeaders: ["cf-connecting-ip", "x-forwarded-for"],
    },
    database: {
      generateId: "uuid",
      joins: true,
    },
    backgroundTasks: {
      handler: waitUntil,
    },
  },
  session: {
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60,
      strategy: "jwe",
    },
  },
  account: {
    encryptOAuthTokens: true,
    accountLinking: {
      enabled: true,
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: (user) => runWebsiteEffect(prepareUserCreate(user)),
      },
    },
  },
  socialProviders: {
    google: {
      clientId: authEnv.GOOGLE_CLIENT_ID,
      clientSecret: authEnv.GOOGLE_CLIENT_SECRET,
    },
    discord: {
      clientId: authEnv.DISCORD_CLIENT_ID,
      clientSecret: authEnv.DISCORD_CLIENT_SECRET,
    },
    github: {
      clientId: authEnv.GITHUB_CLIENT_ID,
      clientSecret: authEnv.GITHUB_CLIENT_SECRET,
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: ({ user, url }) =>
      authNotifications.sendPasswordReset({ user, url }),
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
  },
  emailVerification: {
    // The emailOTP plugin sends the verification code. A sender here would
    // override it and email a link the verify page cannot accept.
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
  },
  user: {
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: ({ user, newEmail, url }) =>
        authNotifications.sendChangeEmailConfirmation({ user, newEmail, url }),
    },
    deleteUser: {
      enabled: true,
      sendDeleteAccountVerification: ({ user, url }) =>
        authNotifications.sendDeleteAccountVerification({ user, url }),
    },
  },
  plugins: [
    bearer(),
    oauthPopup(),
    emailHarmonyPlugin,
    twoFactor({
      issuer: "SoulFire",
      otpOptions: {
        period: TWO_FACTOR_OTP_EXPIRATION_MINUTES,
        storeOTP: "hashed",
        sendOTP: ({ user, otp }) =>
          authNotifications.sendTwoFactorOTP({ user, otp }),
      },
    }),
    username(),
    emailOTP({
      expiresIn: EMAIL_OTP_EXPIRATION_SECONDS,
      disableSignUp: true,
      storeOTP: "hashed",
      overrideDefaultEmailVerification: true,
      changeEmail: {
        enabled: true,
        verifyCurrentEmail: true,
      },
      sendVerificationOTP: ({ email, otp, type }) =>
        authNotifications.sendEmailOTP({ email, otp, type }),
    }),
    passkey(),
    admin(),
    jwt(),
    openAPI(),
    lastLoginMethod({
      storeInDatabase: true,
    }),
    haveIBeenPwned(),
    captcha({
      provider: "cloudflare-turnstile",
      secretKey: authEnv.TURNSTILE_SECRET_KEY,
      endpoints: CAPTCHA_ENDPOINTS,
    }),
    dash({
      activityTracking: {
        enabled: true,
      },
    }),
    sentinel(),
    tanstackStartCookies(),
  ],
  trustedOrigins: [
    "https://soulfiremc.com",
    // Local origins must never be trusted in production, or reset and
    // callback links could send tokens to whatever runs on these ports.
    ...(import.meta.env.DEV
      ? [
          "http://localhost:3000",
          "http://127.0.0.1:3000",
          "http://localhost:5173",
          "http://127.0.0.1:5173",
        ]
      : []),
  ],
} satisfies BetterAuthOptions);
