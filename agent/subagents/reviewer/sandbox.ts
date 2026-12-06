import { defineSandbox } from "eve/sandbox";
import {
  createFactoryEnvironment,
  factoryInit,
  factoryOpenOptions,
  resolveStationRepo,
} from "../../lib/github/repo-sandbox.js";

export const environment = createFactoryEnvironment();

export default defineSandbox(async (ctx) => {
  const repo = await resolveStationRepo(ctx);
  const sandbox = await environment.open(factoryOpenOptions());
  await factoryInit(sandbox, {}, repo);
  return sandbox;
});
