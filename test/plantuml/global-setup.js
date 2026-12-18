import { assertPlantumlReady } from '../../scripts/plantuml.mjs';

// fails the whole run at once, with what to do, when the jar or Java
// is missing — never a silent success
export function setup() {
  assertPlantumlReady();
}
