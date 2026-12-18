import Ajv2020 from 'ajv/dist/2020.js';
import schema from './twinlog.schema.json';

/**
 * The twinlog v1 event log in the browser and in Node (sim/FORMAT.md): the shape check the 3D log
 * player (batch 2) and the Sim validator (batch 3) start from.
 *
 *   checkTwinlog(log) → [problem]   empty when the log is twinlog v1, else '<path>: <message>' each
 */
const ajv = new Ajv2020({ allErrors: true, discriminator: true, strict: true, strictRequired: false });
const checkShape = ajv.compile(schema);

export const TWINLOG_FORMAT = 'twinlog';
export const TWINLOG_VERSION = 1;

export function checkTwinlog(log) {
  if (checkShape(log)) return [];
  return checkShape.errors.map((error) => `${error.instancePath || '/'}: ${error.message}`);
}
