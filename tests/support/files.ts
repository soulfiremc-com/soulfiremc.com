import { Effect, FileSystem } from "effect";
import { decodeJsonRecordEffect } from "./json";

/** Reads a UTF-8 text file. Provide `NodeServices.layer`. */
export const readText = (path: string) =>
  FileSystem.FileSystem.pipe(Effect.flatMap((fs) => fs.readFileString(path)));

/** Reads a JSON file that must contain an object. Provide `NodeServices.layer`. */
export const readJsonRecord = (path: string) =>
  readText(path).pipe(Effect.flatMap(decodeJsonRecordEffect));
