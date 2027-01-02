import { createOpenAPIPage } from "fumadocs-openapi/ui";

import type { Document } from "fumadocs-openapi";
import spec from "../../public/sf-openapi.json" with { type: "json" };

// This module is lazy-loaded once for the reference, separate from route data.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON imports widen the OpenAPI string literals.
const document = Promise.resolve(spec as unknown as Document);
export const APIPage = createOpenAPIPage({ loadDocument: () => document });
