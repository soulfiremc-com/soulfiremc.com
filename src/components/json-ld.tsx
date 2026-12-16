import { Result, Schema } from "effect";
import type { Thing, WithContext } from "schema-dts";
import { escapeScriptJson } from "@/lib/seo";

const encodeJson = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));

/** Omit invalid metadata without interrupting the rest of the page. */
export function JsonLdScript({ data }: { data: unknown }) {
  const json = encodeJson(data);
  if (Result.isFailure(json)) return null;
  return (
    <script
      type="application/ld+json"
      // oxlint-disable-next-line react/no-danger -- JSON-LD must be the raw text of the script element
      dangerouslySetInnerHTML={{ __html: escapeScriptJson(json.success) }}
    />
  );
}

export function JsonLd<T extends Thing>({ data }: { data: WithContext<T> }) {
  return <JsonLdScript data={data} />;
}
