import { Result, Schema } from "effect";
import type {
  APIContainerComponent,
  ButtonStyle,
  ComponentType,
} from "discord-api-types/v10";

// Route heads run in the browser too. The discord-api-types runtime is a
// CommonJS barrel that bundles every enum, so keep it out of the client.
const componentType = {
  ActionRow: 1 as ComponentType.ActionRow,
  Button: 2 as ComponentType.Button,
  Section: 9 as ComponentType.Section,
  TextDisplay: 10 as ComponentType.TextDisplay,
  Thumbnail: 11 as ComponentType.Thumbnail,
  MediaGallery: 12 as ComponentType.MediaGallery,
  Container: 17 as ComponentType.Container,
};
const linkButtonStyle = 5 as ButtonStyle.Link;

export type DiscordEmbedOptions = {
  title: string;
  label?: string;
  description?: string;
  url: string;
  thumbnail?: string | undefined;
  images?: readonly string[];
  links?: readonly { label: string; url: string }[];
  color?: number;
};

function shorten(value: string, length: number) {
  if (length <= 0) return "";
  const characters = Array.from(value);
  return characters.length > length
    ? `${characters.slice(0, length - 1).join("")}…`
    : value;
}

function markdown(value: string) {
  return value.replaceAll(/([\\`*_{}[\]()<>#|~])/gu, String.raw`\$1`);
}

function publicUrl(value: string, maximum = 512) {
  return Result.try(() => {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href.length <= maximum
      ? url.href
      : undefined;
  }).pipe(Result.getOrElse(() => undefined));
}

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));

export function serializeDiscordEmbed(component: APIContainerComponent) {
  const encoded = encodeJson({ component });
  if (Result.isFailure(encoded)) return undefined;
  return encoded.success.replaceAll("<", String.raw`\u003c`);
}

export function createDiscordEmbed(
  options: DiscordEmbedOptions,
): APIContainerComponent | undefined {
  const url = publicUrl(options.url);
  if (!url) return undefined;
  let title = shorten(options.title.trim() || "View page", 120);
  let description = shorten(options.description?.trim() ?? "", 600);
  const images = (options.images ?? [])
    .flatMap((value) => publicUrl(value, 2048) ?? [])
    .slice(0, 4);
  const thumbnail = options.thumbnail
    ? publicUrl(options.thumbnail, 512)
    : undefined;
  const links = [
    { label: options.label ?? "View page", url },
    ...(options.links ?? []),
  ]
    .flatMap((link) => {
      const href = publicUrl(link.url);
      return href
        ? [{ label: shorten(link.label.trim() || "View page", 60), url: href }]
        : [];
    })
    .filter(
      (link, index, values) =>
        values.findIndex((other) => other.url === link.url) === index,
    )
    .slice(0, 4);

  for (;;) {
    const text = {
      type: componentType.TextDisplay,
      content: `## [${markdown(title)}](${url})${description ? `\n${markdown(description)}` : ""}`,
    } as const;
    const component: APIContainerComponent = {
      type: componentType.Container,
      ...(options.color === undefined ? {} : { accent_color: options.color }),
      components: [
        thumbnail
          ? {
              type: componentType.Section,
              components: [text],
              accessory: {
                type: componentType.Thumbnail,
                media: { url: thumbnail },
              },
            }
          : text,
        ...(images.length > 0
          ? [
              {
                type: componentType.MediaGallery,
                items: images.map((image) => ({ media: { url: image } })),
              },
            ]
          : []),
        {
          type: componentType.ActionRow,
          components: links.map((link) => ({
            type: componentType.Button,
            style: linkButtonStyle,
            ...link,
          })),
        },
      ],
    };
    const serialized = serializeDiscordEmbed(component);
    if (!serialized) return undefined;
    if (new TextEncoder().encode(serialized).byteLength <= 3000)
      return component;
    if (images.length > 0) images.pop();
    else if (links.length > 1) links.pop();
    else if (description.length > 0)
      description = shorten(
        description,
        Math.floor(Array.from(description).length / 2),
      );
    else if (Array.from(title).length > 16) title = shorten(title, 16);
    else return undefined;
  }
}

export function discordEmbedScript(options: DiscordEmbedOptions) {
  const component = createDiscordEmbed(options);
  // TanStack's HeadContent renders script children with dangerouslySetInnerHTML.
  const children = component && serializeDiscordEmbed(component);
  return children
    ? [
        {
          id: "discord:component-embed",
          type: "application/json",
          children,
        },
      ]
    : [];
}
