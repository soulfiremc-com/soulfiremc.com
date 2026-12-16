import { Config, ConfigProvider, Context, Schema, Effect } from "effect";
import { HttpBody, HttpClient, HttpClientRequest } from "effect/http";
import { render } from "react-email";
import { requestVoid } from "@/lib/backend-http";
import { runWebsiteEffect } from "@/lib/effect-runtime";

// oxlint-disable-next-line unicorn/throw-new-error -- Schema.TaggedError is a class factory.
export class EmailDeliveryError extends Schema.TaggedError<
  EmailDeliveryError,
  { readonly brand: unique symbol }
>()("EmailDeliveryError", {
  reason: Schema.Literals(["transport", "rejected", "prepare"]),
  cause: Schema.Unknown,
}) {
  override get message() {
    return "Failed to send email";
  }
}

export type WebsiteEmail = {
  readonly from: string;
  readonly to: string;
  readonly replyTo: string;
  readonly subject: string;
  readonly react: React.ReactElement;
};

/**
 * The rendered email. React Email's plain-text render skips the hidden
 * preheader, so the submission carries both parts.
 */
export type WebsiteEmailSubmission = {
  readonly html: string;
  readonly text: string;
} & WebsiteEmail;

export class WebsiteMailer extends Context.Service<
  WebsiteMailer,
  {
    readonly send: (
      email: WebsiteEmail,
    ) => Effect.Effect<void, EmailDeliveryError>;
  }
>()("soulfiremc.com/lib/resend/WebsiteMailer") {}

const RESEND_EMAILS_URL = "https://api.resend.com/emails";
/** Bounds a hung submission so the sign-up or reset request still settles. */
const RESEND_TIMEOUT_MS = 15_000;

const resendEmailBody = Schema.fromJsonString(
  Schema.Struct({
    from: Schema.String,
    to: Schema.String,
    reply_to: Schema.String,
    subject: Schema.String,
    html: Schema.String,
    text: Schema.String,
  }),
);

/**
 * Submits one email through Resend's REST API with the shared HTTP helper, so
 * the call has a deadline and is never retried. A non-2xx response is a
 * rejection; a transport failure or timeout fails.
 */
export function submitToResend(email: WebsiteEmailSubmission) {
  return Config.String("RESEND_API_KEY").pipe(
    Config.withDefault(""),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromEnv(),
    ),
    Effect.orElseSucceed(() => ""),
    Effect.flatMap((apiKey) =>
      Schema.encodeEffect(resendEmailBody)({
        from: email.from,
        to: email.to,
        reply_to: email.replyTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
      }).pipe(
        Effect.flatMap((body) =>
          requestVoid(
            HttpClientRequest.post(RESEND_EMAILS_URL, {
              headers: { Authorization: `Bearer ${apiKey}` },
              body: HttpBody.text(body, "application/json"),
            }),
            { timeoutMs: RESEND_TIMEOUT_MS, retries: 0 },
          ),
        ),
      ),
    ),
    Effect.as({ error: null }),
    Effect.catchIf(
      (error) => "reason" in error && error.reason === "status",
      (error) => Effect.succeed({ error }),
    ),
  );
}

// Rendering finishes before submission starts, so a template failure is a
// "prepare" failure and never reaches Resend.
function prepareEmail(email: WebsiteEmail) {
  const renderBody = (plainText: boolean) =>
    Effect.tryPromise({
      try: () =>
        plainText
          ? render(email.react, { plainText: true })
          : render(email.react),
      catch: (cause) => EmailDeliveryError.make({ reason: "prepare", cause }),
    });
  return Effect.all([renderBody(false), renderBody(true)], {
    concurrency: "unbounded",
  }).pipe(
    Effect.map(([html, text]): WebsiteEmailSubmission => ({
      ...email,
      html,
      text,
    })),
  );
}

export function makeWebsiteMailer<E>(
  submit: (
    email: WebsiteEmailSubmission,
  ) => Effect.Effect<{ readonly error: unknown }, E>,
): Context.Service.Shape<typeof WebsiteMailer> {
  const submitEmail = (email: WebsiteEmailSubmission) =>
    submit(email).pipe(
      Effect.mapError((cause) =>
        EmailDeliveryError.make({ reason: "transport", cause }),
      ),
      Effect.flatMap(({ error }) =>
        error
          ? Effect.fail(
              EmailDeliveryError.make({ reason: "rejected", cause: error }),
            )
          : Effect.void,
      ),
      // Email submission may have succeeded despite a lost acknowledgement.
      // Wait for its one call; never retry it or return before it settles.
      Effect.uninterruptible,
    );

  return {
    send: (email) => prepareEmail(email).pipe(Effect.flatMap(submitEmail)),
  };
}

export const sendEmailEffect = Effect.fn("Email.send")(function* (
  from: string,
  to: string,
  replyTo: string,
  subject: string,
  react: React.ReactElement,
) {
  const mailer = yield* WebsiteMailer;
  yield* mailer.send({ from, to, replyTo, subject, react });
});

/** The mailer that submits through Resend with the current HTTP client. */
const resendMailer = Effect.gen(function* () {
  const client = yield* HttpClient.HttpClient;
  return makeWebsiteMailer((email) =>
    submitToResend(email).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
    ),
  );
});

/** Better Auth owns the callback; application email programs compose before this edge. */
export function runEmailEffect<A, E>(
  program: Effect.Effect<A, E, WebsiteMailer>,
) {
  return runWebsiteEffect(
    program.pipe(Effect.provideServiceEffect(WebsiteMailer, resendMailer)),
  );
}
