import { strict as assert } from "node:assert";
import { Effect, Schema } from "effect";
import {
  createDiscordEmbed,
  discordEmbedScript,
  serializeDiscordEmbed,
} from "../src/lib/discord-embed";
import { effectTest } from "./effect-test";
import { defined } from "./support/defined";

const decodePayload = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      component: Schema.Struct({
        components: Schema.Array(
          Schema.Struct({
            content: Schema.optional(Schema.String),
            components: Schema.Struct({
              url: Schema.optional(Schema.String),
            }).pipe(Schema.Array, Schema.optional),
          }),
        ),
      }),
    }),
  ),
);

effectTest(
  "serializes page content and navigation as safe, bounded Discord JSON",
  () =>
    Effect.gen(function* () {
      const [script] = discordEmbedScript({
        title: "</script> New guide",
        description: "Read the latest guide",
        url: "https://example.com/guide",
        links: [{ label: "Installation", url: "https://example.com/install" }],
        images: ["https://example.com/image.png"],
      });
      assert.ok(script);
      assert.equal(script.id, "discord:component-embed");
      assert.ok(!script.children.includes("<"));
      const payload = yield* decodePayload(script.children);
      const { components } = payload.component;
      assert.match(defined(components[0]?.content), /New guide/u);
      assert.equal(
        components.at(-1)?.components?.[1]?.url,
        "https://example.com/install",
      );
      const card = createDiscordEmbed({
        title: "🌍".repeat(200),
        description: "🌍</script>".repeat(1000),
        url: "https://example.com",
        images: [`https://example.com/${"x".repeat(1900)}`],
      });
      assert.ok(card);
      assert.ok(
        new TextEncoder().encode(serializeDiscordEmbed(card)).byteLength <=
          3000,
      );
    }),
);

effectTest("omits unsupported URLs instead of creating unsafe buttons", () =>
  Effect.gen(function* () {
    assert.deepEqual(
      // oxlint-disable-next-line eslint/no-script-url -- Exercise rejection of script URLs.
      discordEmbedScript({ title: "Bad", url: "javascript:alert(1)" }),
      [],
    );
    const [script] = discordEmbedScript({
      title: "Good",
      url: "https://example.com",
      links: [{ label: "Bad", url: "file:///tmp/data" }],
    });
    assert.ok(script);
    const payload = yield* decodePayload(script.children);
    assert.equal(payload.component.components.at(-1)?.components?.length, 1);
  }),
);

effectTest("uses the Discord API component and button values", () =>
  Effect.gen(function* () {
    const { ButtonStyle, ComponentType } = yield* Effect.promise(
      () => import("discord-api-types/v10"),
    );
    assert.deepEqual(
      createDiscordEmbed({
        title: "Guide",
        url: "https://example.com/guide",
        thumbnail: "https://example.com/thumb.png",
        images: ["https://example.com/image.png"],
      }),
      {
        type: ComponentType.Container,
        components: [
          {
            type: ComponentType.Section,
            components: [
              {
                type: ComponentType.TextDisplay,
                content: "## [Guide](https://example.com/guide)",
              },
            ],
            accessory: {
              type: ComponentType.Thumbnail,
              media: { url: "https://example.com/thumb.png" },
            },
          },
          {
            type: ComponentType.MediaGallery,
            items: [{ media: { url: "https://example.com/image.png" } }],
          },
          {
            type: ComponentType.ActionRow,
            components: [
              {
                type: ComponentType.Button,
                style: ButtonStyle.Link,
                label: "View page",
                url: "https://example.com/guide",
              },
            ],
          },
        ],
      },
    );
  }),
);
