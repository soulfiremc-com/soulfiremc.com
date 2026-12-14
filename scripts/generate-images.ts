import { Console, Effect } from "effect";
import { generateStaticImages } from "./lib/static-images";
import { runMain } from "./lib/run-main";

runMain(
  generateStaticImages({
    publicDirectory: new URL("../public/", import.meta.url),
    metadataFile: new URL("../src/lib/image-metadata.json", import.meta.url),
  }).pipe(
    Effect.flatMap((result) =>
      Console.log(
        `Generated ${result.variants} static image variants for ${result.images} images.`,
      ),
    ),
  ),
);
