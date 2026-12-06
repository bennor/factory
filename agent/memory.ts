import { defineMemory } from "eve/memory";
import { fileMemory } from "eve/memory/file";
import { byPrincipal } from "eve/memory/scope";

/**
 * Eve's standard built-in file memory slot scoped per signed-in principal.
 */
export default defineMemory({
  provider: fileMemory(),
  scope: byPrincipal,
});
