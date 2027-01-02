import { strict as assert } from "node:assert";
import { test } from "node:test";
import { Effect } from "effect";
import { openapiSource } from "fumadocs-openapi/server";
import {
  formatOpenApiTagName,
  getOpenApiStructuredData,
  getOpenApiPageText,
  openapi,
} from "../src/lib/docs/openapi";
import { effectTest } from "./effect-test";

void test("OpenAPI tag names keep acronyms together", () => {
  assert.equal(formatOpenApiTagName("MCAuthService"), "MC Auth Service");
  assert.equal(formatOpenApiTagName("BotLiveService"), "Bot Live Service");
  assert.equal(formatOpenApiTagName("PovService"), "Pov Service");
  assert.equal(formatOpenApiTagName("Service"), "Service");
});

effectTest(
  "OpenAPI search results link to the page, not a missing anchor",
  () =>
    Effect.gen(function* () {
      const source = yield* Effect.promise(() =>
        openapiSource(openapi, {
          baseDir: "openapi/(generated)",
          groupBy: "tag",
        }),
      );
      const page = source.files.find(
        (file) =>
          file.type === "page" &&
          file.path.endsWith("/botliveservice/acquireBotControl.mdx"),
      );
      assert.ok(page?.type === "page");

      assert.equal(page.data.getOpenAPIPageProps().payload.bundled, undefined);
      const apiPage = {
        data: { ...page.data, title: page.data.title ?? "" },
        slugs: ["openapi", "bot-live-service", "acquire-bot-control"],
        url: "/docs/openapi/bot-live-service/acquire-bot-control",
      };
      const structuredData = getOpenApiStructuredData(apiPage);
      const text = yield* getOpenApiPageText(apiPage);
      assert.match(
        text,
        /### Request, response, and authentication contracts\n\n```json\n/u,
      );
      assert.ok(text.includes('"schemas":'));

      // The rendered API page has no element with a section ID, so a heading
      // ID here would add a fragment that scrolls nowhere.
      assert.deepEqual(structuredData.headings, []);
      assert.equal(structuredData.contents.length, 1);
      assert.equal(structuredData.contents[0]?.heading, undefined);
      assert.match(
        structuredData.contents[0]?.content ?? "",
        /\bacquireBotControl\b/u,
      );
      assert.match(
        structuredData.contents[0]?.content ?? "",
        /^POST \/v1\/instances\/\{instance_id\}\/bots\/\{bot_id\}\/control:acquire\n\nAcquire bot control/u,
      );
    }),
);
